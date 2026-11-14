import { useId } from 'react'
import { cn } from '@/lib/utils'

export type MultiTrendTone = 'brand' | 'violet' | 'accent' | 'amber'

export interface MultiTrendSeries {
  key: string
  label: string
  tone: MultiTrendTone
  values: number[]
}

const tones: Record<MultiTrendTone, { stroke: string; fill: string }> = {
  brand: { stroke: 'var(--color-brand-500)', fill: 'var(--color-brand-400)' },
  violet: { stroke: 'var(--color-violet-500)', fill: 'var(--color-violet-400)' },
  accent: { stroke: 'var(--color-accent-500)', fill: 'var(--color-accent-400)' },
  amber: { stroke: 'var(--color-warning-500)', fill: 'var(--color-warning-500)' },
}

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
  const rawId = useId()
  const gradientId = `trend-${rawId.replace(/:/g, '')}`
  const width = 760
  const padding = { top: 16, right: 16, bottom: 30, left: 40 }
  const innerWidth = width - padding.left - padding.right
  const innerHeight = height - padding.top - padding.bottom
  const count = labels.length

  if (count === 0 || series.length === 0) {
    return (
      <div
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
  const x = (index: number) =>
    count <= 1 ? padding.left + innerWidth / 2 : padding.left + (index * innerWidth) / (count - 1)
  const y = (value: number) => padding.top + innerHeight - (value / yMax) * innerHeight
  const labelEvery = Math.max(1, Math.ceil(count / 7))
  const showTick = (index: number) => index % labelEvery === 0 || index === count - 1
  const showDot = (index: number) => count <= 8 || index === count - 1

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-auto w-full"
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          {series.map((item) => (
            <linearGradient
              key={item.key}
              id={`${gradientId}-${item.key}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0" stopColor={tones[item.tone].fill} stopOpacity="0.1" />
              <stop offset="1" stopColor={tones[item.tone].fill} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>

        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--color-ink-100)"
              strokeWidth="1"
              strokeDasharray={tick === 0 ? undefined : '4 6'}
            />
            <text
              x={padding.left - 8}
              y={y(tick) + 4}
              textAnchor="end"
              fontSize="11"
              fill="var(--color-ink-300)"
            >
              {tick}
            </text>
          </g>
        ))}

        {labels.map((label, index) =>
          showTick(index) ? (
            <text
              key={`${label}-${index}`}
              x={x(index)}
              y={height - 8}
              textAnchor="middle"
              fontSize="11"
              fill="var(--color-ink-300)"
            >
              {label}
            </text>
          ) : null,
        )}

        {series.map((item) => {
          const values = labels.map((_, index) => item.values[index] ?? 0)
          const points = values.map((value, index) => `${x(index)},${y(value)}`)
          const line = points.length === 1 ? `M ${points[0]} L ${points[0]}` : `M ${points.join(' L ')}`
          const area = `${line} L ${x(count - 1)} ${padding.top + innerHeight} L ${x(0)} ${
            padding.top + innerHeight
          } Z`
          const last = values[values.length - 1] ?? 0
          return (
            <g key={item.key}>
              {!allZero && (
                <path d={area} fill={`url(#${gradientId}-${item.key})`} stroke="none" />
              )}
              <path
                d={line}
                fill="none"
                stroke={tones[item.tone].stroke}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={allZero ? 0.35 : 1}
              />
              {values.map((value, index) =>
                showDot(index) ? (
                  <circle
                    key={`${item.key}-${index}`}
                    cx={x(index)}
                    cy={y(value)}
                    r={index === count - 1 ? 3.5 : 2.4}
                    fill="var(--color-surface)"
                    stroke={tones[item.tone].stroke}
                    strokeWidth="2"
                  >
                    <title>{`${labels[index]} · ${item.label} ${value}`}</title>
                  </circle>
                ) : null,
              )}
              <circle
                cx={x(count - 1)}
                cy={y(last)}
                r="6"
                fill="transparent"
                stroke="none"
                aria-hidden="true"
              >
                <title>{`${item.label}最新值 ${last}`}</title>
              </circle>
            </g>
          )
        })}

        {allZero && (
          <text
            x={padding.left + innerWidth / 2}
            y={padding.top + innerHeight / 2}
            textAnchor="middle"
            fontSize="13"
            fill="var(--color-ink-300)"
          >
            该时间段暂无新增数据
          </text>
        )}
      </svg>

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
