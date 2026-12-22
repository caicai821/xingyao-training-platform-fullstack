import { Link } from 'react-router-dom'
import { Alert, Card } from '@/components/ui'
import { FUSION_DIMENSIONS } from '@/lib/constants'
import type { SampleAnalysisResult } from '@/services/contracts'
import { SampleScoreDetails } from './SampleScoreDetails'

const SOURCE_LABELS = new Map([
  ['handwriting', '手写'],
  ['speech', '语音'],
  ['motion', '动作'],
])
const dimensionOrder = new Map(FUSION_DIMENSIONS.map(({ key }, index) => [key, index]))

export function sampleAnalysisNotice({ profileId, profileWarning }: SampleAnalysisResult) {
  return {
    title: profileId ? '评分已计入画像' : '样本评分已保存',
    description: profileWarning,
    tone: profileWarning ? 'warning' as const : 'success' as const,
  }
}

export function SampleAnalysisResultCard({
  result, learnerId,
}: { result: SampleAnalysisResult; learnerId: string }) {
  const observation = result.meta?.sampleObservation
  const sources = result.meta?.modalities
  const labels = Array.isArray(sources)
    ? sources.filter((item): item is string => typeof item === 'string')
      .map((item) => SOURCE_LABELS.get(item) ?? item)
    : []
  const dimensions = [...result.dimensions].sort(
    (a, b) => (dimensionOrder.get(a.key) ?? 99) - (dimensionOrder.get(b.key) ?? 99),
  )

  return (
    <Card className="mt-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-label font-semibold text-ink-900">这次评了 {dimensions.length} 个维度</h2>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-caption font-medium text-brand-600">
          <Link to={`/profiles/analysis?learner=${encodeURIComponent(learnerId)}`}>查看分析详情</Link>
          {result.profileId && <Link to={`/profiles/${encodeURIComponent(learnerId)}`}>查看能力画像</Link>}
        </div>
      </div>
      {labels.length > 0 && (
        <p className="text-caption text-ink-500">参与评分的样本 · {labels.join('、')}</p>
      )}
      {typeof observation === 'string' && observation.trim() && (
        <p className="whitespace-pre-line break-words text-body leading-7 text-ink-800">{observation}</p>
      )}
      {result.profileWarning && <Alert {...sampleAnalysisNotice(result)} />}
      <SampleScoreDetails dimensions={dimensions} />
      {result.warnings.length > 0 && (
        <ul className="list-disc space-y-1 border-t border-line pt-3 pl-4 text-caption leading-5 text-ink-500">
          {result.warnings.map((warning, index) => <li key={`${warning}-${index}`}>{warning}</li>)}
        </ul>
      )}
    </Card>
  )
}
