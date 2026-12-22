import { FUSION_DIMENSIONS } from '@/lib/constants'
import { sampleEvidenceSections } from '../../../../server/src/config/sampleEvidenceText'
import type { AnalyzerDimensionResult } from '@/types'

export function SampleScoreDetails({ dimensions }: { dimensions: AnalyzerDimensionResult[] }) {
  return (
    <div className="grid items-start gap-2 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))]">
      {dimensions.map((item) => {
        const { description, reason } = sampleEvidenceSections(item.evidenceText)
        return (
          <article key={item.key} className="rounded-tile border border-line bg-warm/40 px-3 py-2">
            <div className="flex items-baseline justify-between gap-2 text-caption font-medium text-ink-800">
              <span>{FUSION_DIMENSIONS.find((dimension) => dimension.key === item.key)?.shortName ?? item.key}</span>
              <span className="tnum shrink-0">{item.score.toFixed(1)} / 5</span>
            </div>
            {description && <p className="mt-1 break-words text-caption leading-5 text-ink-700">{description}</p>}
            {reason && reason !== description && (
              <p className="mt-1 break-words text-caption leading-5 text-ink-600">{reason}</p>
            )}
          </article>
        )
      })}
    </div>
  )
}
