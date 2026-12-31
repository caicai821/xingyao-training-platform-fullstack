import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Field, Input, SectionCard } from '@/components/ui'
import { fnirs, fmt, huichuangReplay, modes, useFnirs, type Session, type Marker } from '@/services/fnirs'
import { cn } from '@/lib/utils'
import { SignalChart } from './Charts'
import { MiniSelect } from './controls'
import { kinds } from './ReportPanel'

type Live = {
  segment: number
  frames: number
  saved: number
  firstBatch: number
  elapsed: number
  missing: number
  timing: number
  skipped: number
  rejected: number
  traces: {
    band: string
    issues: string[]
    values: number[]
    cvPercent: number
    valid: number
    expected: number
    valid808: number
  }[]
  probes: { source: number; detector: number }[]
  detail: number[][]
  point: { baselineStart: number; features: { meanHbO: number; meanHbR: number; slopeHbO: number } }
}
const shape: Record<string, string> = { STAR: '★', CIRCLE: '●', TRIANGLE: '▲' }
const rules: Record<string, string> = { STAR: '看到星星时按空格', MEMORY: '和上一张相同时按空格' }
const issues: Record<string, string> = {
  HIGH: '过高',
  LOW: '过低',
  MISSING: '缺失',
  FLAT: '平坦',
  JUMP: '突变',
  VARIABLE: '波动',
  GAP: '缺口',
}

function Stimulus({ marker, practice = false }: { marker?: Marker; practice?: boolean }) {
  return (
    <div style={{ textAlign: 'center', fontSize: 'clamp(24px, 3.5vw, 46px)', fontWeight: 600 }}>
      {marker?.task && (
        <div>
          {practice && '试做 · '}
          {rules[marker.task]}
        </div>
      )}
      <div style={{ fontSize: marker ? 'min(32vh, 30vw)' : '1.75em', lineHeight: 1.5 }}>
        {marker?.shape ? shape[marker.shape] : '休息'}
      </div>
      {marker && <div style={{ fontSize: '0.75em' }}>第 {marker.trial} 张</div>}
    </div>
  )
}

function TaskScreen({
  s,
  first,
  record,
  child,
}: {
  s: Session
  first: number
  record: (m: Marker) => void
  child: Window | null
}) {
  const [current, show] = useState<Marker>()
  const [aborted, setAborted] = useState(false)
  const schedule = useRef(s.schedule)
  useEffect(() => {
    const display = child ?? window
    const origin = performance.timeOrigin - first
    const now = () => (origin + performance.now()) / 1000
    let active: Marker | undefined
    let next = schedule.current.findIndex((e) => e.time >= now() - 0.1)
    let stopped = false
    function interrupt() {
      if (stopped) return
      stopped = true
      setAborted(true)
      show(undefined)
      active = undefined
      record({ kind: 'ABORT', time: now() })
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        interrupt()
        return
      }
      if (e.code === 'Space' && !e.repeat && active && e.target === display.document.body) {
        e.preventDefault()
        record({ ...active, kind: 'ANSWER', time: now(), action: 'SPACE' })
      }
    }
    if (display.closed) {
      interrupt()
      return
    }
    const doc = display.document
    let blurred: number | undefined
    const checkFocus = () => {
      clearTimeout(blurred)
      blurred = window.setTimeout(() => {
        if (display.closed || (!document.hasFocus() && !doc.hasFocus())) interrupt()
      }, 150)
    }
    const timer = window.setInterval(() => {
      if (display.closed || doc.hidden) interrupt()
      if (stopped || next < 0) return
      const m = schedule.current[next]
      if (!m || now() < m.time) return
      if (now() - m.time > 0.5) {
        interrupt()
        return
      }
      const { clock: _, ...marker } = m
      active = m.kind === 'STIMULUS' ? marker : undefined
      show(active)
      next++
      record({ ...marker, time: now() })
    }, 20)
    const hide = () => {
      if (doc.hidden) interrupt()
    }
    display.addEventListener('keydown', key)
    display.addEventListener('blur', checkFocus)
    display.addEventListener('pagehide', interrupt)
    if (child) window.addEventListener('blur', checkFocus)
    window.addEventListener('pagehide', interrupt)
    doc.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(blurred)
      clearInterval(timer)
      display.removeEventListener('keydown', key)
      display.removeEventListener('blur', checkFocus)
      display.removeEventListener('pagehide', interrupt)
      window.removeEventListener('blur', checkFocus)
      window.removeEventListener('pagehide', interrupt)
      doc.removeEventListener('visibilitychange', hide)
    }
  }, [first, record, child])
  if (child)
    return (
      <>
        <span>
          {aborted
            ? '儿童任务已中断 · 接收继续'
            : '儿童窗口 · ' +
              (current?.task
                ? modes[current.task] + ' 第 ' + current.round + ' 轮 · 第 ' + current.trial + ' 张'
                : '休息')}
        </span>
        {!aborted && (
          <Button variant="outline" onClick={() => child.focus()}>
            切到儿童窗口
          </Button>
        )}
        {!child.closed && !aborted && createPortal(<Stimulus marker={current} />, child.document.body)}
      </>
    )
  if (aborted) return <span>任务已中断 · 接收继续</span>
  return (
    <div
      className="grid min-h-56 place-content-center bg-muted text-center"
      onPointerDown={(e) => e.preventDefault()}
    >
      <Stimulus marker={current} />
    </div>
  )
}

type CaptureProps = {
  s: Session
  act: (op: string, body?: unknown) => void
  refresh: number
}

// 仅在同一次准备与正式接收之间保留儿童窗口。实时数据仍按阶段重新读取。
export function CapturePanel(props: CaptureProps) {
  const [child, setChild] = useState<Window | null>(null)
  const [blocked, setBlocked] = useState(false)
  const ready = props.s.state === 'READY'
  const formal = props.s.state === 'FORMAL'
  useEffect(
    () => () => {
      child?.close()
    },
    [child],
  )
  useEffect(() => {
    if (!child || formal) return
    if (!ready) {
      setChild(null)
      return
    }
    const close = () => setChild(null)
    child.addEventListener('pagehide', close)
    return () => child.removeEventListener('pagehide', close)
  }, [child, ready, formal])
  function openChild() {
    if (child && !child.closed) return child.focus()
    const popup = window.open('', '_blank', 'popup,width=960,height=720')
    setBlocked(!popup)
    if (!popup) return
    popup.document.title = '儿童作答'
    popup.document.documentElement.lang = 'zh-CN'
    Object.assign(popup.document.body.style, {
      margin: '0',
      display: 'grid',
      placeItems: 'center',
      height: '100vh',
      background: '#f6fafc',
      color: '#12465a',
      fontFamily: 'Microsoft YaHei, sans-serif',
    })
    setChild(popup)
  }
  return (
    <>
      {ready && props.s.mode === 'TASK' && props.s.protocol.realtime && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={openChild}>
            {child ? '切到儿童窗口' : '打开儿童窗口'}
          </Button>
          {blocked && <span role="alert">弹窗被拦截，可允许弹窗后重试或在本页作答</span>}
        </div>
      )}
      <CaptureStage {...props} key={props.s.state} child={child} />
    </>
  )
}

function CaptureStage({ s, act, refresh, child }: CaptureProps & { child: Window | null }) {
  const [bad, setBad] = useState(''),
    [channel, select] = useState(1),
    [wave, setWave] = useState(730),
    [column, setColumn] = useState(0)
  const [trial, setTrial] = useState(-1),
    [eventError, setEventError] = useState('')
  const last = s.captures.at(-1)
  const running = ['PREVIEW', 'FORMAL'].includes(s.state)
  const ready = s.state === 'READY'
  const showLive = running || ready || s.state === 'REVIEW'
  const base = '/sessions/' + s.id
  const { data: l, error } = useFnirs<Live>(
    showLive ? base + '/live?channel=' + channel + '&wave=' + wave : null,
    refresh,
    running ? 1100 : 0,
  )
  const seq = useRef(s.sequence)
  const [firstBatch, setFirstBatch] = useState<number>()
  useEffect(() => {
    if (s.state === 'FORMAL' && l?.firstBatch && !firstBatch) setFirstBatch(l.firstBatch)
  }, [s.state, l?.firstBatch, firstBatch])
  const queue = useRef(Promise.resolve())
  const record = useCallback(
    (m: Marker) => {
      const payload = {
        sequence: ++seq.current,
        event: { ...m, atMs: performance.timeOrigin + performance.now() },
      }
      queue.current = queue.current.then(async () => {
        try {
          await fnirs(base + '/events', payload)
        } catch {
          try {
            await fnirs(base + '/events', payload)
          } catch {
            setEventError('标记未写入，请复核事件记录')
          }
        }
      })
    },
    [base],
  )
  const current = l?.traces[channel - 1],
    probe = l?.probes[channel - 1],
    features = l?.point.features
  const bandCounts = l
    ? {
        good: l.traces.filter((trace) => trace.band === 'good').length,
        fair: l.traces.filter((trace) => trace.band === 'fair').length,
        poor: l.traces.filter((trace) => trace.band === 'poor').length,
        unknown: l.traces.filter((trace) => !['good', 'fair', 'poor'].includes(trace.band)).length,
      }
    : undefined
  const exercises = s.schedule.filter(
    (m) =>
      m.kind === 'STIMULUS' &&
      m.round === 1 &&
      (m.trial ?? 0) < 4 &&
      last?.checks.some((c) => c.id === m.task && c.ok),
  )
  const exercise = exercises[trial]
  useEffect(() => {
    if (!ready || !exercise || !child || child.closed) return
    const practice = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault()
        setTrial((t) => t + 1)
      }
    }
    child.addEventListener('keydown', practice)
    return () => child.removeEventListener('keydown', practice)
  }, [child, exercise, ready])
  const loopback = s.source === 'LOOPBACK'
  const replay = s.source === huichuangReplay
  const preview = () => act('/preview', loopback && bad ? { bad: bad.split(/[,， ]+/).map(Number) } : {})
  return (
    <SectionCard
      title={loopback ? '本机 TCP 回环' : replay ? '慧创 TCP 回放' : '离线接收'}
      actions={
        <span>
          {s.protocol.id} · 基线 {s.protocol.baseline} s
        </span>
      }
    >
      <div className="space-y-4">
        {firstBatch && s.protocol.realtime && s.mode === 'TASK' && (
          <TaskScreen first={firstBatch} s={s} record={record} child={child} />
        )}
        {child &&
          !child.closed &&
          !firstBatch &&
          createPortal(<Stimulus marker={exercise} practice />, child.document.body)}
        {(loopback || replay) && ['PREPARED', 'REVIEW', 'READY'].includes(s.state) && (
          <div className="flex flex-wrap items-end gap-3">
            {loopback && (
              <Field label="故障通道">
                <Input className="w-36" value={bad} placeholder="无" onChange={(e) => setBad(e.target.value)} />
              </Field>
            )}
            <Button onClick={preview} variant={last ? 'outline' : 'primary'}>
              {last ? '重新预采集' : '启动预采集'}
            </Button>
            {s.state === 'REVIEW' && (
              <Button
                disabled={!last?.manifest.complete || !last?.checks.some((c) => c.ok)}
                onClick={() => act('/preview/finish')}
              >
                确认结束预采集
              </Button>
            )}
            {ready && s.mode === 'TASK' && (
              <Button
                variant="secondary"
                onClick={() => setTrial(trial >= exercises.length - 1 ? 0 : trial + 1)}
              >
                任务试做
              </Button>
            )}
            {ready && (
              <Button
                onClick={() => {
                  setTrial(-1)
                  child?.focus()
                  act('/formal', { snapshot: last?.id })
                }}
              >
                正式接收
              </Button>
            )}
          </div>
        )}
        {ready && exercise?.task && (
          <div className="p-5 text-center">
            {rules[exercise.task]} · 试做
            <button className="block w-full text-6xl text-brand-600" onClick={() => setTrial(trial + 1)}>
              {shape[exercise.shape!]}
            </button>
            <Button variant="outline" onClick={() => setTrial(trial + 1)}>
              等待下一张
            </Button>
          </div>
        )}
        {last?.phase === 'PREVIEW' && (
          <div className="flex flex-wrap gap-4">
            {last.checks.map((c) => (
              <span key={c.id} className={c.ok ? 'text-brand-600' : 'text-warning-600'}>
                {modes[c.id]} · {c.ok ? '可继续' : '需调整'} · 可用 {c.available} / 最低 {c.minimum}{' '}
                {c.missing.map((n) => ' 缺 CH' + n)}
              </span>
            ))}
          </div>
        )}
        {error && <div>{error}</div>}
        {running && !l && <div>等待首帧…</div>}
        {l && current && probe && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
              <MiniSelect label="波长" value={wave} onChange={(value) => setWave(Number(value))}>
                {[730, 808, 850].map((w) => (
                  <option key={w} value={w}>
                    {w} nm
                  </option>
                ))}
              </MiniSelect>
              <span>
                第 {l.segment} 段 · {fmt(l.elapsed, 2)} s · 解析 {l.frames} · 已写 {l.saved} · 缺号{' '}
                {l.missing} · 时序缺口 {l.timing} · 跳过 {l.skipped} · 拒收 {l.rejected}
              </span>
              <span>{running ? '接收中' : last?.manifest.complete ? '末帧完整' : '未完整封存'}</span>
            </div>
            {s.state === 'FORMAL' && (
              <>
                <strong>
                  {l.elapsed < s.protocol.baseline ? '正式基线' : s.mode === 'REST' ? '静息测量' : '任务测量'}{' '}
                  · {s.protocol.eyes === 'OPEN' ? '睁眼' : '闭眼'} ·{' '}
                  {s.protocol.posture === 'SITTING' ? '坐姿' : '仰卧'}
                </strong>
                {s.protocol.realtime && (
                  <div className="flex flex-wrap gap-2">
                    {(s.mode === 'TASK'
                      ? ['PROMPT', 'PROXY', 'TOLD', 'INTERRUPT']
                      : ['DISTURBANCE', 'INTERRUPT']
                    ).map((kind) => (
                      <Button
                        key={kind}
                        variant="outline"
                        onClick={(e) => {
                          record({
                            kind,
                            time: (performance.timeOrigin + performance.now() - l.firstBatch) / 1000,
                          })
                          e.currentTarget.blur()
                        }}
                      >
                        {kinds[kind]}
                      </Button>
                    ))}
                  </div>
                )}
                {eventError && <div className="text-danger-600">{eventError}</div>}
              </>
            )}
            <div className="overflow-hidden rounded-control border border-line bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-2.5 py-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-label text-ink-900">
                    CH{channel} · S{probe.source}–D{probe.detector}
                  </strong>
                  <span className="text-ink-500">
                    有效 {current.valid}/{current.expected} · 808 nm 有效 {current.valid808} · CV{' '}
                    {fmt(current.cvPercent, 2)}% ·{' '}
                    <span
                      className={
                        current.band === 'good'
                          ? 'font-medium text-brand-700'
                          : 'font-medium text-warning-600'
                      }
                    >
                      {current.band === 'good'
                        ? '稳定'
                        : current.issues.map((i) => issues[i]).join('、') || '待复查'}
                    </span>
                  </span>
                  <span className="text-ink-500">
                    参考起点 {fmt(l.point.baselineStart, 1)} s · 近 10 秒 ΔHbO 均值 {fmt(features?.meanHbO)} ·
                    斜率 {fmt(features?.slopeHbO)}
                  </span>
                </div>
                <MiniSelect label="显示" value={column} onChange={(value) => setColumn(Number(value))}>
                  {['光强', 'ΔOD', '平滑 ΔOD', 'ΔHbO', 'ΔHbR', 'ΔHbT'].map((name, index) => (
                    <option key={name} value={index}>
                      {name}
                    </option>
                  ))}
                </MiniSelect>
              </div>
              <div className="p-2">
                <SignalChart
                  points={l.detail.map((v, i) => [
                    l.elapsed - (l.detail.length - 1 - i) / 11,
                    v[column < 3 ? column * 3 + [730, 808, 850].indexOf(wave) : 6 + column],
                  ])}
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h3 className="text-label font-semibold text-ink-900">实时通道健康</h3>
                  <span className="text-[10px] text-ink-400">近 10 秒 · 各通道独立量程</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="rounded-full border border-line bg-white px-2 py-0.5 text-ink-600">
                    全部 <strong className="tnum text-ink-800">{l.traces.length}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-brand-700">
                    <span className="size-1.5 rounded-full bg-brand-500" />
                    正常 <strong className="tnum">{bandCounts?.good ?? 0}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-warning-500/30 bg-warning-50 px-2 py-0.5 text-warning-600">
                    <span className="size-1.5 rounded-full bg-warning-500" />
                    需关注 <strong className="tnum">{bandCounts?.fair ?? 0}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-danger-300/60 bg-danger-50 px-2 py-0.5 text-danger-600">
                    <span className="size-1.5 rounded-full bg-danger-500" />
                    不可用 <strong className="tnum">{bandCounts?.poor ?? 0}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-muted px-2 py-0.5 text-ink-500">
                    <span className="size-1.5 rounded-full bg-ink-300" />
                    待判断 <strong className="tnum">{bandCounts?.unknown ?? 0}</strong>
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                {l.traces.map((trace, index) => {
                  const active = channel === index + 1
                  const percent =
                    trace.expected > 0 ? Math.round((trace.valid / trace.expected) * 100) : 0
                  const status =
                    trace.band === 'good'
                      ? '正常'
                      : trace.band === 'fair'
                        ? trace.issues.length
                          ? trace.issues.map((issue) => issues[issue]).join('、')
                          : '需关注'
                        : trace.band === 'poor'
                          ? trace.issues.length
                            ? trace.issues.map((issue) => issues[issue]).join('、')
                            : '不可用'
                          : '待判断'
                  return (
                    <button
                      key={index}
                      type="button"
                      onClick={() => select(index + 1)}
                      title={
                        'CH' +
                        String(index + 1).padStart(2, '0') +
                        ' · ' +
                        status +
                        ' · 有效 ' +
                        trace.valid +
                        '/' +
                        trace.expected +
                        ' · 808 nm 有效 ' +
                        trace.valid808 +
                        ' · CV ' +
                        fmt(trace.cvPercent, 2) +
                        '%'
                      }
                      aria-pressed={active}
                      className={cn(
                        'min-w-0 rounded-md border px-1.5 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
                        active
                          ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-400'
                          : trace.band === 'good'
                            ? 'border-line bg-white hover:border-brand-200'
                            : trace.band === 'fair'
                              ? 'border-warning-500/40 bg-warning-50 hover:border-warning-500'
                              : trace.band === 'poor'
                                ? 'border-danger-300 bg-danger-50 hover:border-danger-500'
                                : 'border-line bg-muted',
                      )}
                    >
                      <div className="flex items-center justify-between gap-1 leading-none">
                        <strong className="tnum text-[11px] text-ink-800">
                          CH{String(index + 1).padStart(2, '0')}
                        </strong>
                        <span className="tnum text-[10px] text-ink-500">{percent}%</span>
                      </div>
                      <div className="my-0.5">
                        <SignalChart compact points={trace.values.map((value, k) => [k, value])} />
                      </div>
                      <div
                        className={cn(
                          'flex items-center gap-1 text-[9px] leading-none',
                          trace.band === 'good'
                            ? 'text-brand-700'
                            : trace.band === 'fair'
                              ? 'text-warning-600'
                              : trace.band === 'poor'
                                ? 'text-danger-600'
                                : 'text-ink-500',
                        )}
                      >
                        <span
                          className={cn(
                            'size-1 shrink-0 rounded-full',
                            trace.band === 'good'
                              ? 'bg-brand-500'
                              : trace.band === 'fair'
                                ? 'bg-warning-500'
                                : trace.band === 'poor'
                                  ? 'bg-danger-500'
                                  : 'bg-ink-300',
                          )}
                        />
                        <span className="truncate">{status}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </SectionCard>
  )
}
