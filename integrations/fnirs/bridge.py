"""本机单次作业入口。参数由后端签发，工具包只读，所有写入限定在私有作业目录。"""
import hashlib
import json
import math
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import threading
import time
import traceback

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("FNIRS_ROOT", HERE.parents[1] / "server/.fnirs")).resolve()
KIT = Path(os.environ.get("FNIRS_TOOLKIT", HERE.parents[2] / "fNIRS-Toolkit")).resolve()
CLASSES = ROOT / "classes"
SAMPLE = KIT / "examples/decoded/sample.bin"
SD_SIZE = 5348
sys.path.insert(0, str(KIT / "processing"))
sys.path.insert(0, str(KIT / "examples"))


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def save(path, value):
    tmp = path.with_suffix(".part")
    tmp.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False), "utf-8")
    tmp.replace(path)


def load(path):
    return json.loads(path.read_text("utf-8"))


def read_sd(sd):
    """解析慧创 SD 布局，仅返回波长和 48 对有序探头几何。"""
    def integers(offset, count=1):
        return struct.unpack_from(">" + "I" * count, sd, offset)

    if (len(sd) < 1124 or integers(4)[0] != 0xABCD1234
            or integers(24, 3) != (24, 16, 48)
            or integers(len(sd) - 4)[0] not in (0x1234ABCD, 0xEFFFABCD)):
        raise ValueError("Unsupported SD")
    waves = list(integers(12, 3))
    probes = []
    for i in range(40):
        number, x, y = struct.unpack_from(">iii", sd, 64 + i * 12)
        if number != (i if i < 24 else i - 24):
            raise ValueError("SD probe index")
        probes.append((x, y))
    pairs = []
    seen = set()
    for i in range(48):
        source, detector = struct.unpack_from(">ii", sd, 544 + i * 12)
        if not (0 <= source < 24 and 0 <= detector < 16) or (source, detector) in seen:
            raise ValueError("SD pair")
        seen.add((source, detector))
        sx, sy = probes[source]
        dx, dy = probes[24 + detector]
        pairs.append((i + 1, source + 1, detector + 1, sx, sy, dx, dy))
    return dict(wavelengths=waves, pairs=pairs)


def build_template():
    path = KIT / "viewer/public/layout.sd"
    template = read_sd(path.read_bytes())
    sample = read_sd(SAMPLE.read_bytes()[40:40 + SD_SIZE])
    geometry = template["pairs"]
    sample_layout = sample["pairs"]
    match = geometry == sample_layout
    return dict(file="viewer/public/layout.sd", digest=digest(path),
                wavelengths=template["wavelengths"], dataWavelengths=sample["wavelengths"],
                mismatch=template["wavelengths"] != sample["wavelengths"], geometryMatch=match,
                channels=len(geometry), warning=None if match else "头帽模板几何与样本布局不一致",
                geometry=[list(p) for p in geometry], sampleLayout=[list(p) for p in sample_layout])


def template_record():
    path = ROOT / "template.json"
    if path.exists():
        try:
            value = load(path)
            if value.get("geometry"):
                return value
        except (OSError, ValueError):
            pass
    return build_template()


def run_command(cmd, **kwargs):
    """Windows 下避免子进程再弹出控制台窗口，同时保留输出落盘。"""
    if os.name == "nt":
        kwargs.setdefault("creationflags", subprocess.CREATE_NO_WINDOW)
        kwargs.setdefault("stdout", 1)
        kwargs.setdefault("stderr", 2)
    return subprocess.run(cmd, **kwargs)


def setup():
    import numpy
    import scipy
    import nirscan_preprocessing
    assert numpy.__version__ == "2.4.2" and scipy.__version__ == "1.17.1"
    assert nirscan_preprocessing.HZ == 11
    assert digest(SAMPLE) == "c310a433d893ea000591fa066c2b388b4522335cfae5141f232041603f2f2a14"
    assert struct.unpack_from(">iii", SAMPLE.read_bytes(), 52) == (730, 808, 850)
    template = build_template()
    if not template["geometryMatch"]:
        raise AssertionError("SD template geometry mismatch")
    ROOT.mkdir(parents=True, exist_ok=True)
    save(ROOT / "template.json", template)
    print("TCP 730/808/850 nm | SD", "/".join(str(w) for w in template["wavelengths"]))
    if template["mismatch"]:
        print("WARNING: 模板波长", "/".join(map(str, template["wavelengths"])),
              "与采集波长", "/".join(map(str, template["dataWavelengths"])),
              "不一致，仅复用几何信息")
    CLASSES.mkdir(parents=True, exist_ok=True)
    pairs = template["sampleLayout"]
    save(ROOT / "pairs.json", [f"S{p[1]}-D{p[2]}" for p in pairs])
    run_command(["javac", "-encoding", "UTF-8", "-d", CLASSES, *sorted((KIT / "java").glob("*.java")),
                 HERE / "Receiver.java"], check=True)
    print("Java + Python ready")


def fixtures():
    """导入测试只信任在本机封存过、摘要完全匹配的合成记录。"""
    folder = ROOT / "fixtures"
    folder.mkdir(exist_ok=True)
    for mode, seconds in (("REST", 370), ("TASK", 330)):
        for number in (1, 2):
            file = folder / f"{mode}-{number}.bin"
            if file.exists():
                continue
            synthesize(file, seconds, number*107 + seconds, mode)
            save(folder / (digest(file) + ".json"), dict(mode=mode, age=8, baseline=60,
                 eyes="OPEN", posture="SITTING", number=number))


def synthesize(path, seconds, seed, mode, bad=(), baseline=60):
    """每次独立生成连续光强，沿用样本已验证的布局，不循环或拼接原波形。"""
    from generate import frame, control
    with SAMPLE.open("rb") as f:
        layout = f.read(5392)
    slots = []
    for c in range(48):
        s, d = struct.unpack_from(">ii", layout, 584 + c * 12)
        slots.extend((s, wave, d, c) for wave in range(3))
    slots.sort()
    phase = (seed % 997) / 137
    amplitude = .002 + .0002 * (seed % 11)
    with path.open("xb") as out:
        out.write(layout)
        out.write(control(1))
        for i in range(round(seconds * 11)):
            t = i / 11
            row = frame(1828)
            struct.pack_into(">Id", row, 36, i + 1, 0.)
            struct.pack_into(">d", row, 1808, t * 1000)
            if mode == "TASK":
                response = sum(math.exp(-((t - baseline - start - 12) / 7) ** 2) for start in (0, 35, 75, 150, 185, 225))
            else:
                response = math.sin(.18*t + phase)
            values = []
            for _, w, _, c in slots:
                x = .001 * math.sin(6*t+w+c) + .0014 * math.cos(.36*t+c+phase)
                x += amplitude * (1, .35, -.8)[w] * response
                values.append(0. if c+1 in bad else (116 + 2*c + 8*w)*(1 + x))
            struct.pack_into(">144d", row, 616, *values)
            out.write(row)
        out.write(control(-1))


def loopback(listener, path, speed, cut):
    with listener:
        listener.settimeout(12)
        with listener.accept()[0] as client, path.open("rb") as stream:
            # 任意拆包，实时模式则依据单调时钟逐帧发送。
            if speed:
                client.sendall(stream.read(5440))
                start = time.monotonic()
                i = 0
                while block := stream.read(1828):
                    time.sleep(max(0, start + i / (11*speed) - time.monotonic()))
                    if cut and i == cut:
                        client.sendall(block[:320])
                        return
                    client.sendall(block)
                    i += 1
            else:
                limit = 5440+cut*1828+320 if cut else path.stat().st_size
                while limit and (block := stream.read(min(1379,limit))):
                    client.sendall(block)
                    limit -= len(block)


def capture(folder, spec):
    preview = spec["phase"] == "PREVIEW"
    baseline = 0 if preview else spec["baseline"]
    cmd = ["java", "-Xmx512m", "-cp", CLASSES, "fnirs.Receiver", folder, str(baseline)]
    src = spec["source"]
    expected = None
    if src in ("HUICHUANG", "HUICHUANG_REPLAY"):
        host = os.environ.get("FNIRS_DEVICE_HOST")
        port = os.environ.get("FNIRS_DEVICE_PORT")
        if src == "HUICHUANG_REPLAY":
            if (os.environ.get("FNIRS_DEVICE_REPLAY") != "true" or host != "127.0.0.1"
                    or not port or not port.isascii() or not port.isdecimal() or not 1 <= int(port) <= 65535):
                raise ValueError("DEVICE_REPLAY_DISABLED")
        elif os.environ.get("FNIRS_DEVICE_VERIFIED") != "true":
            raise ValueError("DEVICE_DISABLED")
        cmd.extend([host, port])
    else:
        path = folder / "input.bin"
        if src == "SAMPLE":
            path = SAMPLE
        elif src not in ("UPLOAD", "SIMULATION"):
            seconds = 22 if preview else spec["seconds"]
            synthesize(path, seconds, spec["seed"], spec["mode"], spec.get("bad", []), spec["baseline"])
        expected = digest(path)
        if src == "LOOPBACK":
            listener = socket.socket()
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            cmd.extend(["127.0.0.1", str(listener.getsockname()[1])])
            threading.Thread(target=loopback, daemon=True, args=(listener, path, spec.get("speed", 0),
                             spec.get("cut", 0))).start()
        else:
            cmd.append(path)
    run_command(cmd, check=True, timeout=1800)
    receipt = load(folder / "receipt.json")
    raw = folder / "raw.bin"
    receipt.update(sha256=digest(raw), bytes=raw.stat().st_size, phase=spec["phase"], source=src)
    receipt["identical"] = expected == receipt["sha256"] if expected else None
    template = template_record()
    expected_geometry = [(p[1], p[2], p[3], p[4], p[5], p[6]) for p in template["geometry"]]
    template_match = bool(receipt["segments"]) and all(
        [(p["source"], p["detector"], p["sx"], p["sy"], p["dx"], p["dy"]) for p in seg.get("probes", [])]
        == expected_geometry for seg in receipt["segments"])
    receipt["template"] = dict(wavelengths=template["wavelengths"],
                               dataWavelengths=template["dataWavelengths"],
                               mismatch=template["mismatch"], geometryMatch=template_match,
                               digest=template.get("digest"))
    receipt["complete"] = bool(receipt["segments"] and receipt["stopped"] and not receipt["skipped"]
                               and not receipt["rejected"] and not receipt["incomplete"]
                               and receipt["identical"] is not False and template_match)
    if receipt["segments"]:
        live = load(folder / "live.json")
        receipt["quality"] = [{k: v for k, v in trace.items() if k != "values"} for trace in live["traces"]]
    for seg in receipt["segments"]:
        directory = folder / f"segment-{seg['segment']}"
        seg["runHash"] = digest(directory / "run.json")
        if not preview:
            seg["signalsHash"] = digest(directory / "signals.csv")
    return receipt


def execute(folder, spec):
    if spec["phase"] == "ANALYSIS":
        from analysis import analyze
        source = folder.parent / spec["capture"]
        manifest = spec["manifest"]
        if (source.parent != folder.parent or manifest["phase"] != "FORMAL"
                or digest(source / "raw.bin") != manifest["sha256"]):
            raise ValueError("DIGEST")
        reports = []
        for seg in manifest["segments"]:
            directory = source / f"segment-{seg['segment']}"
            if digest(directory / "run.json") != seg["runHash"] or digest(directory / "signals.csv") != seg["signalsHash"]:
                raise ValueError("DIGEST")
            reports.append(analyze(directory, folder, spec, seg))
        return {"segments": reports, "numpy": sys.modules["numpy"].__version__,
                "scipy": sys.modules["scipy"].__version__, "version": "toolkit-1", "hz": 11}
    return capture(folder, spec)


def job(ticket):
    # 与 ROOT 使用同一实际路径，兼容 Windows 临时目录的 8.3 短路径。
    folder = Path.cwd().resolve()
    # 仅从继承的标准输入接受一次性令牌，作业不能指定任意输出目录。
    if ROOT not in folder.parents or folder.name != ticket["job"] or folder.parent.name != ticket["session"]:
        raise ValueError("JOB")
    if time.time() > ticket["expires"] or digest(folder / "request.json") != ticket["digest"]:
        raise ValueError("EXPIRED")
    (folder / "claim").open("x").close()
    spec = load(folder / "request.json")
    save(folder / "pid.json", {"pid": os.getpid()})
    try:
        result = execute(folder, spec)
        save(folder / "done.json", {"result": result})
    except Exception as exc:
        traceback.print_exc()
        save(folder / "done.json", {"error": "输入摘要不一致" if str(exc) == "DIGEST" else "处理失败，请核查布局、波长、采样节奏及文件完整性"})


if __name__ == "__main__":
    if sys.argv[1:] == ["setup"]:
        setup()
    elif sys.argv[1:] == ["fixtures"]:
        fixtures()
    elif sys.argv[1:] == ["job"]:
        job(json.load(sys.stdin))
    else:
        raise SystemExit("setup | job")
