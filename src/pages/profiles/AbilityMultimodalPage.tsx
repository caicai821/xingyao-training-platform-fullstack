import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { useAbilityWorkspace } from '@/hooks/useAbilityWorkspace'
import { Badge, Card } from '@/components/ui'
import { MultimodalUploadBoard } from '@/components/domain/MultimodalUploadBoard'
import { MultimodalFusionVisual } from '@/components/domain/SampleMethodVisual'
import { MULTIMODAL_METHOD, MULTIMODAL_MIN_ASSETS } from '@/components/domain/sample-methods'
import { SampleAnalysisResultCard, sampleAnalysisNotice } from '@/components/domain/analysis/SampleAnalysisResultCard'
import type { MultimodalSampleAssetInput, SampleAnalysisResult } from '@/services/contracts'

export default function AbilityMultimodalPage() {
  const workspace = useAbilityWorkspace({ includeEvidence: false })
  const { services } = useAppData()
  const { toast } = useToast()
  const [sampleId, setSampleId] = useState('')
  const [uploadedFiles] = useState(() => new WeakMap<File, string>())
  const [result, setResult] = useState<SampleAnalysisResult>()

  const backHref = workspace.learnerId
    ? `/profiles/collect?learner=${encodeURIComponent(workspace.learnerId)}`
    : '/profiles/collect'

  const handleSubmit = async (
    assets: MultimodalSampleAssetInput[],
    options: { guardianConsent: boolean; onProgress: (progress: number) => void },
  ) => {
    setResult(undefined)
    const sample = sampleId ? { id: sampleId } : await services.evidence.uploadMultimodalSample(
      assets,
      {
        uploadedFiles,
        learnerId: workspace.learnerId,
        guardianConsent: options.guardianConsent,
      },
      options.onProgress,
    )
    setSampleId(sample.id)
    options.onProgress(100)
    const analyzed = await services.evidence.analyzeSample(sample.id)
    workspace.handleChanged()
    if (analyzed.status === 'failed') {
      const message = analyzed.error?.message ?? '联合分析失败，请稍后重试'
      toast({ tone: 'error', title: '联合分析失败', description: message })
      // 抛回采集板：保留已选文件，便于直接重试
      throw new Error(message)
    }
    toast(sampleAnalysisNotice(analyzed))
    setSampleId('')
    setResult(analyzed)
  }

  return (
    <div className="mx-auto flex w-full max-w-page flex-col animate-fade-up">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link to={backHref} className="inline-flex items-center gap-1.5 text-label font-medium text-ink-600 hover:text-brand-600">
          <ArrowLeft className="size-4" /> 返回采集与交互
        </Link>
        <span className="text-label font-semibold text-ink-800">
          {workspace.learner.name} · {workspace.learner.code}
        </span>
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-ink-900">{MULTIMODAL_METHOD.label}</h1>
              <Badge tone="brand">联合采集</Badge>
            </div>
            <p className="mt-1 text-caption leading-5 text-ink-500">
              {MULTIMODAL_METHOD.description} 至少选择 {MULTIMODAL_MIN_ASSETS} 种模态。
            </p>
          </div>
          <div className="hidden h-[132px] w-[300px] shrink-0 overflow-hidden rounded-tile border border-line lg:block">
            <MultimodalFusionVisual />
          </div>
        </div>
        <div className="p-5">
          <MultimodalUploadBoard onSubmit={handleSubmit} retryAnalysis={!!sampleId}
            onFilesChange={() => setSampleId('')} />
        </div>
      </Card>

      {result && <SampleAnalysisResultCard result={result} learnerId={workspace.learnerId} />}
    </div>
  )
}
