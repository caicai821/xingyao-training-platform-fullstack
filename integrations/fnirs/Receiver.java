package fnirs;

import java.io.*;
import java.lang.reflect.Array;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import static java.nio.file.StandardOpenOption.CREATE_NEW;

/** 与外部工具包一起编译。每次启动只处理一个阶段，原始流写入优先于解码。 */
public final class Receiver {
    private final NirScanDecoder decoder = new NirScanDecoder();
    private final Path dir;
    private final boolean preview, tcp;
    private final int baseline;
    private final List<NirScanHealth.Row> recent = new ArrayList<>();
    private final Deque<NirScanProcessor.Point[]> detail = new ArrayDeque<>();
    private final List<Map<String,Object>> segments = new ArrayList<>();
    private NirScanDecoder.Layout layout;
    private NirScanProcessor[] processors;
    private NirScanCsv csv;
    private Path segment;
    private int frames, gaps, timing, skipped, number;
    private long previous, missing, received, firstBatch, acceptedBytes;
    private double first, last, elapsed;
    private boolean restart = true, stopped, failed;
    private long lastUpdate;
    private int publication;
    private final Deque<Path> published = new ArrayDeque<>();

    Receiver(Path dir, int baseline, boolean tcp) {
        this.dir = dir;
        this.baseline = baseline;
        this.tcp = tcp;
        preview = baseline == 0;
        if (!List.of(0,60,300,600).contains(baseline)) throw new IllegalArgumentException();
    }

    // 仅编码工具包记录、固定字段和数值，避免引入运行时依赖。
    private static String json(Object x) {
        if (x == null) return "null";
        if (x instanceof Number || x instanceof Boolean) return x.toString();
        if (x instanceof String s) return "\"" + s.replace("\\","\\\\").replace("\"","\\\"") + "\"";
        if (x instanceof Map<?,?> map) {
            var pairs = new StringJoiner(",", "{","}");
            map.forEach((key,value) -> pairs.add(json(key)+":"+json(value)));
            return pairs.toString();
        }
        if (x instanceof Record) {
            var pairs = new LinkedHashMap<String,Object>();
            try {
                for (var field: x.getClass().getRecordComponents())
                    pairs.put(field.getName(),field.getAccessor().invoke(x));
            } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
            return json(pairs);
        }
        var items = new StringJoiner(",", "[","]");
        if (x instanceof Iterable<?> list) for (Object item: list) items.add(json(item));
        else for (int i=0;i<Array.getLength(x);i++) items.add(json(Array.get(x,i)));
        return items.toString();
    }

    private void frame(ByteBuffer b) {
        acceptedBytes += b.capacity();
        try {
            if (b.capacity() == NirScanDecoder.LAYOUT) {
                closeSegment();
                layout = NirScanDecoder.layout(b);
                if (layout == null) throw new IOException("LAYOUT");
                restart = true;
                stopped = false;
            } else if (b.capacity() == NirScanDecoder.CONTROL) {
                int flag = b.getInt(32);
                if (Math.abs(flag)==1) {
                    closeSegment();
                    restart = true;
                    stopped = flag < 0;
                }
            } else {
                sample(b);
            }
        } catch (IOException e) { throw new UncheckedIOException(e); }
    }

    private void sample(ByteBuffer b) throws IOException {
        long seq = Integer.toUnsignedLong(b.getInt(36));
        double ms = b.getDouble(1808);
        if (layout==null || stopped || !Double.isFinite(ms) || ms<0 || ms>9e15 ||
                !restart && (seq<=previous || ms<=last)) { skipped++; return; }
        if (restart) {
            if (++number > 32) throw new IOException("SEGMENTS");
            segment = Files.createDirectory(dir.resolve("segment-"+number));
            processors = new NirScanProcessor[48];
            for (int c=0;c<48;c++) processors[c] = new NirScanProcessor(layout.probes()[c].distanceMm(), baseline);
            csv = new NirScanCsv();
            recent.clear();
            detail.clear();
            frames = gaps = timing = 0;
            missing = 0;
            first = ms;
            firstBatch = received;
            restart = false;
        }
        boolean gap = frames>0 && (seq!=previous+1 || ms-last>150);
        if (gap) {
            gaps++;
            missing += seq-previous-1;
            if (ms-last>150) timing++;
            detail.clear();
        }
        last = ms;
        previous = seq;
        elapsed = (ms-first)/1000;
        frames++;
        var points = new NirScanProcessor.Point[48];
        for (int c=0;c<48;c++) {
            double[] sample = new double[3];
            for (int w=0;w<3;w++) sample[w]=layout.intensity(b,c,w);
            points[c]=processors[c].process(elapsed,sample,gap);
        }
        if (!preview) csv.write(segment.resolve("signals.csv"),number,seq,ms,elapsed,gap,layout.probes(),
            points,"FORMAL",tcp ? received : 0,"raw.bin");
        if (csv.error()!=null) throw new IOException("WRITE");
        recent.add(NirScanHealth.Row.live(elapsed,gap,points));
        recent.removeIf(row -> row.seconds()<=elapsed-10);
        detail.add(points);
        if (detail.size()>220) detail.removeFirst();
        if (tcp && (frames==1 || received-lastUpdate>=1000)) publish(false);
    }

    private Map<String,Object> stats() {
        var data = new LinkedHashMap<String,Object>();
        data.put("segment",number);
        data.put("frames",frames);
        data.put("saved",preview ? frames : csv.saved());
        data.put("firstBatch",firstBatch);
        data.put("elapsed",elapsed);
        data.put("lastFrame",previous);
        data.put("deviceMs",last);
        data.put("gaps",gaps);
        data.put("missing",missing);
        data.put("timing",timing);
        data.put("skipped",skipped);
        data.put("rejected",decoder.rejected());
        data.put("baselineSeconds",baseline);
        data.put("probes",layout.probes());
        return data;
    }

    private void publish(boolean seal) throws IOException {
        lastUpdate = received;
        var live=stats();
        live.put("traces",NirScanHealth.evaluate(730,recent,false).traces());
        live.put("points",detail.peekLast());
        // 帧计数和波形同一次原子发布。不能先删除再重命名，也不能混读两次快照。
        byte[] header=json(live).getBytes(StandardCharsets.UTF_8);
        var tmp=dir.resolve("window.tmp");
        try (var out = new DataOutputStream(new BufferedOutputStream(Files.newOutputStream(tmp)))) {
            out.writeInt(header.length);
            out.write(header);
            for (var row:detail) for (var p:row)
                for (Double[] values:List.of(p.intensity(),p.deltaOd(),p.smooth(),p.hemoglobin()))
                    for (Double v:values) out.writeDouble(v == null ? Double.NaN : v);
        }
        // Windows 读取中的文件可能拒绝被替换。每次发布独立文件，保留最近两份。
        var snapshot=dir.resolve("live-"+(++publication)+".dat");
        Files.move(tmp,snapshot,StandardCopyOption.ATOMIC_MOVE);
        published.addLast(snapshot);
        while (published.size()>2) {
            try {
                Files.deleteIfExists(published.getFirst());
                published.removeFirst();
            } catch (IOException busy) {
                // 清理延后到下次发布，不能让过期短窗阻塞原始流接收。
                break;
            }
        }
        if (seal) {
            // Python 只在接收进程退出后读取质控摘要。
            Files.write(dir.resolve("live.json"),header);
        }
    }

    private void closeSegment() throws IOException {
        if (csv==null) return;
        csv.close();
        if (csv.error()!=null || !preview && frames!=csv.saved()) throw new IOException("WRITE");
        publish(true);
        var run=stats();
        run.put("formalFrames",preview ? 0 : frames);
        run.put("firstPhase",preview ? "PREVIEW" : "FORMAL");
        run.put("phase","SAVED");
        run.put("mode",tcp ? "tcp" : "bin");
        run.put("endedMillis",System.currentTimeMillis());
        run.put("rawFile","raw.bin");
        run.put("sourceCount",1);
        Files.writeString(segment.resolve("run.json"),json(run),CREATE_NEW);
        segments.add(run);
        csv=null;
    }

    private void read(InputStream in, OutputStream raw) throws IOException {
        byte[] bytes=new byte[8192];
        long total=0, idle=System.currentTimeMillis();
        while (true) {
            int n;
            try { n=in.read(bytes); }
            catch (SocketTimeoutException e) {
                if (Files.exists(dir.resolve("stop")) || System.currentTimeMillis()-idle>15000) break;
                continue;
            }
            if (n<0) break;
            received=idle=System.currentTimeMillis();
            if ((total+=n)>64L*1024*1024) throw new IOException("LIMIT");
            raw.write(bytes,0,n);
            if (!failed) try { decoder.accept(bytes,n,this::frame); }
            catch (RuntimeException e) { failed=true; System.err.println(e.getMessage()); }
            if (tcp && Files.exists(dir.resolve("stop"))) break;
        }
        if (!failed) closeSegment();
        var result=new LinkedHashMap<String,Object>();
        result.put("segments",segments);
        result.put("stopped",stopped);
        result.put("incomplete",failed || decoder.incomplete() || total!=acceptedBytes);
        result.put("rejected",decoder.rejected());
        result.put("skipped",skipped);
        result.put("failed",failed);
        Files.writeString(dir.resolve("receipt.json"),json(result),CREATE_NEW);
    }

    public static void main(String[] args) throws IOException {
        Path dir=Path.of(args[0]);
        var receiver=new Receiver(dir,Integer.parseInt(args[1]),args.length==4);
        try (var out=Files.newOutputStream(dir.resolve("raw.bin"),CREATE_NEW)) {
            if (receiver.tcp) try (var socket=new Socket()) {
                socket.connect(new InetSocketAddress(args[2],Integer.parseInt(args[3])),3000);
                socket.setSoTimeout(500);
                receiver.read(socket.getInputStream(),out);
            } else try (var in=Files.newInputStream(Path.of(args[2]))) { receiver.read(in,out); }
        }
    }
}
