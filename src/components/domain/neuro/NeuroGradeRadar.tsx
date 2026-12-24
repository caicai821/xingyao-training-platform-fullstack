import {
  NEURO_GRADE_RANK,
  type NeuroEvaluationItem,
} from '@/types'
import { NeuroGradeBadge } from './NeuroGradeBadge'

/**
 * 机构报告的缺陷分级示意图。
 * 刻度只表示 正常 → 轻度 → 中度 → 重度 的等级顺序，不是连续分数，
 * 因此单独绘制，不与十二维能力雷达共用尺度或颜色语义。
 */
export function NeuroGradeRadar({ items }: { items: NeuroEvaluationItem[] }) {
  const plotted = items
    .map((item, sourceIndex) => ({ ...item, sourceIndex }))
    .filter((item) => item.label.trim() && NEURO_GRADE_RANK[item.grade] !== null)

  if (plotted.length < 3) return null

  const size = 340
  const cx = 170
  const cy = 158
  const radius = 104
  const angleStep = (Math.PI * 2) / plotted.length
  const pointAt = (index: number, ratio: number) => {
    const angle = -Math.PI / 2 + angleStep * index
    return {
      x: cx + Math.cos(angle) * radius * ratio,
      y: cy + Math.sin(angle) * radius * ratio,
    }
  }

  const polygonPoints = plotted
    .map((item, index) => {
      const rank = NEURO_GRADE_RANK[item.grade] ?? 0
      const point = pointAt(index, rank / 3)
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`
    })
    .join(' ')

  return (
    <div className="flex flex-col items-center gap-5 lg:flex-row lg:items-start lg:gap-8">
      <figure className="w-full max-w-[340px] shrink-0">
        <figcaption className="sr-only">神经功能缺陷分级示意图，依据机构报告中的分级绘制</figcaption>
        <svg
          viewBox={`0 0 ${size} 292`}
          className="mx-auto h-auto w-full max-w-[340px] overflow-visible"
          role="img"
          aria-label="神经功能缺陷分级示意图"
        >
          {[1 / 3, 2 / 3, 1].map((ratio) => (
            <circle
              key={ratio}
              cx={cx}
              cy={cy}
              r={radius * ratio}
              className="fill-none stroke-line"
              strokeDasharray={ratio === 1 ? undefined : '3 4'}
            />
          ))}
          {plotted.map((item, index) => {
            const outer = pointAt(index, 1)
            return (
              <line
                key={`${item.findingKey || item.label}-${index}`}
                x1={cx}
                y1={cy}
                x2={outer.x}
                y2={outer.y}
                className="stroke-line"
              />
            )
          })}
          <polygon
            points={polygonPoints}
            className="fill-brand-500/15 stroke-brand-500"
            strokeWidth={2}
            strokeLinejoin="round"
          />
          {plotted.map((item, index) => {
            const rank = NEURO_GRADE_RANK[item.grade] ?? 0
            const point = item.grade === 'normal' ? { x: cx, y: cy } : pointAt(index, rank / 3)
            return (
              <g key={`${item.findingKey || item.label}-dot-${index}`}>
                <circle cx={point.x} cy={point.y} r={9} className="fill-brand-600" />
                <text
                  x={point.x}
                  y={point.y + 3.5}
                  textAnchor="middle"
                  className="fill-white text-[10px] font-semibold"
                >
                  {index + 1}
                </text>
              </g>
            )
          })}
        </svg>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] leading-4 text-ink-400">
          <span>圆心：正常</span>
          <span aria-hidden="true">·</span>
          <span>由内向外：轻度 → 中度 → 重度</span>
        </div>
      </figure>

      <div className="grid w-full min-w-0 flex-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {plotted.map((item, index) => (
          <div
            key={`${item.findingKey || item.label}-legend-${index}`}
            className="flex min-w-0 items-start gap-2.5 rounded-tile border border-line bg-ink-50/50 px-3 py-2.5"
          >
            <span className="tnum mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[10px] font-semibold text-white">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-label font-medium leading-5 text-ink-800">{item.label}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <NeuroGradeBadge grade={item.grade} />
                {item.group && <span className="text-caption text-ink-400">{item.group}</span>}
              </div>
              {item.note && <p className="mt-1 text-caption leading-5 text-ink-500">{item.note}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
