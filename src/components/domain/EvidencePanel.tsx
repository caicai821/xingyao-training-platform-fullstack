import { Link } from 'react-router-dom'
import { ArrowRight, Info } from 'lucide-react'
import { Badge } from '@/components/ui/feedback'
import { SAMPLE_METHODS } from './sample-methods'
import { SampleMethodVisual } from './SampleMethodVisual'

/** 某学员的样本入口：三种方式各自进入独立采集页。 */
export function EvidencePanel({ learnerId }: { learnerId: string }) {
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-label font-medium text-ink-700">选择样本类型</p>
        <Badge tone="neutral" className="border-dashed">
          识别 Provider 可切换
        </Badge>
      </div>

      <div className="grid flex-1 gap-3 sm:grid-cols-3">
        {SAMPLE_METHODS.map((method) => {
          const Icon = method.icon
          return (
            <Link
              key={method.key}
              to={{
                pathname: `/profiles/collect/${method.slug}`,
                search: `?learner=${encodeURIComponent(learnerId)}`,
              }}
              className="group flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-surface text-left transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-600/15"
            >
              <span className="relative block min-h-[190px] flex-1 overflow-hidden border-b border-line bg-[#f8fbfd]">
                <SampleMethodVisual kind={method.visual} />
              </span>

              <span className="flex flex-col p-4">
                <span className="flex items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-line bg-white text-ink-500 [&>svg]:size-4">
                    <Icon />
                  </span>
                  <span className="text-label font-medium text-ink-900">{method.label}</span>
                </span>
                <span className="mt-2 text-caption leading-[18px] text-ink-500">
                  {method.description}
                </span>
                <span className="mt-3 inline-flex items-center gap-1 text-caption font-medium text-ink-500 transition-colors group-hover:text-brand-700">
                  进入采集
                  <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
                </span>
              </span>
            </Link>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-dashed border-line-strong bg-warm/50 px-4 py-2.5 text-caption text-ink-400">
        <span className="inline-flex items-center gap-2">
          <Info className="size-3.5 shrink-0" />
          选择一种方式进入独立采集页，上传后自动识别并写入能力画像。
        </span>
        <Link
          to={`/profiles/analysis?learner=${encodeURIComponent(learnerId)}`}
          className="inline-flex items-center gap-1 font-medium text-brand-600 transition hover:text-brand-700"
        >
          查看分析详情
          <ArrowRight className="size-3" />
        </Link>
      </div>
    </div>
  )
}
