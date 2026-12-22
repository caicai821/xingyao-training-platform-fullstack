import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export type MultiTrendTone = 'brand' | 'violet' | 'accent' | 'amber'

export interface MultiTrendSeries {
  key: string
  label: string
  tone: MultiTrendTone
  values: number[]
}

const tones: Record<MultiTrendTone, { stroke: string; fill: string }> = {
  brand: { stroke: 'var(--color-chart-brand)', fill: 'var(--color-starlight-bright)' },
  violet: { stroke: 'var(--color-violet-500)', fill: 'var(--color-violet-400)' },
  accent: { stroke: 'var(--color-chart-accent)', fill: 'var(--color-chart-accent)' },
  amber: { stroke: 'var(--color-chart-warning)', fill: 'var(--color-starlight-gold)' },
}

const padding = { top: 16, right: 24, bottom: 30, left: 32 }
const maxAxisLabels = 8

function niceStep(raw: number) {
  const safe = Math.max(raw, 1)
  const exponent = Math.floor(Math.log10(safe))
  const base = 10 ** exponent
  const fraction = safe / base
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
  return Math.max(1, nice * base)
}

export function MultiTrendChart({
  labels,
  series,
  ariaLabel,
  height = 240,
  className,
}: {
  labels: string[]
  series: MultiTrendSeries[]
  ariaLabel: string
  height?: number
  className?: string
}) {
  const gradientId = useId()
  const chartRef = useRef<HTMLDivElement>(null)
  const [labelCapacity, setLabelCapacity] = useState(maxAxisLabels)
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || typeof ResizeObserver === 'undefined') return
    // SVG 视口直接适配宽度，只有刻度标签的容量变化才需要重新渲染。
    let lastCapacity = maxAxisLabels
    const observer = new ResizeObserver(([entry]) => {
      const plotWidth = Math.round(entry.contentRect.width) - padding.left - padding.right
      const capacity = Math.min(maxAxisLabels, Math.max(2, Math.floor(plotWidth / 42) + 1))
      if (capacity === lastCapacity) return
      lastCapacity = capacity
      setLabelCapacity(capacity)
    })
    observer.observe(chart)
    return () => observer.disconnect()
  }, [])
  const innerHeight = height - padding.top - padding.bottom
  const count = labels.length

  if (count === 0 || series.length === 0) {
    return (
      <div
        ref={chartRef}
        className={cn(
          'flex min-h-[200px] items-center justify-center text-caption text-ink-400',
          className,
        )}
      >
        暂无趋势数据
      </div>
    )
  }

  const allValues = series.flatMap((item) => item.values)
  const allZero = allValues.every((value) => value === 0)
  const step = niceStep(Math.max(1, ...allValues) / 4)
  const yMax = Math.max(step, Math.ceil(Math.max(1, ...allValues) / step) * step)
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, index) => index * step)
  const x = (index: number) => count <= 1 ? 50 : (index * 100) / (count - 1)
  const y = (value: number) => padding.top + innerHeight - (value / yMax) * innerHeight
  const maxLabels = Math.min(count, labelCapacity)
  const labelIndices = new Set(Array.from({ length: maxLabels }, (_, index) =>
    maxLabels === 1 ? 0 : Math.round((index * (count - 1)) / (maxLabels - 1)),
  ))
  const showDot = (value: number, index: number, values: number[]) =>
    index === count - 1 || (value > 0 && (
      count <= 8 || value !== values[index - 1] || value !== values[index + 1]
    ))
  const plotSeries = series.map((item) => {
    const values = labels.map((_, index) => item.values[index] ?? 0)
    const points = values.map((value, index) => `${x(index)},${y(value)}`)
    const line = `M ${points[0]}${points.length > 1 ? ` L ${points.slice(1).join(' L ')}` : ''}`
    const area = `${line} L ${x(count - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`
    return { ...item, values, line, area }
  })

  return (
    <div ref={chartRef} className={className}>
      <div
        className="relative"
        style={{ paddingLeft: padding.left, paddingRight: padding.right }}
        role="img"
        aria-label={ariaLabel}
      >
        <svg width={padding.left} height={height} className="absolute top-0 left-0" aria-hidden="true">
          {ticks.map((tick) => (
            <text
              key={tick}
              x={padding.left - 8}
              y={y(tick) + 4}
              textAnchor="end"
              fontSize="11"
              fill="var(--color-ink-500)"
            >
              {tick}
            </text>
          ))}
        </svg>

        <svg height={height} className="w-full overflow-visible" aria-hidden="true">
          <defs>
            {series.map((item) => (
              <linearGradient
                key={item.key}
                id={`${gradientId}-${item.key}`}
                x1="0%"
                y1="0%"
                x2="0%"
                y2="100%"
              >
                <stop offset="0%" stopColor={tones[item.tone].fill} stopOpacity="0.26" />
                <stop offset="100%" stopColor={tones[item.tone].fill} stopOpacity="0.025" />
              </linearGradient>
            ))}
          </defs>

          {ticks.map((tick) => (
            <line
              key={tick}
              x1="0"
              x2="100%"
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--color-line-strong)"
              strokeWidth="1"
              strokeDasharray={tick === 0 ? undefined : '4 6'}
            />
          ))}

          {labels.map((label, index) =>
            labelIndices.has(index) ? (
              <text
                key={`${label}-${index}`}
                x={`${x(index)}%`}
                y={height - 8}
                textAnchor="middle"
                fontSize="11"
                fill="var(--color-ink-500)"
              >
                {label}
              </text>
            ) : null,
          )}

          {!allZero && (
            <>
              <svg width="100%" height="100%" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
                {plotSeries.map((item) => (
                  <path
                    key={item.key}
                    d={item.area}
                    fill={`url(#${gradientId}-${item.key})`}
                    className="sparkline-area"
                  />
                ))}
                <g className="trend-lines">
                  {plotSeries.map((item) => (
                    <path
                      key={item.key}
                      d={item.line}
                      fill="none"
                      stroke={tones[item.tone].stroke}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </g>
              </svg>
              {plotSeries.map((item) => (
                <g key={item.key} className="trend-points" color={tones[item.tone].stroke}>
                  {item.values.map((value, index) => {
                    if (!showDot(value, index, item.values)) return null
                    const cx = `${x(index)}%`
                    const cy = y(value)
                    return (
                      <g key={index}>
                        <title>{`${labels[index]} · ${item.label} ${value}`}</title>
                        <circle cx={cx} cy={cy} r="6" fill="currentColor" opacity=".17" />
                        <circle
                          cx={cx}
                          cy={cy}
                          r={index === count - 1 ? 3.5 : 2.5}
                          fill="var(--color-surface)"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                      </g>
                    )
                  })}
                </g>
              ))}
            </>
          )}

          {allZero && (
            <text
              x="50%"
              y={padding.top + innerHeight / 2}
              textAnchor="middle"
              fontSize="13"
              fill="var(--color-ink-500)"
            >
              该时间段暂无新增数据
            </text>
          )}
        </svg>
      </div>

      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th scope="col">时间</th>
            {series.map((item) => (
              <th key={item.key} scope="col">
                {item.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, index) => (
            <tr key={`${label}-${index}`}>
              <th scope="row">{label}</th>
              {series.map((item) => (
                <td key={item.key}>{item.values[index] ?? 0}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
