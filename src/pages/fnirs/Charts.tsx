import { useMemo, useState, type PointerEvent, type ReactNode } from 'react'
import type { Marker, Point, Quality, Trace, TraceRow } from '@/services/fnirs'
import { fmt } from '@/services/fnirs'

export function SignalChart({
  points,
  previous,
  band,
  unit,
  mark,
  range,
  compact = false,
}: {
  points: Point[]
  previous?: Point[] | null
  band?: [number, number, number][]
  unit?: string
  mark?: number
  range?: [number, number]
  compact?: boolean
}) {
  const [cursor, set] = useState<number>()
  const yValues = [...points, ...(previous ?? [])]
    .flatMap((p) => (p[1] == null ? [] : [p[1]]))
    .concat(band?.flatMap((p) => [p[1], p[2]]) ?? [])
  if (!yValues.length)
    return (
      <div className={compact ? '' : 'py-8 text-center text-ink-500'}>{compact ? '—' : '此窗暂无有效点'}</div>
    )
  const start = range?.[0] ?? points[0]?.[0] ?? 0,
    end = range?.[1] ?? points.at(-1)?.[0] ?? 1
  const tickDigits = end - start < 1 ? 3 : end - start < 10 ? 2 : 1
  const lo = Math.min(...yValues),
    hi = Math.max(...yValues)
  const x = (v: number) => ((v - start) / Math.max(end - start, 1e-7)) * 720
  const y = (v: number) => (hi === lo ? 72 : 135 - ((v - lo) / (hi - lo)) * 126)
  function path(rows: Point[]) {
    return rows
      .map(([t, v, g], i) => {
        if (v == null) return ''
        const move = !i || g || rows[i - 1][1] == null
        // 孤立采样点用圆头零长度线段显示，不能跨缺口补线。
        const single = move && (rows[i + 1]?.[1] == null || rows[i + 1][2])
        return (move ? 'M' : 'L') + x(t).toFixed(2) + ' ' + y(v).toFixed(2) + (single ? 'h0' : '')
      })
      .join('')
  }
  const target = cursor == null ? undefined : start + cursor * (end - start)
  const nearest = target == null ? undefined : nearestRow(points, target)
  const inGap = range && target != null && nearest && Math.abs(nearest[0] - target) > 1 / 11
  return (
    <div className={compact ? '' : 'space-y-1 text-label tabular-nums text-ink-500'}>
      {!compact && (
        <div className="flex flex-wrap justify-between gap-2">
          <span>
            {fmt(lo)} 至 {fmt(hi)} {unit}
          </span>
          {nearest && (
            <span>
              {inGap ? '此处无采样' : fmt(nearest[0], 3) + ' s · ' + fmt(nearest[1], 7)}
            </span>
          )}
        </div>
      )}
      <svg
        viewBox="0 0 720 144"
        preserveAspectRatio="none"
        className={compact ? 'h-7 w-full' : 'h-44 w-full'}
        onPointerMove={
          compact
            ? undefined
            : (e) => {
                const r = e.currentTarget.getBoundingClientRect()
                set(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
              }
        }
        onPointerLeave={() => set(undefined)}
      >
        {!compact &&
          [9, 40, 72, 104, 135].map((t) => (
            <path key={t} d={'M0 ' + t + ' H720'} stroke="var(--color-line)" />
          ))}
        {band && (
          <polygon
            fill="var(--color-brand-100)"
            points={[
              ...band.map(([t, l]) => x(t) + ',' + y(l)),
              ...[...band].reverse().map(([t, , h]) => x(t) + ',' + y(h)),
            ].join(' ')}
          />
        )}
        {previous && (
          <path
            d={path(previous)}
            stroke="var(--color-warning-500)"
            strokeWidth="2"
            fill="none"
            strokeDasharray="6 4"
          />
        )}
        <path
          d={path(points)}
          stroke="var(--color-brand-500)"
          strokeWidth={compact ? 1.25 : 2}
          strokeLinecap="round"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        {[mark, inGap ? target : nearest?.[0]].map((t, i) =>
          t != null && t >= start && t <= end ? (
            <path key={i} d={'M' + x(t) + ' 0 V144'} stroke="var(--color-ink-400)" strokeDasharray="3 3" />
          ) : null,
        )}
      </svg>
      {!compact && (
        <div className="flex justify-between">
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <span key={f}>{fmt(start + (end - start) * f, tickDigits)} s</span>
          ))}
        </div>
      )}
    </div>
  )
}

export function Cap({
  channels,
  channel,
  select,
}: {
  channels: Quality[]
  channel: number
  select: (n: number) => void
}) {
  const xs = channels.flatMap((q) => [q.sx, q.dx]),
    ys = channels.flatMap((q) => [q.sy, q.dy])
  const minX = Math.min(...xs),
    minY = Math.min(...ys),
    w = Math.max(...xs) - minX,
    h = Math.max(...ys) - minY
  return (
    <svg
      className="mx-auto h-56 w-full"
      aria-label="头帽平面光路图"
      viewBox={[minX - 16, minY - 16, w + 32, h + 32].join(' ')}
    >
      {channels.map((q) => (
        <line
          key={q.channel}
          x1={q.sx}
          y1={q.sy}
          x2={q.dx}
          y2={q.dy}
          stroke={q.channel === channel ? 'var(--color-brand-500)' : 'var(--color-line-strong)'}
          strokeWidth={q.channel === channel ? 2.4 : 1.4}
        />
      ))}
      {channels.map((q) => (
        <g
          key={q.channel}
          role="button"
          tabIndex={0}
          aria-label={'通道 ' + q.channel}
          onClick={() => select(q.channel)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') select(q.channel)
          }}
          className="cursor-pointer"
          transform={'translate(' + (q.sx + q.dx) / 2 + ' ' + (q.sy + q.dy) / 2 + ')'}
        >
          <title>{'CH' + q.channel + ' · S' + q.source + '–D' + q.detector + ' · ' + q.level}</title>
          <circle
            r="8"
            fill={
              q.channel === channel
                ? 'var(--color-brand-600)'
                : q.level === 'GOOD' && q.included
                  ? 'var(--color-brand-100)'
                  : q.level === 'REVIEW' && q.included
                    ? 'var(--color-warning-100)'
                    : 'var(--color-danger-100)'
            }
          />
          <text
            fontSize="7.5"
            textAnchor="middle"
            y="2.6"
            fontWeight="600"
            fill={q.channel === channel ? 'white' : 'var(--color-ink-800)'}
          >
            {q.channel}
          </text>
        </g>
      ))}
    </svg>
  )
}

export const WAVE_SERIES = [
  { col: 1 as const, label: '730 nm', color: 'var(--color-chart-brand)' },
  { col: 2 as const, label: '808 nm', color: 'var(--color-chart-accent)' },
  { col: 3 as const, label: '850 nm', color: 'var(--color-chart-warning)' },
]
export const COMPONENT_SERIES = [
  { col: 1 as const, label: 'ΔHbO', color: 'var(--color-chart-brand)' },
  { col: 2 as const, label: 'ΔHbR', color: 'var(--color-danger-500)' },
  { col: 3 as const, label: 'ΔHbT', color: 'var(--color-chart-accent)' },
]

const PLOT_WIDTH = 1000
const PLOT_HEIGHT = 150

function niceStep(span: number, count: number) {
  const raw = Math.max(span, 1e-12) / Math.max(count, 1)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / mag
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10
  return step * mag
}

function scaleFor(values: number[], count = 4) {
  const finite = values.filter((v) => Number.isFinite(v))
  if (!finite.length) return { lo: -1, hi: 1, step: 1, ticks: [-1, 0, 1] }
  let lo = Math.min(...finite),
    hi = Math.max(...finite)
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.1 || 1
    lo -= pad
    hi += pad
  }
  const pad = (hi - lo) * 0.07
  lo -= pad
  hi += pad
  const step = niceStep(hi - lo, count)
  const nlo = Math.floor(lo / step) * step
  const nhi = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let value = nlo; value <= nhi + step * 0.001; value += step)
    ticks.push(Number(value.toPrecision(12)))
  return { lo: nlo, hi: nhi, step, ticks }
}

function tickText(value: number, step: number) {
  if (value === 0) return '0'
  if (step >= 1) return value.toFixed(0)
  const digits = Math.min(5, Math.max(1, Math.ceil(-Math.log10(step))))
  return value.toFixed(digits)
}

function nearestRow<T extends { 0: number }>(rows: T[], t: number) {
  if (!rows.length) return undefined
  let lo = 0,
    hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid][0] < t) lo = mid + 1
    else hi = mid
  }
  const a = rows[Math.max(0, lo - 1)],
    b = rows[lo]
  return Math.abs((a?.[0] ?? 0) - t) <= Math.abs((b?.[0] ?? 0) - t) ? a : b
}

type ChartSeries = { col: 1 | 2 | 3; label: string; color: string }

function TraceLineChart({
  title,
  note,
  rows,
  series,
  cursorT,
  onCursor,
  markers,
  highlight,
  digits = 3,
  emphasis,
  controls,
  height = 142,
}: {
  title: string
  note: string
  rows: TraceRow[]
  series: ChartSeries[]
  cursorT?: number
  onCursor: (t: number | undefined) => void
  markers: { t: number; kind: string }[]
  highlight?: [number, number]
  digits?: number
  emphasis?: 1 | 2 | 3
  controls?: ReactNode
  height?: number
}) {
  const prepared = useMemo(() => {
    const t0 = rows[0]?.[0] ?? 0
    const t1 = rows.at(-1)?.[0] ?? 1
    const values = rows.flatMap((row) => series.map((s) => row[s.col])).filter((v): v is number => v != null)
    const scale = scaleFor(values)
    const x = (t: number) => ((t - t0) / Math.max(t1 - t0, 0.000001)) * PLOT_WIDTH
    const y = (v: number) => PLOT_HEIGHT - ((v - scale.lo) / Math.max(scale.hi - scale.lo, 1e-12)) * PLOT_HEIGHT
    const paths = series.map((s) => {
      let d = ''
      let open = false
      const bit = 1 << (s.col - 1)
      for (const row of rows) {
        if (row[4] || ((row[5] ?? 0) & bit)) open = false
        const v = row[s.col]
        if (v == null || !Number.isFinite(v)) {
          open = false
          continue
        }
        // 两处缺口之间可能只有一个有效顶点，圆头线段使其仍可见。
        d += (open ? 'L' : 'M') + x(row[0]).toFixed(2) + ' ' + y(v).toFixed(2) + (open ? '' : 'h0')
        open = true
      }
      return d
    })
    return { t0, t1, scale, x, y, paths }
  }, [rows, series])
  const { t0, t1, scale, x, y, paths } = prepared
  const active = cursorT != null ? nearestRow(rows, cursorT) : undefined
  const readout = active ?? nearestRow(rows, t1) ?? rows.at(-1)
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => t0 + (t1 - t0) * f)
  const hl = highlight && highlight[1] > highlight[0] ? highlight : undefined
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(r.width, 1)))
    const target = t0 + frac * (t1 - t0)
    const row = nearestRow(rows, target)
    if (row) onCursor(row[0])
  }
  return (
    <div className="rounded-control border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-2.5 pt-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <h3 className="shrink-0 text-label font-semibold text-ink-800">{title}</h3>
            <span className="truncate text-[10px] text-ink-400">{note}</span>
          </div>
          {controls}
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-ink-500">
          {cursorT != null && (
            <span className="tnum rounded bg-brand-50 px-1.5 py-px font-medium text-brand-700">
              {cursorT.toFixed(2)} s
            </span>
          )}
          {series.map((s) => (
            <span key={s.col} className={'inline-flex items-center gap-1' + (emphasis === s.col ? ' font-semibold text-ink-900' : '')}>
              <span className="h-[2px] w-3 rounded-full" style={{ background: s.color }} />
              {s.label}
              <strong className="tnum font-semibold text-ink-700">
                {readout && readout[s.col] != null ? Number(readout[s.col]).toFixed(digits) : '—'}
              </strong>
            </span>
          ))}
        </div>
      </div>
      <div className="flex px-1.5 pb-1 pt-1">
        <div className="relative w-10 shrink-0" style={{ height }}>
          {scale.ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-1.5 -translate-y-1/2 text-[9px] tabular-nums leading-none text-ink-400"
              style={{ top: ((scale.hi - tick) / (scale.hi - scale.lo)) * 100 + '%' }}
            >
              {tickText(tick, scale.step)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <svg
            viewBox={'0 0 ' + PLOT_WIDTH + ' ' + PLOT_HEIGHT}
            preserveAspectRatio="none"
            className="block w-full cursor-crosshair touch-none"
            style={{ height }}
            role="img"
            aria-label={title + ' ' + note}
            onPointerMove={onMove}
            onPointerLeave={() => onCursor(undefined)}
          >
            {hl && (
              <rect
                x={x(Math.max(hl[0], t0))}
                y="0"
                width={Math.max(0, x(Math.min(hl[1], t1)) - x(Math.max(hl[0], t0)))}
                height={PLOT_HEIGHT}
                fill="var(--color-brand-100)"
                opacity="0.55"
              />
            )}
            {scale.ticks.map((tick) => (
              <line
                key={tick}
                x1="0"
                x2={PLOT_WIDTH}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--color-line)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {markers.map((marker, index) =>
              marker.t >= t0 && marker.t <= t1 ? (
                <line
                  key={index}
                  x1={x(marker.t)}
                  x2={x(marker.t)}
                  y1="0"
                  y2={PLOT_HEIGHT}
                  stroke={
                    ['INTERRUPT', 'DISTURBANCE', 'ABORT'].includes(marker.kind)
                      ? 'var(--color-danger-500)'
                      : 'var(--color-ink-400)'
                  }
                  strokeWidth="1"
                  strokeDasharray={marker.kind === 'STIMULUS' ? '2 3' : '4 3'}
                  opacity={['INTERRUPT', 'DISTURBANCE', 'ABORT'].includes(marker.kind) ? 0.5 : 0.3}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null,
            )}
            {series.map((s, index) => (
              <path
                key={s.col}
                d={paths[index]}
                fill="none"
                stroke={s.color}
                strokeLinecap="round"
                strokeWidth={emphasis === s.col ? 2.5 : emphasis ? 1.1 : 1.8}
                strokeOpacity={emphasis && emphasis !== s.col ? 0.4 : 1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {active && (
              <>
                <line
                  x1={x(active[0])}
                  x2={x(active[0])}
                  y1="0"
                  y2={PLOT_HEIGHT}
                  stroke="var(--color-ink-500)"
                  strokeWidth="1"
                  strokeDasharray="3 2"
                  vectorEffect="non-scaling-stroke"
                />
                {series.map((s) => {
                  const v = active[s.col]
                  return v == null ? null : (
                    <circle
                      key={s.col}
                      cx={x(active[0])}
                      cy={y(v)}
                      r="3"
                      fill={s.color}
                      stroke="white"
                      strokeWidth="1"
                    />
                  )
                })}
              </>
            )}
          </svg>
          <div className="mt-0.5 flex justify-between text-[9px] tabular-nums leading-none text-ink-400">
            {xTicks.map((tick) => (
              <span key={tick}>
                {tick.toFixed(t1 - t0 > 40 ? 0 : 1)} s
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export function TraceStack({
  trace,
  component,
  componentControl,
  events = [],
  windowRange,
}: {
  trace: Trace
  component: number
  componentControl: ReactNode
  events?: Marker[]
  windowRange?: [number, number]
}) {
  const [cursorT, setCursorT] = useState<number>()
  const markers = useMemo(() => {
    const chosen = new Set(['REST', 'END', 'INTERRUPT', 'DISTURBANCE', 'ABORT'])
    return events
      .filter(
        (event) =>
          (event.segment ?? 1) === trace.segment &&
          (chosen.has(event.kind) || (event.kind === 'STIMULUS' && event.trial === 1)),
      )
      .map((event) => ({ t: event.time, kind: event.kind }))
  }, [events, trace.segment])
  if (!trace.raw.length)
    return (
      <div className="rounded-control border border-line bg-warm p-6 text-center text-label text-ink-500">
        全段暂无有效轨迹
      </div>
    )
  return (
    <div className="space-y-2">
      <TraceLineChart
        title="原始光强"
        note="730 / 808 / 850 nm · 原始采样"
        rows={trace.raw}
        series={WAVE_SERIES}
        cursorT={cursorT}
        onCursor={setCursorT}
        markers={markers}
        highlight={windowRange}
        digits={1}
      />
      <TraceLineChart
        title="光密度变化"
        note="TDDR 校正 · 730 / 808 / 850 nm"
        rows={trace.corrected}
        series={WAVE_SERIES}
        cursorT={cursorT}
        onCursor={setCursorT}
        markers={markers}
        highlight={windowRange}
        digits={4}
      />
      <TraceLineChart
        title="血红蛋白变化"
        note={'µmol/L · ' + trace.hz + ' Hz · 0.2 Hz 低通'}
        rows={trace.final}
        series={COMPONENT_SERIES}
        cursorT={cursorT}
        onCursor={setCursorT}
        markers={markers}
        highlight={windowRange}
        digits={4}
        emphasis={(Math.min(2, Math.max(0, component)) + 1) as 1 | 2 | 3}
        controls={componentControl}
      />
    </div>
  )
}

export type BarDatum = {
  key: string | number
  label: string
  value: number | null
  active?: boolean
  title: string
  onClick?: () => void
}

export function FeatureBarChart({
  items,
  unit,
  height = 168,
  ariaLabel,
}: {
  items: BarDatum[]
  unit: string
  height?: number
  ariaLabel: string
}) {
  const [hover, setHover] = useState<number>()
  const prepared = useMemo(() => {
    const values = items.flatMap((item) => (item.value == null ? [] : [item.value]))
    let rawLo = values.length ? Math.min(...values) : 0
    let rawHi = values.length ? Math.max(...values) : 1
    if (rawLo >= 0) {
      rawLo = 0
      rawHi = rawHi > 0 ? rawHi * 1.08 : 1
    } else if (rawHi <= 0) {
      rawHi = 0
      rawLo = rawLo * 1.08
    } else {
      const pad = (rawHi - rawLo) * 0.07
      rawLo -= pad
      rawHi += pad
    }
    const step = niceStep(rawHi - rawLo, 4)
    const lo = rawLo === 0 ? 0 : Math.floor(rawLo / step) * step
    const hi = rawHi === 0 ? 0 : Math.ceil(rawHi / step) * step
    const ticks: number[] = []
    const top = Math.max(hi, lo + step)
    for (let value = lo; value <= top + step * 0.001; value += step)
      ticks.push(Number(value.toPrecision(12)))
    const scale = { lo, hi: top, step, ticks }
    const pos = (v: number) => ((scale.hi - v) / Math.max(scale.hi - scale.lo, 1e-12)) * 100
    const labelEvery = items.length > 32 ? 4 : items.length > 16 ? 2 : 1
    return { scale, pos, labelEvery }
  }, [items])
  const { scale, pos, labelEvery } = prepared
  const activeItem = hover != null ? items[hover] : undefined
  return (
    <div className="relative">
      {activeItem && (
        <div className="pointer-events-none absolute right-1 top-0 z-10 rounded bg-surface/95 px-1.5 py-0.5 text-[10px] font-medium text-ink-700 shadow-sm ring-1 ring-line">
          {activeItem.title}
        </div>
      )}
      <div className="flex" style={{ height }}>
        <div className="relative w-10 shrink-0">
          {scale.ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-1.5 -translate-y-1/2 text-[9px] tabular-nums leading-none text-ink-400"
              style={{ top: pos(tick) + '%' }}
            >
              {tickText(tick, scale.step)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" role="img" aria-label={ariaLabel}>
          {scale.ticks.map((tick) => (
            <span key={tick} className="absolute inset-x-0 border-t border-line" style={{ top: pos(tick) + '%' }} />
          ))}
          <span
            className="absolute inset-x-0 border-t border-ink-300"
            style={{ top: pos(0) + '%' }}
          />
          <div className="absolute inset-0 flex items-stretch gap-[2px]">
            {items.map((item, index) => {
              const value = item.value
              const zero = pos(0)
              const valuePos = value == null ? zero : pos(value)
              const top = Math.min(zero, valuePos)
              const barHeight = Math.max(1, Math.abs(valuePos - zero))
              return (
                <button
                  key={item.key}
                  type="button"
                  title={item.title}
                  aria-label={item.title}
                  onClick={item.onClick}
                  onPointerEnter={() => setHover(index)}
                  onPointerLeave={() => setHover((current) => (current === index ? undefined : current))}
                  onFocus={() => setHover(index)}
                  onBlur={() => setHover((current) => (current === index ? undefined : current))}
                  className="group relative h-full min-w-0 flex-1 cursor-pointer outline-none"
                >
                  {value == null ? (
                    <span className="absolute bottom-0 left-1/2 h-1 w-px -translate-x-1/2 bg-ink-300" />
                  ) : (
                    <span
                      className={
                        'absolute inset-x-0 rounded-[1.5px] transition-opacity ' +
                        (item.active
                          ? 'bg-warning-500 opacity-100'
                          : 'bg-chart-accent opacity-75 group-hover:opacity-100 group-focus-visible:opacity-100')
                      }
                      style={{ top: top + '%', height: barHeight + '%' }}
                    />
                  )}
                  {item.active && (
                    <span className="pointer-events-none absolute inset-0 rounded-sm ring-1 ring-warning-500/60" />
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <div className="relative ml-10 mt-0.5 h-3 text-[9px] leading-none text-ink-400">
        <div className="flex h-full gap-[2px]">
          {items.map((item, index) => (
            <span key={item.key} className="relative min-w-0 flex-1">
              {(index % labelEvery === 0 || index === items.length - 1) && (
                <span
                  className={
                    'absolute left-1/2 top-0 -translate-x-1/2 whitespace-nowrap ' +
                    (item.active ? 'font-semibold text-warning-600' : '')
                  }
                >
                  {item.label}
                </span>
              )}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-1 text-right text-[10px] text-ink-400">{unit}</div>
    </div>
  )
}

export const featureDigits: Record<string, number> = {
  mean: 5,
  relative: 5,
  sd: 5,
  max: 5,
  min: 5,
  range: 4,
  slope: 7,
  area: 2,
  peakAt: 2,
}

export function formatFeature(metric: string, value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '—'
  const digits = featureDigits[metric] ?? 5
  return fmt(value, digits)
}
