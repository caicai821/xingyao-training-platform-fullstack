import { useId } from 'react'
import { cn } from '@/lib/utils'

export * from './MultiTrendChart'

export interface RadarPoint {
  label: string
  value: number | null
  /** 12 轴等密集场景可使用更短标签，减少重叠 */
  shortName?: string
  /** 低置信（< 0.4）的点/连线会以虚线、低透明度呈现 */
  confidence?: number
}

/**
 * 手写 SVG 雷达图：支持任意轴数（legacy 8 维 / 融合 12 维），
 * 12 轴时放大 viewBox、调整半径、缩小标签字号并做左右错位防重叠；
 * 可选第二组 series（人工分 vs 融合分）。
 * 保持旧调用点兼容：radarData() 返回的 8 项 { label, value } 可直接渲染。
 */
export function RadarChart({
  data,
  secondary,
  legend,
  className,
  maxWidth,
  compact,
  connectMissingAsZero = false,
}: {
  data: RadarPoint[]
  secondary?: RadarPoint[]
  legend?: { primary: string; secondary: string }
  className?: string
  maxWidth?: number
  compact?: boolean
  connectMissingAsZero?: boolean
}) {
  const total = Math.max(data.length, 3)
  const dense = data.length >= 10
  const centerX = 240
  const centerY = 190
  const radius = 116
  const labelRatio = 1.32

  const angle = (index: number) => (Math.PI * 2 * index) / total - Math.PI / 2
  const point = (index: number, ratio: number) => {
    const safeRatio = Math.max(0.05, Math.min(1, ratio))
    return {
      x: centerX + Math.cos(angle(index)) * radius * safeRatio,
      y: centerY + Math.sin(angle(index)) * radius * safeRatio,
    }
  }
  const polygon = (ratio: number) =>
    data
      .map((_, index) => {
        const current = point(index, ratio)
        return `${current.x},${current.y}`
      })
      .join(' ')

  const valuesPolygon = (series: RadarPoint[]) =>
    series
      .map((item, index) => {
        if (item.value === null) return `${centerX},${centerY}`
        const current = point(index, item.value / 5)
        return `${current.x},${current.y}`
      })
      .join(' ')

  const mainPolygon = valuesPolygon(data)
  const secondaryPolygon = secondary ? valuesPolygon(secondary) : ''
  const hasMissing = data.some((item) => item.value === null)
  const secondaryHasMissing = secondary?.some((item) => item.value === null)
  const showMainPolygon = data.length > 1 && (!hasMissing || (
    connectMissingAsZero && data.some((item) => item.value !== null)
  ))
  const showSecondaryPolygon = secondary && secondary.length > 1 && (!secondaryHasMissing || (
    connectMissingAsZero && secondary.some((item) => item.value !== null)
  ))
  const hasWeakEvidence = data.some(
    (item) => item.value === null || (item.confidence !== undefined && item.confidence < 0.4),
  )

  return (
    <div className={cn('w-full', className)} style={maxWidth || compact ? { maxWidth: maxWidth ?? 300 } : undefined}>
      <svg
        viewBox="0 0 480 380"
        preserveAspectRatio="xMidYMid meet"
        className="mx-auto block h-auto w-full max-w-[520px]"
        role="img"
        aria-label={dense ? '12 维融合能力雷达图' : '能力维度雷达图'}
      >
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <polygon
            key={ratio}
            points={polygon(ratio)}
            fill={ratio === 1 ? 'var(--color-ink-50)' : 'none'}
            fillOpacity={ratio === 1 ? 0.68 : 1}
            stroke="var(--color-line)"
            strokeWidth="1"
          />
        ))}
        {data.map((_, index) => {
          const current = point(index, 1)
          return (
            <line
              key={`axis-${index}`}
              x1={centerX}
              y1={centerY}
              x2={current.x}
              y2={current.y}
              stroke="var(--color-line)"
              strokeWidth="1"
            />
          )
        })}
        {showSecondaryPolygon && (
          <polygon
            points={secondaryPolygon}
            fill="var(--color-accent-500)"
            fillOpacity="0.06"
            stroke="var(--color-accent-500)"
            strokeWidth="1.8"
            strokeDasharray="5 4"
            strokeLinejoin="round"
          />
        )}
        {showMainPolygon && (
          <polygon
            points={mainPolygon}
            fill="var(--color-brand-500)"
            fillOpacity={hasWeakEvidence ? 0.08 : 0.13}
            stroke="var(--color-brand-500)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeDasharray={hasWeakEvidence ? '6 4' : undefined}
          />
        )}
        {secondaryHasMissing && secondary?.map((item, index) => {
          if (item.value === null) return null
          const current = point(index, item.value / 5)
          return <circle key={item.label} cx={current.x} cy={current.y} r={2.5} fill="var(--color-accent-500)" />
        })}
        {data.map((item, index) => {
          if (item.value === null) return null
          const current = point(index, item.value / 5)
          const weak = item.confidence !== undefined && item.confidence < 0.4
          return (
            <circle
              key={`dot-${index}`}
              cx={current.x}
              cy={current.y}
              r={weak ? 2.8 : 3.6}
              fill="var(--color-surface)"
              stroke="var(--color-brand-500)"
              strokeWidth="2"
              opacity={weak ? 0.45 : 1}
            />
          )
        })}
        {data.map((item, index) => {
          const labelPoint = point(index, labelRatio)
          // 密集轴：靠近垂直轴的标签左右错位，标签/数值整体再做上下微移
          const jitter =
            dense && Math.abs(labelPoint.x - centerX) < 40 ? (index % 2 === 0 ? -9 : 9) : 0
          const lx = labelPoint.x + jitter
          const anchor =
            Math.abs(lx - centerX) < 10 ? 'middle' : lx > centerX ? 'start' : 'end'
          const ly = labelPoint.y + (dense ? (index % 2 === 0 ? -2 : 2) : 0)
          const weak = item.confidence !== undefined && item.confidence < 0.4
          return (
            <g key={`label-${index}`}>
              <text
                x={lx}
                y={ly - 2}
                textAnchor={anchor}
                fontSize={12}
                fill="var(--color-ink-500)"
                opacity={weak ? 0.6 : 1}
              >
                {item.shortName ?? item.label}
              </text>
              <text
                x={lx}
                y={ly + 12}
                textAnchor={anchor}
                fontSize={12}
                fontWeight="600"
                fill="var(--color-brand-700)"
                className="tnum"
              >
                {item.value?.toFixed(1) ?? '—'}
              </text>
            </g>
          )
        })}
      </svg>
      {legend && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-caption text-ink-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded bg-brand-500" />
            {legend.primary}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded bg-accent-500" />
            {legend.secondary}
          </span>
        </div>
      )}
    </div>
  )
}

export interface TrendPoint {
  label: string
  value: number
}

export function TrendChart({
  points,
  className,
}: {
  points: TrendPoint[]
  className?: string
}) {
  if (points.length < 2) return null
  const width = 560
  const height = 190
  const padding = { top: 26, right: 24, bottom: 34, left: 32 }
  const innerWidth = width - padding.left - padding.right
  const innerHeight = height - padding.top - padding.bottom
  const x = (index: number) => padding.left + (index * innerWidth) / (points.length - 1)
  const y = (value: number) => padding.top + ((5 - value) / 4) * innerHeight
  const line = points.map((point, index) => `${x(index)},${y(point.value)}`).join(' ')
  const area = `${padding.left},${y(1)} ${line} ${padding.left + innerWidth},${y(1)}`

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      className={cn('mx-auto block h-auto w-full max-w-[720px]', className)}
      role="img"
      aria-label="历史综合能力评分趋势"
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <g key={value}>
          <line
            x1={padding.left}
            y1={y(value)}
            x2={padding.left + innerWidth}
            y2={y(value)}
            stroke="var(--color-ink-100)"
            strokeWidth="1"
          />
          <text
            x={padding.left - 10}
            y={y(value) + 3.5}
            textAnchor="end"
            fontSize={12}
            fill="var(--color-ink-300)"
            className="tnum"
          >
            {value}
          </text>
        </g>
      ))}
      <polygon points={area} fill="var(--color-brand-500)" fillOpacity="0.07" />
      <polyline
        points={line}
        fill="none"
        stroke="var(--color-brand-500)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {points.map((point, index) => (
        <g key={`${point.label}-${index}`}>
          <circle
            cx={x(index)}
            cy={y(point.value)}
            r="4"
            fill="var(--color-surface)"
            stroke="var(--color-brand-500)"
            strokeWidth="2"
          />
          <text
            x={x(index)}
            y={y(point.value) - 11}
            textAnchor="middle"
            fontSize={12}
            fontWeight="600"
            fill="var(--color-brand-700)"
            className="tnum"
          >
            {point.value.toFixed(1)}
          </text>
          <text
            x={x(index)}
            y={height - 12}
            textAnchor="middle"
            fontSize={12}
            fill="var(--color-ink-400)"
          >
            {point.label}
          </text>
        </g>
      ))}
    </svg>
  )
}

export function ScoreBars({
  items,
  className,
}: {
  items: { label: string; value: number; detail?: string; confidence?: number }[]
  className?: string
}) {
  return (
    <div className={cn('space-y-4', className)}>
      {items.map((item) => (
        <div key={item.label}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <p className="text-label text-ink-700">{item.label}</p>
            <p className="tnum text-label font-semibold text-ink-900">
              {item.value.toFixed(1)}
              <span className="ml-0.5 text-caption font-normal text-ink-300">/ 5</span>
            </p>
          </div>
          <div className="flex gap-3">
            {[1, 2, 3, 4, 5].map((step) => (
              <span
                key={step}
                className={cn(
                  'h-1.5 flex-1 rounded-full',
                  step <= Math.round(item.value) ? 'bg-brand-500' : 'bg-ink-100',
                )}
              />
            ))}
          </div>
          {(item.detail || item.confidence !== undefined) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              {item.detail && <p className="text-caption leading-5 text-ink-400">{item.detail}</p>}
              {item.confidence !== undefined && (
                <p
                  className={cn(
                    'tnum text-caption',
                    item.confidence < 0.4 ? 'text-warning-600' : 'text-ink-400',
                  )}
                >
                  置信度 {item.confidence.toFixed(2)}
                  {item.confidence < 0.4 ? ' · 置信度偏低' : ''}
                </p>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

export type SparklineTone = 'brand' | 'mint' | 'amber' | 'violet' | 'teal'

const sparkTones: Record<SparklineTone, { stroke: string; fill: string }> = {
  brand: { stroke: 'var(--color-brand-500)', fill: 'var(--color-brand-400)' },
  mint: { stroke: 'var(--color-accent-500)', fill: 'var(--color-accent-400)' },
  amber: { stroke: 'var(--color-warning-500)', fill: 'var(--color-warning-500)' },
  violet: { stroke: 'var(--color-violet-500)', fill: 'var(--color-violet-400)' },
  teal: { stroke: 'var(--color-success-500)', fill: 'var(--color-accent-400)' },
}

interface SparkPoint {
  x: number
  y: number
}

function smoothPath(points: SparkPoint[]) {
  if (!points.length) return ''
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`
    const previous = points[index - 1]
    const beforePrevious = points[index - 2] ?? previous
    const next = points[index + 1] ?? point
    const control1X = previous.x + (point.x - beforePrevious.x) / 6
    const control1Y = previous.y + (point.y - beforePrevious.y) / 6
    const control2X = point.x - (next.x - previous.x) / 6
    const control2Y = point.y - (next.y - previous.y) / 6
    return `${path} C ${control1X} ${control1Y}, ${control2X} ${control2Y}, ${point.x} ${point.y}`
  }, '')
}

export function Sparkline({
  values,
  tone = 'brand',
  className,
  ariaLabel = '趋势',
}: {
  values: number[]
  tone?: SparklineTone
  className?: string
  ariaLabel?: string
}) {
  const rawId = useId()
  const gradientId = `spark-${rawId.replace(/:/g, '')}`
  const data = values.length >= 2 ? values : [0, 0]
  const width = 132
  const height = 46
  const paddingX = 3
  const paddingY = 6
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min
  const flat = range < 0.0001
  const points = data.map((value, index) => ({
    x: paddingX + (index * (width - paddingX * 2)) / (data.length - 1),
    y: flat
      ? height * 0.56
      : height - paddingY - ((value - min) / range) * (height - paddingY * 2),
  }))
  const line = smoothPath(points)
  const area = `${line} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`
  const colors = sparkTones[tone]

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      className={cn('overflow-visible', className)}
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={colors.fill} stopOpacity="0.26" />
          <stop offset="1" stopColor={colors.fill} stopOpacity="0" />
        </linearGradient>
      </defs>
      {!flat && <path d={area} fill={`url(#${gradientId})`} className="sparkline-area" />}
      <path
        d={line}
        fill="none"
        stroke={colors.stroke}
        strokeWidth={flat ? 1.4 : 1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={flat ? '4 5' : undefined}
        opacity={flat ? 0.5 : 1}
        pathLength={flat ? undefined : 1}
        vectorEffect="non-scaling-stroke"
        className={flat ? undefined : 'sparkline-path'}
      />
    </svg>
  )
}
