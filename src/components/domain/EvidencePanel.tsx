import { Link } from 'react-router-dom'
import { ArrowRight, Layers } from 'lucide-react'
import { MULTIMODAL_METHOD, SAMPLE_METHODS } from './sample-methods'
import { MultimodalFusionVisual, SampleMethodVisual } from './SampleMethodVisual'

/** 某学员的样本入口：三种单模态方式各自进入独立采集页，联合样本走多槽位采集页。 */
export function EvidencePanel({ learnerId }: { learnerId: string }) {
  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-label font-medium text-ink-700">选择样本类型</p>
        <Link
          to={`/profiles/analysis?learner=${encodeURIComponent(learnerId)}`}
          className="inline-flex items-center gap-1 text-caption font-medium text-brand-600 transition hover:text-brand-700"
        >
          查看分析详情
          <ArrowRight className="size-3" />
        </Link>
      </div>

      <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {SAMPLE_METHODS.map((method) => {
          const Icon = method.icon
          return (
            <Link
              key={method.key}
              to={{
                pathname: `/profiles/collect/${method.slug}`,
                search: `?learner=${encodeURIComponent(learnerId)}`,
              }}
              className="group flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-surface text-left transition motion-safe:hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-600/15"
            >
              <span className="relative block min-h-[190px] flex-1 overflow-hidden border-b border-line bg-[#f8fbfd]">
                <SampleMethodVisual kind={method.visual} />
              </span>

              <span className="flex flex-1 flex-col p-4">
                <span className="flex items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-line bg-white text-ink-500 [&>svg]:size-4">
                    <Icon />
                  </span>
                  <span className="text-label font-medium text-ink-900">{method.label}</span>
                </span>
                <span className="mt-2 min-h-[36px] text-caption leading-[18px] text-ink-500">
                  {method.description}
                </span>
                <span className="mt-auto inline-flex items-center gap-1 pt-3 text-caption font-medium text-ink-500 transition-colors group-hover:text-brand-700">
                  进入采集
                  <ArrowRight className="size-3 transition-transform motion-safe:group-hover:translate-x-0.5" />
                </span>
              </span>
            </Link>
          )
        })}

        <Link
          to={{
            pathname: '/profiles/collect/multimodal',
            search: `?learner=${encodeURIComponent(learnerId)}`,
          }}
          className="group flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-surface text-left transition motion-safe:hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-600/15"
        >
          <span className="relative block min-h-[190px] flex-1 overflow-hidden border-b border-line bg-[#f8fbfd]">
            <MultimodalFusionVisual />
          </span>

          <span className="flex flex-1 flex-col p-4">
            <span className="flex items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-line bg-white text-ink-500 [&>svg]:size-4">
                <Layers />
              </span>
              <span className="text-label font-medium text-ink-900">{MULTIMODAL_METHOD.label}</span>
            </span>
            <span className="mt-2 min-h-[36px] text-caption leading-[18px] text-ink-500">
              手写、语音与动作任选 2–3 种，联合识别输出跨模态一致性证据。
            </span>
            <span className="mt-auto inline-flex items-center gap-1 pt-3 text-caption font-medium text-ink-500 transition-colors group-hover:text-brand-700">
              进入联合采集
              <ArrowRight className="size-3 transition-transform motion-safe:group-hover:translate-x-0.5" />
            </span>
          </span>
        </Link>
      </div>
    </div>
  )
}
