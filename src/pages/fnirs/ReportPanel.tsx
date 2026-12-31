import { useContentChange } from '@/hooks/useMotion'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Tabs } from '@/components/ui'
import { apiResourceUrl } from '@/services/http'
import {
  date,
  fmt,
  memberSimulation,
  modes,
  useFnirs,
  type Features,
  type Marker,
  type Measure,
  type Point,
  type Report,
  type Session,
  type Trace,
} from '@/services/fnirs'
import { cn } from '@/lib/utils'
import { SignalChart, TraceStack, formatFeature } from './Charts'
import { ChannelRail, levelBadge, levelText, qualityLevel } from './ChannelRail'
import { FeatureTab, featureItems, type WindowPreset } from './FeatureTab'
import { QualityTab } from './QualityTab'
import { FramePanel } from './FramePanel'
import { MiniSelect, Segmented, miniInputClass } from './controls'
import { maxTime, maxWindowSeconds, signalPage, windowIssue } from './signalWindow'

type Component = 'HbO' | 'HbR' | 'HbT'
type EventFilter = 'all' | 'manual' | 'automatic' | 'error'
type HistoryEntry = Pick<Session, 'id' | 'collectedAt'>

const stages: Record<string, string> = {
  raw: '原始光强',
  od: '原始 ΔOD',
  corrected: 'TDDR 校正 ΔOD',
  pre: '换算后浓度',
  final: '最终浓度',
}
export const kinds: Record<string, string> = {
  REST: '静息',
  STIMULUS: '刺激',
  ANSWER: '自主作答',
  END: '结束',
  PROMPT: '提醒',
  PROXY: '代录',
  TOLD: '告知答案',
  DISTURBANCE: '干扰',
  INTERRUPT: '中断',
  ABORT: '中止',
}
const signed = (n: number | null) => (n == null ? '—' : (n > 0 ? '+' : '') + fmt(n))
const componentIndex = (component: Component) => (component === 'HbO' ? 0 : component === 'HbR' ? 1 : 2)

function Comparison({
  row,
  report,
  history,
  component,
}: {
  row: Measure
  report: Report
  history: HistoryEntry[]
  component: Component
}) {
  const bounds = row.reference
  const prev = history.find((item) => item.id === row.historyId)
  const task = row.item !== 'REST'
  return (
    <div className="space-y-2.5 text-[11px] text-ink-600">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong className="text-label text-ink-800">
          {task ? '每轮响应均值减局部基准' : '静息波动 · 总体标准差'} · Δ{component} · µmol/L
        </strong>
        <span>
          {row.count} {task ? '个有效轮次' : '个有效点'}
        </span>
      </div>
      {row.reason && (
        <div className="rounded-control bg-warning-50 px-2 py-1 font-medium text-warning-600">
          {row.reason}
        </div>
      )}
      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-control border border-line bg-line text-center">
        {(
          [
            ['本次', fmt(row.value)],
            ['距中位数', signed(row.delta)],
            ['较本人历史', signed(row.change)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="bg-white px-2 py-1.5">
            <div className="text-[10px] leading-4 text-ink-400">{label}</div>
            <strong className="tnum text-sm font-semibold leading-5 text-ink-900">{value}</strong>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-1">
        <span>合成参考 · 中位数</span>
        <strong className="tnum text-ink-800">
          {bounds ? fmt(bounds.center) + ' · ' + bounds.n + ' 人' : '暂无匹配参考'}
        </strong>
      </div>
      {bounds && (
        <>
          <div className="flex flex-wrap justify-between gap-2">
            <span>P05 – P95</span>
            <span className="tnum">
              {fmt(bounds.lower)} 至 {fmt(bounds.upper)} ·{' '}
              {row.direction === 'IN'
                ? '区间内'
                : row.direction
                  ? (row.direction === 'HIGH' ? '高于上界 ' : '低于下界 ') + fmt(row.excess)
                  : '不可比较'}
            </span>
          </div>
          {!task && row.value != null && (
            <div className="relative mx-1 h-2 rounded bg-muted">
              <div className="absolute inset-y-0 left-1/4 w-1/2 rounded bg-brand-200" />
              <span
                className="absolute -top-1 size-4 -translate-x-1/2 rounded-full bg-brand-600"
                style={{
                  left:
                    Math.max(
                      0,
                      Math.min(
                        100,
                        25 +
                          (50 * (row.value - bounds.lower)) /
                            Math.max(0.000001, bounds.upper - bounds.lower),
                      ),
                    ) + '%',
                }}
              />
            </div>
          )}
          {report.reference && <div className="text-ink-400">{report.reference}</div>}
        </>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <span>
          {prev ? date(prev.collectedAt) : '本人历史'}
        </span>
        <strong className="tnum text-ink-800">
          {row.previous == null ? '暂无同条件记录' : fmt(row.previous)}
        </strong>
      </div>
      {row.advice && (
        <div className="rounded-control bg-warning-50 px-2 py-1 font-medium text-warning-600">
          {row.advice} {row.basis && date(row.basis)}
        </div>
      )}
      {task && (
        <div className="space-y-1">
          <div className="text-ink-500">局部基准 [−5, 0) s · 响应窗 [5, 20) s</div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {row.rounds.map((round) => (
              <span key={round.round}>
                第 {round.round} 轮 · {round.reason ?? fmt(round.start, 2) + ' s'}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function ReportPanel({
  session,
  history,
  allowExport,
  refresh,
  act,
  canEdit,
}: {
  session: Session
  history: Session[]
  allowExport: boolean
  refresh: number
  act: (endpoint: string, body?: unknown) => void
  canEdit: boolean
}) {
  const base = '/sessions/' + session.id
  const [channel, select] = useState(1)
  const [component, setComponent] = useState<Component>('HbO')
  const [segment, setSegment] = useState(1)
  const [item, setItem] = useState(session.mode === 'REST' ? 'REST' : 'STAR')
  const [past, setPast] = useState<HistoryEntry>()
  const [version, setVersion] = useState(session.versions[0].version)
  const [tab, setTab] = useState('signal')
  const changeRef = useContentChange<HTMLDivElement>(tab)
  const [detailStage, setStage] = useState('final')
  const [wave, setWave] = useState('730')
  const concentrationStage = detailStage === 'pre' || detailStage === 'final'
  const initialStart =
    session.mode === 'REST' ? session.protocol.baseline : session.mode === 'TASK' ? session.protocol.baseline : 0
  const initialEnd =
    session.mode === 'REST'
      ? session.protocol.baseline + 300
      : session.mode === 'TASK'
        ? session.protocol.baseline + 20
        : 90
  const [start, setStart] = useState(initialStart)
  const [end, setEnd] = useState(initialEnd)
  const [page, setPage] = useState(0)
  const [mark, setMark] = useState<number>()
  const [windowError, setWindowError] = useState('')
  const [eventFilter, setFilter] = useState<EventFilter>('all')
  const common =
    '?channel=' + channel + '&component=' + component + '&segment=' + segment + '&version=' + version
  const query = common + '&item=' + item + (past ? '&historySessionId=' + encodeURIComponent(past.id) : '')
  const { data: currentReport, error } = useFnirs<Report>(base + '/report' + query, refresh)
  const shellKey = [segment, version].join('|')
  const [cached, setCached] = useState<{ key: string; data: Report }>()
  useEffect(() => {
    if (currentReport) setCached({ key: shellKey, data: currentReport })
  }, [currentReport, shellKey])
  const report = currentReport ?? (cached?.key === shellKey ? cached.data : undefined)
  const viewingFrames = tab === 'frames'
  const trace = useFnirs<Trace>(
    viewingFrames ? null : base + '/trace?segment=' + segment + '&channel=' + channel + '&version=' + version,
    refresh,
  )
  const detail = signalPage(start, end, page)
  const signals = useFnirs<{ points: Point[]; unit: string }>(
    viewingFrames ? null : base +
      '/series' +
      '?channel=' +
      channel +
      '&segment=' +
      segment +
      '&version=' +
      version +
      '&stage=' +
      detailStage +
      (concentrationStage ? '&component=' + component : '&wave=' + wave) +
      '&start=' +
      detail.from +
      '&end=' +
      detail.to,
  )
  const features = useFnirs<Features>(
    viewingFrames ? null : base +
      '/features' +
      '?channel=' +
      channel +
      '&component=' +
      component +
      '&segment=' +
      segment +
      '&version=' +
      version +
      '&start=' +
      start +
      '&end=' +
      end,
    refresh,
  )
  const events = useFnirs<Marker[]>(base + '/events?segment=' + segment, refresh)
  const eventList = events.data ?? []
  const timedEvents = useMemo(() =>
    events.data?.filter((event) => event.clock === 'SYNTHETIC_SYNC') ?? [], [events.data])
  const traceData = trace.data
  const signalData = signals.data
  const featuresData = features.data
  const captured = session.captures.filter((capture) => capture.phase === 'FORMAL').at(-1)?.manifest.segments
  const filteredEvents = useMemo(
    () =>
      eventList.filter((event) => {
        if (eventFilter === 'all') return true
        if (eventFilter === 'error')
          return ['ABORT', 'INTERRUPT', 'DISTURBANCE'].includes(event.kind)
        if (eventFilter === 'automatic') return event.clock === 'SYNTHETIC_SYNC'
        return event.clock !== 'SYNTHETIC_SYNC'
      }),
    [eventList, eventFilter],
  )
  const presets = useMemo<WindowPreset[]>(() => {
    if (session.mode === 'REST' && timedEvents.some((event) => event.kind === 'REST' && event.end != null)) {
      const baseline = session.protocol.baseline
      return [
        {
          label: '静息后全段 · ' + baseline + '–' + (baseline + 300) + ' s',
          start: baseline,
          end: baseline + 300,
        },
        { label: '正式基线 · 0–' + baseline + ' s', start: 0, end: baseline },
      ]
    }
    if (session.mode === 'TASK') {
      const markers = timedEvents
      const rounds = markers.flatMap((marker) => {
        if (marker.kind !== 'STIMULUS' || marker.trial !== 1) return []
        const finish = markers.find((event) =>
          event.kind === 'END' && event.task === marker.task && event.round === marker.round &&
          event.time > marker.time,
        )
        if (!finish) return []
        const task = modes[marker.task ?? ''] ?? marker.task ?? '任务'
        return [{
          label: task + ' 第' + marker.round + '轮 · ' + fmt(marker.time, 1) + '–' + fmt(finish.time, 1) + ' s',
          start: marker.time,
          end: finish.time,
        }]
      })
      if (rounds.length)
        return rounds
    }
    const elapsed = Math.min(maxTime, Math.max(1, Math.ceil(report?.segment.elapsed ?? end)))
    if (elapsed <= maxWindowSeconds) return [{ label: '全段 · 0–' + elapsed + ' s', start: 0, end: elapsed }]
    return Array.from({ length: Math.ceil(elapsed / maxWindowSeconds) }, (_, i) => {
      const from = i * maxWindowSeconds
      const to = Math.min(from + maxWindowSeconds, elapsed)
      return { label: from + '–' + to + ' s', start: from, end: to }
    })
  }, [session, timedEvents, report?.segment.elapsed, end])
  if (!report) {
    return (
      <div className="rounded-card border border-line bg-surface p-6 shadow-card">
        {error ? (
          <div className="text-label text-danger-600">{error}</div>
        ) : (
          <div className="py-6 text-center text-label text-ink-400">读取报告中…</div>
        )}
      </div>
    )
  }
  const qc = report.channels.find((row) => row.channel === channel) ?? report.channels[channel - 1]
  if (!qc)
    return (
      <div className="rounded-card border border-line bg-surface p-6 text-label text-warning-600 shadow-card">
        当前采集段缺少通道质量数据
      </div>
    )
  const row = currentReport?.items.find((entry) => entry.item === item)
  const level = qualityLevel(qc.level)
  const excluded = session.exclusions.some((entry) => entry.channel === channel)
  const statRow = featuresData?.matrix.find((entry) => entry.channel === channel)
  const historyOptions: HistoryEntry[] = history.filter(
    (entry) =>
      entry.mode === session.mode &&
      entry.collectedAt < session.collectedAt &&
      entry.state === 'COMPLETE' &&
      entry.latest?.revision === entry.revision,
  )
  // 历次测评按页加载。保留当前对比对象，避免翻页时下拉框回到原选、请求仍指向手选记录。
  if (past && !historyOptions.some((entry) => entry.id === past.id)) historyOptions.unshift(past)
  function pickWindow(a: number, b: number, marker?: number) {
    const issue = windowIssue(a, b)
    setWindowError(issue)
    if (issue) return
    setStart(a)
    setEnd(b)
    setPage(0)
    setMark(marker)
  }
  function changeSegment(number: number) {
    setSegment(number)
    setPast(undefined)
    const info = captured?.find((entry) => entry.segment === number)
    pickWindow(0, Math.min(maxWindowSeconds, Math.max(1, Math.ceil(info?.elapsed ?? initialEnd))))
  }
  function openSignal() {
    setStage('final')
    setMark(undefined)
    setTab('signal')
  }
  function changeTask(task: string) {
    setItem(task)
    const onset = timedEvents.find(
      (marker) => marker.task === task && marker.kind === 'STIMULUS',
    )?.time
    if (onset != null) pickWindow(onset, onset + 20, onset)
  }
  function submitWindow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const from = Number(form.get('from'))
    const to = Number(form.get('to'))
    pickWindow(from, to)
  }
  const eventCount = eventList.length
  const componentLabel = 'Δ' + component
  const comparisonTitle = row
    ? modes[row.item] + '对比'
    : currentReport ? '离线信号复核' : '信号对比'
  const comparisonStatus = error ? '暂无对比数据' : '读取对比中…'
  const componentControl = (
    <Segmented
      ariaLabel="血红蛋白分量"
      value={component}
      options={[
        { value: 'HbO', label: 'ΔHbO', title: '氧合血红蛋白浓度变化' },
        { value: 'HbR', label: 'ΔHbR', title: '脱氧血红蛋白浓度变化' },
        { value: 'HbT', label: 'ΔHbT', title: '总血红蛋白浓度变化' },
      ]}
      onChange={setComponent}
    />
  )
  return (
    <div className="grid items-start gap-3 xl:grid-cols-[264px_minmax(0,1fr)]">
      <div className="xl:sticky xl:top-[5rem]">
        <ChannelRail channels={report.channels} channel={channel} select={select} />
      </div>
      <div className="min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-card">
        <div className="px-3 pt-2 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <strong className="text-sm text-ink-900">CH{channel}</strong>
              <span className="text-[11px] text-ink-500">
                S{qc.source}–D{qc.detector}
              </span>
              <span
                className={cn(
                  'rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset',
                  levelBadge[level],
                )}
              >
                {levelText[level]}
              </span>
              <span className="text-[11px] text-ink-400">{qc.included ? '纳入' : '排除'}</span>
              {report.stale && (
                <span className="rounded-full bg-warning-50 px-1.5 py-px text-[10px] font-medium text-warning-600">
                  报告有后补变更
                </span>
              )}
              <span
                className={cn(
                  'max-w-[240px] truncate text-[11px]',
                  qc.reasons.length ? 'text-warning-600' : 'text-ink-400',
                )}
                title={qc.reasons.join('、')}
              >
                {qc.reasons.length ? qc.reasons.join('、') : '主波长正常'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {session.versions.length > 1 && (
                <MiniSelect label="版本" value={version} onChange={(value) => setVersion(Number(value))}>
                  {session.versions.map((entry) => (
                    <option key={entry.version} value={entry.version}>
                      版本 {entry.version}
                      {entry.revision !== session.revision ? ' · 有后补变更' : ''}
                    </option>
                  ))}
                </MiniSelect>
              )}
              {(report.segments?.length ?? 1) > 1 && (
                <MiniSelect
                  label="采集段"
                  value={segment}
                  onChange={(value) => changeSegment(Number(value))}
                >
                  {(report.segments ?? [segment]).map((entry) => (
                    <option key={entry} value={entry}>
                      第 {entry} 段
                    </option>
                  ))}
                </MiniSelect>
              )}
              {session.mode === 'TASK' && (
                <MiniSelect label="任务" value={item} onChange={changeTask}>
                  {['STAR', 'MEMORY'].map((task) => (
                    <option key={task} value={task}>
                      {modes[task]}
                    </option>
                  ))}
                </MiniSelect>
              )}
              {segment === 1 && session.mode !== 'UNKNOWN' && historyOptions.length > 0 && (
                <MiniSelect
                  label="本人历史"
                  value={past?.id ?? ''}
                  onChange={(id) => {
                    const selected = historyOptions.find((entry) => entry.id === id)
                    setPast(selected && { id: selected.id, collectedAt: selected.collectedAt })
                  }}
                >
                  <option value="">报告原选记录</option>
                  {historyOptions.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {date(entry.collectedAt)}
                    </option>
                  ))}
                </MiniSelect>
              )}
            </div>
          </div>
          <Tabs
            items={[
              { key: 'signal', label: '信号与预处理' },
              { key: 'frames', label: '设备采集帧' },
              { key: 'features', label: '脑血氧特征' },
              { key: 'quality', label: '通道质检' },
              { key: 'events', label: '时间窗与事件', count: eventCount || undefined },
              { key: 'overview', label: '实验概览' },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        <div ref={changeRef} className="space-y-3 p-3">
          {error && (
            <div className="rounded-control bg-danger-50 px-3 py-2 text-label text-danger-600">{error}</div>
          )}
          {tab === 'signal' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-warm/70 px-2.5 py-1.5">
                <div className="flex flex-wrap items-center gap-1 text-[11px] text-ink-600">
                  {['原始光强', 'ΔOD', 'TDDR 校正', 'MBLL', '0.2 Hz 低通', '11 Hz 输出'].map(
                    (step, index, list) => (
                      <span key={step} className="inline-flex items-center gap-1">
                        {index > 0 && <span className="text-ink-300">→</span>}
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5',
                            index === list.length - 1
                              ? 'bg-brand-600 font-medium text-white'
                              : 'bg-white text-ink-600 ring-1 ring-line',
                          )}
                        >
                          {step}
                        </span>
                      </span>
                    ),
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
                  <span>
                    全段{' '}
                    <strong className="tnum text-ink-800">
                      {fmt(traceData?.elapsed ?? report.segment.elapsed, 1)} s
                    </strong>
                  </span>
                  <span className="text-ink-300">·</span>
                  <span>
                    <strong className="tnum text-ink-800">
                      {(traceData?.frames ?? report.segment.frames).toLocaleString()}
                    </strong>{' '}
                    帧
                  </span>
                  <span className="text-ink-300">·</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-brand-500" />
                    分析窗{' '}
                    <strong className="tnum text-ink-800">
                      {start}–{end} s
                    </strong>
                  </span>
                </div>
              </div>
              {trace.error ? (
                <div className="rounded-control bg-danger-50 px-3 py-2 text-label text-danger-600">
                  {trace.error}
                </div>
              ) : traceData ? (
                <TraceStack
                  key={segment + '-' + channel + '-' + version}
                  trace={traceData}
                  component={componentIndex(component)}
                  componentControl={componentControl}
                  events={timedEvents}
                  windowRange={[start, end]}
                />
              ) : (
                <div className="rounded-control border border-line bg-warm p-10 text-center text-label text-ink-400">
                  读取全段轨迹…
                </div>
              )}
              <div className="grid gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(250px,0.55fr)]">
                <div className="min-w-0 rounded-control border border-line bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-2.5 py-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-label font-semibold text-ink-800">窗口波形细查</h4>
                      <MiniSelect label="阶段" value={detailStage} onChange={setStage}>
                        {Object.entries(stages).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </MiniSelect>
                      {!concentrationStage && (
                        <MiniSelect label="波长" value={wave} onChange={setWave}>
                          {['730', '808', '850'].map((value) => (
                            <option key={value} value={value}>
                              {value} nm
                            </option>
                          ))}
                        </MiniSelect>
                      )}
                    </div>
                    <form
                      key={start + '-' + end}
                      className="flex flex-wrap items-center gap-1.5"
                      onSubmit={submitWindow}
                    >
                      <label className="inline-flex items-center gap-1 text-[11px] text-ink-500">
                        起点
                        <input
                          name="from"
                          type="number"
                          step="any"
                          min="0"
                          max={maxTime}
                          required
                          defaultValue={start}
                          className={cn(miniInputClass, 'w-16')}
                        />
                      </label>
                      <label className="inline-flex items-center gap-1 text-[11px] text-ink-500">
                        终点
                        <input
                          name="to"
                          type="number"
                          step="any"
                          min="0"
                          max={maxTime}
                          required
                          defaultValue={end}
                          className={cn(miniInputClass, 'w-16')}
                        />
                      </label>
                      <button
                        type="submit"
                        className="h-7 rounded-md border border-line-strong bg-white px-2 text-[11px] font-medium text-ink-700 hover:bg-ink-50"
                      >
                        取窗
                      </button>
                    </form>
                  </div>
                  <div className="space-y-1 p-2.5">
                    {windowError && <div role="alert" className="text-[11px] text-danger-600">{windowError}</div>}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-500">
                      <span aria-live="polite" className="tnum">
                        显示 {detail.from}–{detail.to} s · CH{channel} ·{' '}
                        {stages[detailStage] ?? detailStage}
                        {' · ' + (concentrationStage ? componentLabel : wave + ' nm')}
                      </span>
                      {detail.count > 1 ? (
                        <div role="group" aria-label="波形翻页" className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            className={cn(miniInputClass, 'enabled:hover:bg-ink-50')}
                            disabled={page === 0}
                            onClick={() => setPage(page - 1)}
                          >
                            上一页
                          </button>
                          <span className="tnum">{page + 1} / {detail.count}</span>
                          <button
                            type="button"
                            className={cn(miniInputClass, 'enabled:hover:bg-ink-50')}
                            disabled={page + 1 === detail.count}
                            onClick={() => setPage(page + 1)}
                          >
                            下一页
                          </button>
                        </div>
                      ) : (
                        <span>
                          {modes[session.mode]}
                          {session.mode === 'TASK' ? ' · ' + modes[item] : ''}
                        </span>
                      )}
                    </div>
                    {signals.error ? (
                      <div className="rounded-control bg-danger-50 px-3 py-2 text-label text-danger-600">
                        {signals.error}
                      </div>
                    ) : signalData ? (
                      <SignalChart points={signalData.points} unit={signalData.unit} mark={mark} range={[detail.from, detail.to]} />
                    ) : (
                      <div className="grid h-44 place-items-center text-label text-ink-400">读取窗口中…</div>
                    )}
                  </div>
                </div>
                <div className="min-w-0 space-y-3">
                  <div className="rounded-control border border-line bg-white p-2.5">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <h4 className="text-label font-semibold text-ink-800">
                        {comparisonTitle} · {componentLabel}
                      </h4>
                      <button
                        type="button"
                        onClick={() => setTab('overview')}
                        className="text-[11px] font-medium text-brand-600 hover:text-brand-700"
                      >
                        实验概览 →
                      </button>
                    </div>
                    {!currentReport ? (
                      <div className="text-[11px] text-ink-500">{comparisonStatus}</div>
                    ) : row ? (
                      <div className="space-y-2 text-[11px] text-ink-600">
                        {row.reason && (
                          <div className="font-medium text-warning-600">{row.reason}</div>
                        )}
                        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-control border border-line bg-line text-center">
                          {(
                            [
                              ['本次', fmt(row.value)],
                              ['距中位数', signed(row.delta)],
                              [past ? '较所选历史' : '较前次', signed(row.change)],
                            ] as const
                          ).map(([label, value]) => (
                            <div key={label} className="bg-white px-1.5 py-1">
                              <div className="text-[10px] leading-4 text-ink-400">{label}</div>
                              <strong className="tnum text-label font-semibold text-ink-900">
                                {value}
                              </strong>
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>
                            {row.item === 'REST' ? '有效点' : '有效轮次'} {row.count}
                          </span>
                          <span>
                            参考{' '}
                            {row.reference
                              ? fmt(row.reference.lower) + ' – ' + fmt(row.reference.upper)
                              : '暂无'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5 text-[11px] text-ink-600">
                        <div>采集条件未核验 · 不生成静息或任务结论</div>
                        <div>
                          基线 {report.segment.baselineCount} 点 ·{' '}
                          {report.segment.baselineComplete ? '已建立' : '不足'} ·{' '}
                          {report.segment.baselineSeconds} s
                        </div>
                        <div>
                          {start}–{end} s · {report.segment.gaps} 个缺口
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="rounded-control border border-line bg-white p-2.5">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <h4 className="text-label font-semibold text-ink-800">
                        窗口统计 · {componentLabel} · {start}–{end} s
                      </h4>
                      <button
                        type="button"
                        onClick={() => setTab('features')}
                        className="text-[11px] font-medium text-brand-600 hover:text-brand-700"
                      >
                        全部特征 →
                      </button>
                    </div>
                    {features.error ? (
                      <div className="text-[11px] text-danger-600">{features.error}</div>
                    ) : statRow?.stats ? (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                        {featureItems
                          .filter((entry) =>
                            ['mean', 'relative', 'sd', 'slope', 'range', 'peakAt'].includes(
                              entry.key,
                            ),
                          )
                          .map((entry) => (
                            <div key={entry.key} className="flex items-baseline justify-between gap-1">
                              <span className="text-[10px] text-ink-400">{entry.label}</span>
                              <strong className="tnum text-[11px] font-semibold text-ink-800">
                                {formatFeature(entry.key, statRow.stats?.[entry.key])}
                              </strong>
                            </div>
                          ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-warning-600">
                        {statRow?.reason || (featuresData ? '当前窗口无完整有效数据' : '读取特征中…')}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
          {tab === 'features' && (
            <FeatureTab
              features={featuresData}
              error={features.error}
              channel={channel}
              component={component}
              componentControl={componentControl}
              start={start}
              end={end}
              presets={presets}
              setWindow={pickWindow}
              select={select}
              goSignal={openSignal}
            />
          )}
          {viewingFrames && <FramePanel key={session.id + '-' + segment} sessionId={session.id}
            segment={segment} channel={channel} allowExport={allowExport} />}
          {tab === 'quality' && (
            <QualityTab
              session={session}
              r={report}
              qc={qc}
              channel={channel}
              select={select}
              canEdit={canEdit}
              excluded={excluded}
              act={act}
              goSignal={openSignal}
              exportHref={allowExport ? apiResourceUrl('/fnirs' + base + '/quality.csv?segment=' + segment + '&version=' + version) : undefined}
            />
          )}
          {tab === 'events' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <MiniSelect label="筛选" value={eventFilter} onChange={(value) => setFilter(value as EventFilter)}>
                  <option value="all">全部事件</option>
                  <option value="manual">手动</option>
                  <option value="automatic">自动</option>
                  <option value="error">异常</option>
                </MiniSelect>
                {allowExport && (
                  <a
                    className="inline-flex h-7 items-center rounded-md border border-line-strong bg-white px-2 text-[11px] font-medium text-ink-700 hover:bg-ink-50"
                    href={apiResourceUrl('/fnirs' + base + '/events.csv?segment=' + segment + '&filter=' + eventFilter)}
                  >
                    导出本段事件 CSV
                  </a>
                )}
                {canEdit && version === session.versions[0].version && (
                  <form
                    className="flex flex-wrap items-center gap-1.5"
                    onSubmit={(event) => {
                      event.preventDefault()
                      const fields = new FormData(event.currentTarget)
                      act('/events', {
                        sequence: session.sequence + 1,
                        event: {
                          segment,
                          kind: fields.get('kind'),
                          time: Number(fields.get('time')),
                          end: fields.get('end') ? Number(fields.get('end')) : undefined,
                        },
                      })
                      event.currentTarget.reset()
                    }}
                  >
                    <MiniSelect
                      label="补记事件"
                      name="kind"
                      defaultValue={session.mode === 'TASK' ? 'INTERRUPT' : 'DISTURBANCE'}
                    >
                      {(session.mode === 'TASK'
                        ? ['INTERRUPT', 'PROMPT', 'PROXY', 'TOLD']
                        : ['DISTURBANCE', 'INTERRUPT']
                      ).map((kind) => (
                        <option key={kind} value={kind}>
                          {kinds[kind]}
                        </option>
                      ))}
                    </MiniSelect>
                    <label className="inline-flex items-center gap-1 text-[11px] text-ink-500">
                      发生 (s)
                      <input
                        type="number"
                        name="time"
                        min="0"
                        step="any"
                        max={report.segment.elapsed}
                        required
                        className={cn(miniInputClass, 'w-16')}
                      />
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-ink-500">
                      结束 (s)
                      <input
                        type="number"
                        name="end"
                        min="0"
                        step="any"
                        max={report.segment.elapsed}
                        className={cn(miniInputClass, 'w-16')}
                      />
                    </label>
                    <Button type="submit" size="sm" variant="outline">
                      保存补记
                    </Button>
                  </form>
                )}
              </div>
              {session.protocol.realtime && !!report.behavior?.length && (
                <details className="rounded-control border border-line bg-white px-2.5 py-2 open:pb-2">
                  <summary className="cursor-pointer text-label font-semibold text-ink-800">
                    作答明细 · 报告版本 {report.version} · {report.behavior.length} 题
                  </summary>
                  <div className="mt-2 max-h-56 overflow-auto rounded-control border border-line">
                    <table className="w-full min-w-[520px] text-left text-[11px] tabular-nums">
                      <thead className="sticky top-0 bg-warm text-ink-500">
                        <tr className="border-b border-line">
                          {['任务', '轮次', '题目', '结果', '反应时'].map((head) => (
                            <th key={head} className="px-2 py-1.5 font-medium">
                              {head}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {report.behavior.map((entry, index) => (
                          <tr key={index} className="border-b border-line/60 last:border-0">
                            <td className="px-2 py-1.5">{modes[entry.task]}</td>
                            <td className="px-2 py-1.5">第 {entry.round} 轮</td>
                            <td className="px-2 py-1.5">第 {entry.trial} 题</td>
                            <td className="px-2 py-1.5">
                              {entry.assistance ? kinds[entry.assistance] : entry.outcome || '不计分'}
                            </td>
                            <td className="px-2 py-1.5">
                              {entry.reactionMs == null ? '—' : fmt(entry.reactionMs, 0) + ' ms'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
              <div className="overflow-hidden rounded-control border border-line bg-white">
                <div className="flex items-center justify-between gap-2 border-b border-line px-2.5 py-1.5">
                  <h4 className="text-label font-semibold text-ink-800">
                    事件列表 · {filteredEvents.length} 条
                  </h4>
                </div>
                {events.error ? (
                  <div className="px-3 py-3 text-label text-danger-600">{events.error}</div>
                ) : !filteredEvents.length ? (
                  <div className="px-3 py-6 text-center text-label text-ink-400">
                    {events.data ? '无事件标记' : '读取事件中…'}
                  </div>
                ) : (
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full min-w-[680px] text-left text-[11px] tabular-nums">
                      <thead className="sticky top-0 z-10 bg-warm text-ink-500">
                        <tr className="border-b border-line">
                          {['#', '类型', '任务 / 轮次 / 题', '时间 (s)', '结束 (s)', '对时 / 帧', '来源'].map(
                            (head) => (
                              <th key={head} className="px-2 py-1.5 font-medium">
                                {head}
                              </th>
                            ),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredEvents.map((event) => (
                          <tr
                            key={event.sequence ?? event.time + '-' + event.kind}
                            className="border-b border-line/60 last:border-0"
                          >
                            <td className="px-2 py-1.5 text-ink-500">#{event.sequence ?? '—'}</td>
                            <td className="px-2 py-1.5 font-medium text-ink-800">
                              {kinds[event.kind] ?? event.kind}
                            </td>
                            <td className="px-2 py-1.5 text-ink-600">
                              {event.task ? modes[event.task] : ''}
                              {event.round ? ' · 第 ' + event.round + ' 轮' : ''}
                              {event.trial ? ' · 第 ' + event.trial + ' 题' : ''}
                              {event.shape ? ' · ' + event.shape : ''}
                            </td>
                            <td className="px-2 py-1.5 text-ink-700">
                              {event.clock === 'SYNTHETIC_SYNC' ? (
                                <button type="button" className="text-brand-700" onClick={() => {
                                  if (event.task) setItem(event.task)
                                  pickWindow(Math.max(0, event.time - 5), Math.min(maxTime, event.time + 25), event.time)
                                  setTab('signal')
                                }}>{fmt(event.time, 3)}</button>
                              ) : fmt(event.time, 3)}
                            </td>
                            <td className="px-2 py-1.5 text-ink-500">
                              {event.end == null ? '—' : fmt(event.end, 3)}
                            </td>
                            <td className="px-2 py-1.5 text-ink-500">
                              {event.frame != null
                                ? '帧 ' + event.frame + ' · ' + fmt(event.offsetMs, 2) + ' ms'
                                : ''}
                            </td>
                            <td className="px-2 py-1.5 text-ink-500">
                              {event.clock === 'SYNTHETIC_SYNC' ? '自动' : '手动'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
          {tab === 'overview' && (
            <div className="space-y-3">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
                <div className="min-w-0 overflow-hidden rounded-control border border-line bg-white">
                  <div className="border-b border-line px-2.5 py-1.5">
                    <h4 className="text-label font-semibold text-ink-800">采集与协议</h4>
                  </div>
                  <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3">
                    {(
                      [
                        ['模式', modes[session.mode]],
                        [session.source === memberSimulation ? '生成时间' : '采集时间', date(session.collectedAt)],
                        [session.source === memberSimulation ? '模拟协议年龄' : '年龄', session.age + ' 岁'],
                        ['来源', session.source === memberSimulation ? '模拟数据' : session.source],
                        ['协议', session.protocol.id],
                        ['分析版本', 'v' + report.version],
                        ['眼状态', session.protocol.eyes === 'CLOSED' ? '闭眼' : '睁眼注视'],
                        ['体位', session.protocol.posture === 'SUPINE' ? '仰卧' : '坐姿'],
                        ['正式基线', session.protocol.baseline + ' s'],
                        ['采集时长', fmt(report.segment.elapsed, 2) + ' s'],
                        ['总帧数', report.segment.frames.toLocaleString()],
                        ['缺口', report.segment.gaps + ' 帧'],
                        [
                          '基线点数',
                          report.segment.baselineCount +
                            ' 点 · ' +
                            (report.segment.baselineComplete ? '已建立' : '不足'),
                        ],
                        [
                          '执行项目',
                          session.protocol.executed.map((entry) => modes[entry] ?? entry).join(' / ') || '—',
                        ],
                        ['通道状态', report.channels.filter((entry) => entry.included).length + ' / ' + report.channels.length + ' 纳入'],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="min-w-0 bg-white px-2.5 py-1.5">
                        <div className="text-[10px] leading-4 text-ink-400">{label}</div>
                        <div className="truncate text-[11px] font-medium text-ink-800" title={String(value)}>
                          {value}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1 border-t border-line px-2.5 py-2 text-[11px]">
                    <div className="flex gap-3">
                      <span className="w-10 shrink-0 text-ink-400">处理</span>
                      <span className="min-w-0 flex-1 break-all text-right text-ink-600">
                        {report.processing}
                      </span>
                    </div>
                    <div className="flex gap-3">
                      <span className="w-10 shrink-0 text-ink-400">参考</span>
                      <span className="min-w-0 flex-1 break-all text-right text-ink-600">
                        {report.reference ?? '暂无匹配参考'}
                      </span>
                    </div>
                    <div className="flex gap-3">
                      <span className="w-10 shrink-0 text-ink-400">规则</span>
                      <span className="min-w-0 flex-1 break-all text-right text-ink-600">
                        {report.rule}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="min-w-0 overflow-hidden rounded-control border border-line bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-2.5 py-1.5">
                    <h4 className="text-label font-semibold text-ink-800">
                      {comparisonTitle} · {componentLabel}
                    </h4>
                    {componentControl}
                    {row && (
                      <span className="text-[10px] text-ink-400">
                        通道 CH{channel} · {row.item === 'REST' ? '静息全窗' : '任务轮次汇总'}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5">
                    {!currentReport ? (
                      <div className="text-[11px] text-ink-500">{comparisonStatus}</div>
                    ) : row ? (
                      <Comparison
                        row={row}
                        report={report}
                        history={historyOptions}
                        component={component}
                      />
                    ) : (
                      <div className="space-y-2 text-[11px] text-ink-600">
                        <div className="font-medium text-ink-700">
                          采集条件未核验 · 不生成静息或任务结论
                        </div>
                        <div>
                          基线 {report.segment.baselineCount} 点 ·{' '}
                          {report.segment.baselineComplete ? '已建立' : '不足'} ·{' '}
                          {report.segment.baselineSeconds} s
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                          {featureItems.map((entry) => (
                            <div key={entry.key} className="flex justify-between gap-2">
                              <span className="text-ink-400">{entry.label}</span>
                              <strong className="tnum text-ink-800">
                                {formatFeature(entry.key, statRow?.stats?.[entry.key])}
                              </strong>
                            </div>
                          ))}
                        </div>
                        <div>
                          {start}–{end} s · {statRow?.reason ?? (statRow?.n ?? '—') + ' 点'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              {currentReport?.current && (
                <div className="rounded-control border border-line bg-white p-2.5">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-label font-semibold text-ink-800">
                      刺激对齐 · Δ{component} 浓度
                    </h4>
                    <span className="text-[10px] text-ink-400">
                      本次实线 {currentReport.previous && '· 历史虚线'} {row?.reference?.band && '· 参考带'}
                    </span>
                  </div>
                  <SignalChart
                    points={currentReport.current}
                    previous={currentReport.previous}
                    band={row?.reference?.band}
                    unit="µmol/L"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
