import { HANDWRITING_SUPPORT, type HandwritingContext } from '../../../server/src/config/profileBasis'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Upload, Users } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { useAbilityWorkspace } from '@/hooks/useAbilityWorkspace'
import { Button, Card, EmptyState } from '@/components/ui'
import { MediaUpload, type MediaUploadOptions } from '@/components/domain/MediaUpload'
import { SAMPLE_MAX_MB, sampleMethodBySlug } from '@/components/domain/sample-methods'
import { SampleAnalysisResultCard, sampleAnalysisNotice } from '@/components/domain/analysis/SampleAnalysisResultCard'
import type { SampleAnalysisResult } from '@/services/contracts'

export default function AbilitySamplePage() {
  const { kind } = useParams()
  const workspace = useAbilityWorkspace({ includeEvidence: false })
  const { services } = useAppData()
  const { toast } = useToast()
  const method = sampleMethodBySlug(kind)
  const [task, setTask] = useState('')
  const [support, setSupport] = useState<HandwritingContext['support'] | ''>('')
  const [analysis, setAnalysis] = useState<SampleAnalysisResult>()
  const handwriting = method?.key === 'handwriting_image'
  const backHref = workspace.learnerId
    ? `/profiles/collect?learner=${encodeURIComponent(workspace.learnerId)}`
    : '/profiles/collect'
  const recordsHref = `${backHref}${backHref.includes('?') ? '&' : '?'}sampleRecords=1`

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
            description="请返回采集与交互页，重新选择手写、语音、动作样本或多模态联合采集。"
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
    setAnalysis(undefined)
    const sample = await services.evidence.uploadSample(
      file,
      {
        learnerId: workspace.learnerId,
        kind: method.key,
        guardianConsent: options.guardianConsent,
        ...(handwriting && task.trim()
          ? { handwritingContext: { task: task.trim(), support: support || undefined } }
          : {}),
      },
      options.onProgress,
    )
    const result = await services.evidence.analyzeSample(sample.id)
    workspace.handleChanged()
    if (result.status === 'failed') {
      const message = result.error?.message ?? '这份样本暂时无法评分，请稍后重试。'
      toast({
        tone: 'error',
        title: '样本分析失败',
        description: message,
      })
      // 抛回上传组件：保留文件、展示失败原因，便于直接重试
      throw new Error(message)
    }
    setAnalysis(result)
    toast(sampleAnalysisNotice(result))
    if (handwriting && !result.profileWarning) {
      setTask('')
      setSupport('')
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100svh-7rem)] w-full max-w-page flex-col animate-fade-up">
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col p-5 sm:p-6">
          {handwriting && (
            <div className="mb-4 rounded-tile border border-line bg-warm/40 p-4">
              <p className="text-label font-medium text-ink-800">手写任务记录（可选）</p>
              <p className="mt-1 text-caption text-ink-500">模型根据照片中可核对的任务和作答评分。题目或提示过程未入镜时，可以在这里补充。</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-caption font-medium text-ink-700">
                  任务要求
                  <input
                    value={task}
                    onChange={(event) => setTask(event.target.value)}
                    maxLength={300}
                    placeholder="例如：把图中的物品按形状分类"
                    className="mt-1 h-9 w-full rounded-control border border-line bg-surface px-3 text-body"
                  />
                </label>
                <label className="text-caption font-medium text-ink-700">
                  完成情况
                  <select
                    value={support}
                    disabled={!task.trim()}
                    onChange={(event) => setSupport(event.target.value as HandwritingContext['support'] | '')}
                    className="mt-1 h-9 w-full rounded-control border border-line bg-surface px-3 text-body"
                  >
                    <option value="">未记录</option>
                    {Object.entries(HANDWRITING_SUPPORT).map(([value, item]) => (
                      <option key={value} value={value}>{item.label}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}
          <MediaUpload
            key={method.key}
            fill
            accept={method.accept}
            maxSizeMb={SAMPLE_MAX_MB}
            title="上传文件"
            description={method.uploadHint}
            onUpload={handleUpload}
          />
          <Link to={recordsHref} className="mt-3 w-fit text-caption font-medium text-brand-600">
            查看样本记录
          </Link>
        </div>
      </Card>
      {analysis && <SampleAnalysisResultCard result={analysis} learnerId={workspace.learnerId} />}
    </div>
  )
}
