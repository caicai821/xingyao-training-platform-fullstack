import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Upload, Users } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { useAbilityWorkspace } from '@/hooks/useAbilityWorkspace'
import { Button, Card, EmptyState } from '@/components/ui'
import { MediaUpload, type MediaUploadOptions } from '@/components/domain/MediaUpload'
import { SAMPLE_MAX_MB, sampleMethodBySlug } from '@/components/domain/sample-methods'

export default function AbilitySamplePage() {
  const { kind } = useParams()
  const workspace = useAbilityWorkspace()
  const { services } = useAppData()
  const { toast } = useToast()
  const method = sampleMethodBySlug(kind)
  const backHref = workspace.learnerId
    ? `/profiles/collect?learner=${encodeURIComponent(workspace.learnerId)}`
    : '/profiles/collect'

  if (!method) {
    return (
      <div className="mx-auto flex min-h-[calc(100svh-7rem)] w-full max-w-page flex-col animate-fade-up">
        <Link
          to={backHref}
          className="mb-3 inline-flex h-8 w-fit items-center gap-1.5 rounded-control px-2 text-label font-medium text-ink-500 transition hover:bg-ink-100 hover:text-ink-800"
        >
          <ArrowLeft className="size-4" />
          返回采集与交互
        </Link>
        <Card className="flex flex-1 flex-col">
          <EmptyState
            icon={<Upload />}
            title="未找到该采集方式"
            description="请返回采集与交互页，重新选择手写、语音或动作样本。"
            action={
              <Link to={backHref}>
                <Button>返回采集与交互</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  if (!workspace.learners.length) {
    return (
      <div className="mx-auto flex min-h-[calc(100svh-7rem)] w-full max-w-page flex-col animate-fade-up">
        <Link
          to="/profiles/collect"
          className="mb-3 inline-flex h-8 w-fit items-center gap-1.5 rounded-control px-2 text-label font-medium text-ink-500 transition hover:bg-ink-100 hover:text-ink-800"
        >
          <ArrowLeft className="size-4" />
          返回采集与交互
        </Link>
        <Card className="flex flex-1 flex-col">
          <EmptyState
            icon={<Users />}
            title="暂无学员档案"
            description="先建立学员档案，再采集样本与场景交互记录。"
            action={
              <Link to="/learners/new">
                <Button variant="outline">新建学员档案</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  const handleUpload = async (file: File, options: MediaUploadOptions) => {
    const sample = await services.evidence.uploadSample(
      file,
      {
        learnerId: workspace.learnerId,
        kind: method.key,
        guardianConsent: options.guardianConsent,
      },
      options.onProgress,
    )
    const result = await services.evidence.analyzeSample(sample.id)
    workspace.handleChanged()
    if (result.status === 'failed') {
      const message = result.error?.message ?? '样本识别失败，请稍后重试'
      toast({
        tone: 'error',
        title: '样本分析失败',
        description: message,
      })
      // 抛回上传组件：保留文件、展示失败原因，便于直接重试
      throw new Error(message)
    }
    if (result.profileWarning) {
      toast({
        tone: 'warning',
        title: '样本已分析，但画像未自动更新',
        description: result.profileWarning,
      })
      return
    }
    const byLlm = result.mode === 'llm'
    const meta = result.meta as
      | { model?: unknown; latencyMs?: unknown }
      | undefined
    const model = typeof meta?.model === 'string' ? meta.model : undefined
    const latencyMs =
      typeof meta?.latencyMs === 'number' ? meta.latencyMs : undefined
    toast({
      title: byLlm ? '大模型分析完成' : '样本已分析',
      description: byLlm
        ? `${model ?? '大模型'}${latencyMs ? ` · ${(latencyMs / 1000).toFixed(1)}s` : ''}，识别结果已写入能力证据，仅供教学参考。`
        : '识别结果已写入能力证据，画像会自动更新。',
    })
  }

  return (
    <div className="mx-auto flex min-h-[calc(100svh-7rem)] w-full max-w-page flex-col animate-fade-up">
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col p-5 sm:p-6">
          <MediaUpload
            key={method.key}
            fill
            accept={method.accept}
            maxSizeMb={SAMPLE_MAX_MB}
            title="上传文件"
            description={method.uploadHint}
            onUpload={handleUpload}
          />
        </div>
      </Card>
    </div>
  )
}
