import { taskStatusLabel } from '@/lib/selectors'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Box,
  CircleX,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  RefreshCw,
  Send,
  Target,
  UserRound,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  AnimatedNumber,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  InfoGrid,
  SectionCard,
} from '@/components/ui'
import { Alert, Badge, PageSkeleton, ProgressBar } from '@/components/ui/feedback'
import {
  SourceTypeBadge,
  TaskStatusBadge,
} from '@/components/domain/StatusBadges'
import { ScenePreview } from '@/components/domain/ScenePreview'
import { ArchiveSceneTaskDialog, canArchiveSceneTask } from '@/components/scenes/ArchiveSceneTaskDialog'
import { Scanning3DStage } from '@/components/domain/Scanning3DStage'
import { PanoramaViewer } from '@/components/domain/PanoramaViewer'
import { previewTextureUrl } from '@/services/http'
import { formatDateTime, relativeTime } from '@/lib/utils'
import type { SceneTaskStatus } from '@/types'
import type { SceneSelection } from '@/types/sceneLibrary'

const pipeline = ['已提交', '排队中', '生成中', '已完成']

export default function TaskDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const {
    tasks,
    learners,
    goals,
    scripts,
    assets,
    services,
    refreshTasks,
    applyTask,
    taskRefreshError,
    settings,
    loading,
    initialized,
  } = useAppData()
  const { toast } = useToast()

  const [retryOpen, setRetryOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [sceneLinks, setSceneLinks] = useState<{ taskId: string; items: SceneSelection[] }>()
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    void services.assets.listTaskSelections(id, controller.signal).then((items) => {
      if (!controller.signal.aborted) setSceneLinks({ taskId: id, items })
    }).catch(() => {
      if (!controller.signal.aborted) setSceneLinks(undefined)
    })
    return () => controller.abort()
  }, [id, services])

  const statusRef = useRef<{ id?: string; status?: SceneTaskStatus }>({})

  const task = tasks.find((item) => item.id === id)

  useEffect(() => {
    if (!task) return
    const previous = statusRef.current
    if (previous.id === task.id && previous.status && previous.status !== task.status) {
      if (task.status === 'succeeded') {
        toast({
          title: '场景生成成功',
          description: '任务结果已返回，并已归入场景资产库。',
        })
      } else if (task.status === 'failed') {
        toast({
          tone: 'error',
          title: '场景生成失败',
          description: task.error?.message ?? '任务未能完成，可查看详情后重新生成。',
        })
      }
    }
    statusRef.current = { id: task.id, status: task.status }
  }, [task, toast])

  if (!task) {
    if (loading || !initialized) {
      return (
        <div className="mx-auto w-full max-w-page animate-fade-in space-y-6">
          <PageSkeleton />
        </div>
      )
    }
    return (
      <EmptyState
        icon={<Box />}
        title="未找到该场景任务"
        description="任务可能已被移除，或链接地址不正确。"
        action={
          <Link to="/scenes/tasks">
            <Button variant="outline">返回任务列表</Button>
          </Link>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  const learner = task.learnerId ? learners.find((item) => item.id === task.learnerId) : undefined
  const goal = task.trainingGoalId ? goals.find((item) => item.id === task.trainingGoalId) : undefined
  const script = task.scriptId ? scripts.find((item) => item.id === task.scriptId) : undefined
  const asset = task.assetId ? assets.find((item) => item.id === task.assetId) : undefined
  const active = ['pending', 'queued', 'generating'].includes(task.status)
  const endedEarly = task.status === 'failed' || task.status === 'cancelled'
  const unavailable = learner?.status === 'archived' || goal?.status === 'archived'
  const canRetry = !unavailable && endedEarly && !task.notice?.code.startsWith('CANCEL_')
  const stageIndex =
    task.status === 'pending'
      ? 0
      : task.status === 'queued'
        ? 1
        : task.status === 'generating'
          ? 2
          : task.status === 'succeeded'
            ? 3
            : -1

  const draftParams = new URLSearchParams({ draft: task.id })
  if (task.learnerId) draftParams.set('learner', task.learnerId)
  if (task.trainingGoalId) draftParams.set('goal', task.trainingGoalId)
  if (task.scriptId) draftParams.set('script', task.scriptId)
  const draftHref = '/scenes/' + task.sourceType + '?' + draftParams
  const missing = task.sourceType === 'image' && !task.imageReferences.length
    ? '补充参考图' : task.sourceType === 'text' && !task.prompt?.trim() ? '继续填写' : ''

  const submitDraft = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      applyTask(await services.tasks.submit(task.id))
      toast({ title: '任务已提交', description: '场景生成服务正在处理，可在本页查看进度。' })
    } catch (cause) {
      toast({ tone: 'error', title: '提交失败', description: errorMessage(cause) })
    } finally {
      setSubmitting(false)
    }
  }

  const retry = async () => {
    setRetrying(true)
    try {
      applyTask(await services.tasks.retry(task.id))
      setRetryOpen(false)
      toast({ title: '任务已重新提交', description: '正在重新生成场景，请稍候。' })
    } catch (cause) {
      toast({ tone: 'error', title: '重新生成失败', description: errorMessage(cause) })
    } finally {
      setRetrying(false)
    }
  }

  const cancel = async () => {
    setCancelling(true)
    try {
      const result = await services.tasks.cancel(task.id)
      applyTask(result)
      setCancelOpen(false)
      toast({ title: taskStatusLabel(result) })
    } catch (cause) {
      toast({ tone: 'error', title: '取消失败', description: errorMessage(cause) })
      void refreshTasks().catch(() => {})
    } finally {
      setCancelling(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title={task.sceneName}
        description={`${task.code} · 创建于 ${relativeTime(task.createdAt)} · ${
          task.sourceType === 'text'
            ? '文本描述'
            : task.sourceType === 'image'
              ? '图像上传'
              : '训练脚本'
        }驱动`}
        breadcrumbs={[
          { label: '3D 场景生成', to: '/scenes' },
          { label: '生成任务', to: '/scenes/tasks' },
          { label: task.code },
        ]}
        meta={
          <>
            <TaskStatusBadge task={task} />
            {settings.apiMode === 'live' && task.status !== 'draft' && (task.isDemo || task.providerMode === 'mock') && (
              <Badge tone="warning">示例场景</Badge>
            )}
          </>
        }
        actions={
          <>
            <Link to="/scenes/tasks">
              <Button variant="outline">返回任务列表</Button>
            </Link>
            {canArchiveSceneTask(task, Boolean(asset)) && (
              <Button variant="outline" onClick={() => setArchiveOpen(true)}>归档任务</Button>
            )}
            {active && (
              <>
                <Button variant="outline" icon={<CircleX />} onClick={() => setCancelOpen(true)}>
                  取消任务
                </Button>
                <Button
                  variant="outline"
                  icon={<RefreshCw />}
                  onClick={() => void refreshTasks().catch((cause) => {
                    toast({ tone: 'error', title: '刷新失败', description: errorMessage(cause) })
                  })}
                >
                  刷新状态
                </Button>
              </>
            )}
            {sceneLinks?.taskId === task.id && (
              <>
                {!unavailable && task.status === 'draft' && <Link className="text-label font-semibold text-brand-700 hover:underline"
                  to={`/scenes/match?taskId=${encodeURIComponent(task.id)}`}>匹配场景</Link>}
                {sceneLinks.items[0] && <Link className="text-label font-semibold text-brand-700 hover:underline"
                  to={`/scenes/match/selections/${encodeURIComponent(sceneLinks.items[0].id)}`}>打开所选场景</Link>}
              </>
            )}
            {task.status === 'draft' && task.sourceType !== 'script' && (
              <Button variant={missing ? 'primary' : 'outline'} disabled={submitting} onClick={() => navigate(draftHref)}>
                {missing || '编辑草稿'}
              </Button>
            )}
            {!unavailable && task.status === 'draft' && !missing && (
              <Button icon={<Send />} onClick={submitDraft} loading={submitting}>提交生成</Button>
            )}
            {canRetry && (
              <Button icon={<RefreshCw />} onClick={() => setRetryOpen(true)}>
                重新生成
              </Button>
            )}
            {task.status === 'succeeded' && (
              <Link to={`/scenes/tasks/${task.id}/result`}>
                <Button icon={<ImageIcon />}>查看结果</Button>
              </Link>
            )}
          </>
        }
      />

      <Card className="overflow-hidden">
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <TaskStatusBadge task={task} />
                <SourceTypeBadge sourceType={task.sourceType} />
                <Badge tone="neutral">{task.sceneConfig.sceneType}</Badge>
              </div>
              <h2 className="mt-3 text-section font-semibold text-ink-900">{task.sceneName}</h2>
              <p className="mt-1 text-label text-ink-400">
                {task.code} · 最近更新 {relativeTime(task.updatedAt)}
              </p>
            </div>
            {!endedEarly && task.status !== 'pending' && task.status !== 'draft' && <div className="rounded-xl border border-line bg-ink-50/50 px-4 py-3">
              <p className="text-caption text-ink-400">当前进度</p>
              <p className="tnum mt-0.5 text-section font-semibold text-ink-900"><AnimatedNumber value={task.progress} />%</p>
            </div>}
          </div>

          {!endedEarly && task.status !== 'pending' && task.status !== 'draft' && <div className="mt-5">
            <ProgressBar
              value={task.progress}
              tone={task.status === 'succeeded' ? 'success' : 'brand'}
              animated={active}
            />
          </div>}

          {!endedEarly && task.status !== 'draft' && <div className="mt-5 grid grid-cols-4 gap-2">
            {pipeline.map((label, index) => {
              const done = task.status === 'succeeded' || index < stageIndex
              const current = index === stageIndex && task.status !== 'succeeded'
              return (
                <div key={label} className="flex items-center gap-2">
                  <span
                    className={
                      done
                          ? 'flex size-6 shrink-0 items-center justify-center rounded-full bg-success-500 text-white'
                          : current
                            ? 'flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-2 ring-brand-500/20'
                            : 'flex size-6 shrink-0 items-center justify-center rounded-full bg-ink-100 text-ink-400'
                    }
                  >
                    {done ? (
                      <CheckCircle2 className="size-3.5" />
                    ) : (
                      <span className="text-caption">{index + 1}</span>
                    )}
                  </span>
                  <span
                    className={
                      done || current
                        ? 'text-caption font-medium text-ink-700'
                        : 'text-caption text-ink-300'
                    }
                  >
                    {label}
                  </span>
                </div>
              )
            })}
          </div>}
        </div>

        {unavailable && (task.status === 'draft' || endedEarly) && (
          <Alert tone="warning" title={learner?.status === 'archived' ? '学员已归档，请先恢复档案' : '目标已归档，请更换目标'} />
        )}
        {task.status === 'failed' && (
          <div className="border-t border-line px-5 py-4 sm:px-6">
            <Alert
              tone="danger"
              title="场景生成失败"
              description={task.error?.message ?? '任务未能完成，请稍后重试。'}
              action={canRetry &&
                <Button size="sm" variant="outline" onClick={() => setRetryOpen(true)}>
                  重新生成
                </Button>
              }
            />
          </div>
        )}
        {task.status === 'succeeded' && (
          <div className="border-t border-line px-5 py-4 sm:px-6">
            <Alert
              tone="success"
              title="场景已生成"
              description="可在结果预览中查看，并已归入场景资产库。"
              action={
                <Link to={`/scenes/tasks/${task.id}/result`}>
                  <Button size="sm" variant="outline">
                    查看结果
                  </Button>
                </Link>
              }
            />
          </div>
        )}
        {(active || task.notice) && (
          <div className="border-t border-line px-5 py-4 sm:px-6">
            <Alert
              tone={taskRefreshError || task.notice?.code === 'CANCEL_UNCONFIRMED' || (active && task.notice) ? 'warning' : 'info'}
              title={taskRefreshError ? '暂时无法刷新任务状态' : task.status === 'cancelled' ? '取消进度' : '生成状态'}
              description={taskRefreshError
                ? `${taskRefreshError}。页面将自动重试，当前显示的是上次获取的状态。`
                : task.notice?.message ?? (task.status === 'pending'
                  ? '正在准备任务并等待生成服务接单。'
                  : task.status === 'queued' ? '生成服务已接单，正在等待计算资源。' : '生成服务正在处理场景。')}
            />
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        <div className="space-y-5 lg:col-span-2">
          <SectionCard title="输入内容" description="提交至场景生成服务的业务输入与配置。">
            <div>
              <p className="text-caption text-ink-400">场景用途</p>
              <p className="mt-1 text-label text-ink-700">{task.scenePurpose || '未填写'}</p>
            </div>
            {task.sourceType !== 'script' && (
              <div className="mt-4">
                <p className="text-caption text-ink-400">场景文字描述</p>
                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-ink-50/70 px-3.5 py-3 text-label leading-6 text-ink-600">
                  {task.prompt || '未填写场景描述'}
                </p>
              </div>
            )}

            <div className="mt-5 grid gap-x-8 gap-y-4 border-t border-line pt-4 sm:grid-cols-2">
              {[
                ['场景类型', task.sceneConfig.sceneType],
                ['场景主题', task.sceneConfig.theme || '—'],
                ['复杂程度', task.sceneConfig.complexity],
                ['角色需求', task.sceneConfig.characters || '—'],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-caption text-ink-400">{label}</p>
                  <p className="mt-0.5 text-label leading-5 text-ink-700">{value}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-3">
              {[
                ['视觉风格', task.sceneConfig.visualStyle, 'neutral'],
                ['感官与环境偏好', task.sceneConfig.sensoryPrefs, 'neutral'],
                ['关键环境元素', task.sceneConfig.keyElements, 'brand'],
                ['需要避免', task.sceneConfig.avoidElements, 'warning'],
              ].map(([label, values, tone]) => (
                <div key={String(label)}>
                  <p className="text-caption text-ink-400">{label}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {(values as string[]).length ? (
                      (values as string[]).map((item) => (
                        <Badge
                          key={item}
                          tone={tone as 'neutral' | 'brand' | 'warning'}
                        >
                          {item}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-caption text-ink-300">未设置</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {task.imageReferences.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="text-caption text-ink-400">图像引用</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {task.imageReferences.map((reference) => (
                    <div
                      key={reference.id}
                      className="flex items-center gap-2.5 rounded-lg border border-line p-2.5"
                    >
                      {reference.previewUrl ? (
                        <img
                          src={reference.previewUrl}
                          alt={reference.name}
                          className="size-12 shrink-0 rounded-md object-cover"
                        />
                      ) : (
                        <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-ink-50 text-ink-400">
                          <ImageIcon className="size-4" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-caption text-ink-700">{reference.name}</p>
                        <p className="text-caption text-ink-400">
                          {(reference.size / 1024).toFixed(0)} KB · {reference.type}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="生成结果"
            description="场景生成结果与关联资源。"
            contentClassName="p-5 sm:p-6"
          >
            {task.status === 'succeeded' && task.result ? (
              <div>
                {task.result.previewUrl ? (
                  <PanoramaViewer
                    src={previewTextureUrl(task.result.previewUrl) ?? task.result.previewUrl}
                    alt={task.sceneName}
                    className="aspect-[2/1] w-full rounded-xl"
                  />
                ) : (
                  <ScenePreview
                    seed={task.result.previewSeed}
                    sceneType={task.sceneConfig.sceneType}
                    colorKey={task.id}
                    className="aspect-[16/9] w-full rounded-xl"
                  />
                )}
                {!task.isDemo && (task.result.sceneUrl || task.result.modelUrl) && (
                  <div className="mt-3 flex flex-wrap gap-3 text-caption">
                    {task.result.sceneUrl && (
                      <a
                        href={task.result.sceneUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-brand-600 underline"
                      >
                        打开场景
                      </a>
                    )}
                    {task.result.modelUrl && (
                      <a
                        href={task.result.modelUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-brand-600 underline"
                      >
                        打开模型文件
                      </a>
                    )}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2 text-caption text-ink-400">
                    <span>分辨率 {task.result.resolution}</span>
                    <span>· {formatDateTime(task.completedAt)}</span>
                  </div>
                  <div className="flex gap-2">
                    {task.assetId && (
                      <Link to={`/assets/${task.assetId}`}>
                        <Button size="sm" variant="outline">
                          查看场景资产
                        </Button>
                      </Link>
                    )}
                    <Link to={`/scenes/tasks/${task.id}/result`}>
                      <Button size="sm">结果预览</Button>
                    </Link>
                  </div>
                </div>
                <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-caption leading-5 text-ink-400">
                  {task.result.notes}
                </p>
              </div>
            ) : endedEarly ? (
              <EmptyState icon={<Box />} title="暂无生成结果" />
            ) : task.status === 'pending' ? (
              <EmptyState icon={<Box />} title="正在等待生成服务接单" />
            ) : task.status === 'draft' ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-ink-50/40 px-6 py-10 text-center">
                <Box className="size-6 text-ink-300" />
                <p className="mt-3 text-body font-medium text-ink-700">任务尚未提交</p>
                <p className="mt-1 text-label text-ink-400">提交后才会开始生成场景。</p>
              </div>
            ) : (
              <Scanning3DStage
                progress={task.progress}
                title={task.sceneName}
                subtitle={
                  task.status === 'queued'
                    ? '已接单，正在等待计算资源。'
                    : '等待生成服务返回场景结果。'
                }
              />
            )}
          </SectionCard>
        </div>

        <div className="space-y-5 lg:sticky lg:top-24">
          <SectionCard title="关联对象" contentClassName="p-0">
            {[
              {
                label: '关联学员',
                value: learner ? `${learner.name}（${learner.code}）` : '未关联',
                to: learner ? `/learners/${learner.id}` : undefined,
                icon: UserRound,
              },
              {
                label: '训练目标',
                value: goal?.title ?? '未关联',
                to: goal ? `/goals?learner=${goal.learnerId}` : undefined,
                icon: Target,
              },
              {
                label: '训练脚本',
                value: script?.name ?? '未关联',
                to: script ? `/scripts/${script.id}` : undefined,
                icon: FileText,
              },
              {
                label: '场景资产',
                value: asset?.name ?? '尚未生成',
                to: asset ? `/assets/${asset.id}` : undefined,
                icon: ImageIcon,
              },
            ].map((item) => {
              const Icon = item.icon
              const content = (
                <>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-500">
                    <Icon className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-caption text-ink-400">{item.label}</span>
                    <span className="block truncate text-label text-ink-700">{item.value}</span>
                  </span>
                </>
              )
              return item.to ? (
                <Link
                  key={item.label}
                  to={item.to}
                  className="flex items-center gap-2.5 border-b border-line/70 px-5 py-3 transition last:border-0 hover:bg-ink-50/60"
                >
                  {content}
                </Link>
              ) : (
                <div
                  key={item.label}
                  className="flex items-center gap-2.5 border-b border-line/70 px-5 py-3 last:border-0"
                >
                  {content}
                </div>
              )
            })}
          </SectionCard>

          <SectionCard title="任务时间线">
            <InfoGrid
              columns={2}
              items={[
                { label: '创建时间', value: formatDateTime(task.createdAt) },
                {
                  label: '提交时间',
                  value: task.submittedAt ? formatDateTime(task.submittedAt) : '尚未提交',
                },
                {
                  label: '完成时间',
                  value: task.completedAt ? formatDateTime(task.completedAt) : '—',
                },
                { label: '最近更新', value: formatDateTime(task.updatedAt) },
              ]}
            />
          </SectionCard>

        </div>
      </div>

      <ArchiveSceneTaskDialog
        task={archiveOpen ? task : null}
        onClose={() => setArchiveOpen(false)}
        onArchived={() => navigate('/scenes/tasks', { replace: true })}
      />
      <ConfirmDialog
        open={retryOpen}
        title="重新提交任务"
        description="将开启一次新的场景生成。"
        confirmLabel="重新生成"
        onConfirm={retry}
        onClose={() => setRetryOpen(false)}
        loading={retrying}
      />
      <ConfirmDialog
        open={cancelOpen}
        title="取消场景任务"
        description="取消后，本次生成结果将不再保存到场景资产库。"
        confirmLabel="取消任务"
        cancelLabel="继续等待"
        tone="danger"
        onConfirm={cancel}
        onClose={() => { if (!cancelling) setCancelOpen(false) }}
        loading={cancelling}
      />
    </div>
  )
}
