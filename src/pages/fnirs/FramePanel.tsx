import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, IconButton, SectionCard } from '@/components/ui'
import { fmt, useFnirs, type RecordedFrame, type Session } from '@/services/fnirs'
import { apiResourceUrl } from '@/services/http'
import { MiniSelect, miniInputClass } from './controls'

const waves = [730, 808, 850]
const flags: Record<string, string> = {
  OK: '有效',
  BASELINE: '基线',
  RETRY: '重建基线',
  NO_BASELINE: '缺基线',
  NON_FINITE: '缺失',
  LOW: '偏低',
  HIGH: '偏高',
  JUMP: '突变',
  UNPAIRED: '未配对',
}
const pageSize = 50
type ScrollPosition = { page: number; left: number; top: number }

export function FramePanel({
  sessionId, segment, channel, allowExport,
}: {
  sessionId: string
  segment: number
  channel: number
  allowExport: boolean
}) {
  const [page, setPage] = useState(1)
  const [attempt, setAttempt] = useState(0)
  const position = useRef<ScrollPosition>({ page: 1, left: 0, top: 0 })
  const base = '/sessions/' + sessionId
  const url = base + '/frames?segment=' + segment + '&channel=' + channel + '&page=' + page + '&pageSize=' + pageSize
  return (
    <div className="overflow-hidden rounded-control border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h3 className="text-label font-semibold text-ink-900">设备采集帧 · 第 {segment} 段 · CH{channel}</h3>
        {allowExport && (
          <a className="text-label font-medium text-brand-700"
            href={apiResourceUrl('/fnirs' + base + '/signals.csv?segment=' + segment)}>
            导出本段全通道信号 CSV
          </a>
        )}
      </div>
      <FramePage
        key={url + '-' + attempt}
        url={url}
        page={page}
        position={position}
        go={setPage}
        retry={() => setAttempt((n) => n + 1)}
      />
    </div>
  )
}

// 页码属于采集段，表格、输入和错误只属于当前通道的当页请求。
function FramePage({ url, page, position, go, retry }: {
  url: string
  page: number
  position: RefObject<ScrollPosition>
  go: (page: number) => void
  retry: () => void
}) {
  const { data, error } = useFnirs<{ frames: RecordedFrame[]; total: number }>(url)
  const [draft, setDraft] = useState(String(page))
  const [invalid, setInvalid] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!viewport.current) return
    // 换通道仍可查看同一行的同一波长。翻页从首行开始，保留横向位置。
    const saved = position.current
    viewport.current.scrollLeft = saved.left
    viewport.current.scrollTop = saved.page === page ? saved.top : 0
  }, [data, page, position])
  if (!data?.frames.length) {
    return (
      <div className="flex flex-wrap items-center gap-2 px-3 py-4 text-xs text-ink-600">
        {error ? (
          <>
            <span role="alert" className="text-danger-600">{error}</span>
            <Button size="sm" variant="outline" onClick={retry}>重试</Button>
          </>
        ) : <span role="status">{data ? '暂无采集帧' : '正在读取采集帧'}</span>}
        {page > 1 && (error || data) && (
          <Button size="sm" variant="ghost" onClick={() => go(1)}>首页</Button>
        )}
      </div>
    )
  }
  const offset = (page - 1) * pageSize
  const totalPages = Math.ceil(data.total / pageSize)
  return (
    <>
      <div
        ref={viewport}
        className="max-h-[460px] overflow-auto"
        onScroll={({ currentTarget }) => {
          position.current = { page, left: currentTarget.scrollLeft, top: currentTarget.scrollTop }
        }}
      >
        <table className="w-full min-w-[760px] text-left text-xs tabular-nums">
          <thead className="sticky top-0 z-10 bg-warm text-ink-600">
            <tr>
              {['设备帧号', '设备时间 (ms)', '段内时间 (s)', '接收时间戳 (ms)', '缺口',
                ...waves.map((wave) => wave + ' nm 光强 / 在线质检')].map((label) => (
                <th key={label} scope="col" className="whitespace-nowrap px-2 py-1.5 font-medium first:sticky first:left-0 first:bg-warm first:shadow-[1px_0_var(--color-line)]">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.frames.map((frame, index) => (
              <tr key={index} className="border-t border-line/60">
                <td className="sticky left-0 bg-white px-2 py-1.5 font-medium shadow-[1px_0_var(--color-line)]">{frame.frame}</td>
                <td className="px-2">{frame.deviceMs}</td>
                <td className="px-2">{frame.elapsed == null ? '' : fmt(frame.elapsed, 4)}</td>
                <td className="px-2">{frame.receivedEpochMs}</td>
                <td className={frame.gapBefore ? 'px-2 text-warning-700' : 'px-2'}>
                  {frame.gapBefore == null ? '' : frame.gapBefore ? '有' : '无'}
                </td>
                {waves.map((wave, i) => {
                  const flag = frame.quality[i]
                  return <td key={wave} className="px-2">
                    {frame.intensity[i] == null ? '' : fmt(frame.intensity[i], 3)}{' '}
                    {flag && <span className={flag === 'OK' ? 'text-ink-500' : 'text-warning-700'}>
                      {flags[flag] ?? flag}
                    </span>}
                  </td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav aria-label="采集帧分页" className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs tabular-nums">
        <span>第 {offset + 1}–{offset + data.frames.length} 条 / 共 {data.total} 条 · 第 {page}/{totalPages} 页</span>
        {totalPages > 1 && (
          <form
            className="flex flex-wrap items-center gap-1"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              const target = Number(draft)
              if (!Number.isInteger(target) || target < 1 || target > totalPages) {
                setInvalid(true)
                return
              }
              setDraft(String(target))
              go(target)
            }}
          >
            <IconButton size="sm" label="首页" disabled={page === 1} onClick={() => go(1)}><ChevronFirst /></IconButton>
            <IconButton size="sm" label="上一页" disabled={page === 1} onClick={() => go(page - 1)}><ChevronLeft /></IconButton>
            <input
              type="number" inputMode="numeric" min={1} max={totalPages} step={1} required
              aria-label="采集帧页码" aria-invalid={invalid}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value)
                setInvalid(false)
              }}
              className={miniInputClass + ' w-14 text-center'}
            />
            <Button type="submit" size="sm" variant="outline" className="h-7 px-2 text-xs">跳转</Button>
            <IconButton size="sm" label="下一页" disabled={page >= totalPages} onClick={() => go(page + 1)}><ChevronRight /></IconButton>
            <IconButton size="sm" label="末页" disabled={page >= totalPages} onClick={() => go(totalPages)}><ChevronLast /></IconButton>
          </form>
        )}
        {invalid && <span role="alert" className="w-full text-danger-600">请输入 1–{totalPages} 之间的整数页码</span>}
      </nav>
    </>
  )
}

export function SealedFrames({ session, allowExport }: { session: Session; allowExport: boolean }) {
  const [selected, selectSegment] = useState<number>()
  const [channel, selectChannel] = useState(1)
  const segments = session.captures.filter((capture) => capture.phase === 'FORMAL').at(-1)?.manifest.segments
  const segment = segments?.find((entry) => entry.segment === selected) ?? segments?.[0]
  if (!segment) return null
  return (
    <SectionCard title="封存信号" actions={
      <div className="flex flex-wrap gap-2">
        <MiniSelect label="采集段" value={segment.segment} onChange={(value) => selectSegment(Number(value))}>
          {segments?.map((entry) => <option key={entry.segment} value={entry.segment}>第 {entry.segment} 段</option>)}
        </MiniSelect>
        <MiniSelect label="通道" value={channel} onChange={(value) => selectChannel(Number(value))}>
          {Array.from({ length: 48 }, (_, i) => <option key={i + 1} value={i + 1}>CH{i + 1}</option>)}
        </MiniSelect>
      </div>
    }>
      <FramePanel key={session.id + '-' + segment.segment} sessionId={session.id}
        segment={segment.segment} channel={channel} allowExport={allowExport} />
    </SectionCard>
  )
}
