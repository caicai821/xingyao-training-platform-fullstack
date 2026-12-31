import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Box,
  CheckCircle2,
  Copy,
  FileText,
  Image as ImageIcon,
  ListChecks,
  Play,
  Target,
  UserRound,
} from 'lucide-react'
import { trainingAction } from '@/lib/selectors'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Button,
  Card,
  EmptyState,
  InfoGrid,
  SectionCard,
} from '@/components/ui'
import { Badge, PageSkeleton } from '@/components/ui/feedback'
import { SourceTypeBadge, TaskStatusBadge } from '@/components/domain/StatusBadges'
import { PanoramaViewer } from '@/components/domain/PanoramaViewer'
import { getProjectionSource, projectionUrl } from '@/components/scenes/sceneProjection'
import { ScenePreview } from '@/components/domain/ScenePreview'
import { PhotorealStage } from '@/components/training/PhotorealStage'
import { previewTextureUrl } from '@/services/http'
import { formatDateTime, relativeTime } from '@/lib/utils'

export default function TaskResultPage() {
  const { id } = useParams()
  const { tasks, learners, goals, scripts, assets, loading, initialized, settings } = useAppData()
  const { toast } = useToast()

  const task = tasks.find((item) => item.id === id)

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

  if (task.status !== 'succeeded' || !task.result) {
    return (
      <EmptyState
        icon={<ImageIcon />}
        title="结果尚未生成"
        description="当前任务还没有可预览的生成结果，请先查看任务状态。"
        action={
          <Link to={`/scenes/tasks/${task.id}`}>
            <Button variant="outline">返回任务详情</Button>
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

  const activeScript = scripts.find(row => row.id === asset?.scriptId)
  const owner = learners.find(row => row.id === (asset?.learnerId ?? activeScript?.learnerId))
  const action = asset && trainingAction(asset, activeScript, owner, task)
  const previewReference =
    task.result.previewUrl ?? task.result.sceneUrl ?? `scene://preview/${task.id}`

  const copyReference = async () => {
    try {
      await navigator.clipboard.writeText(previewReference)
      toast({ title: '结果引用已复制', description: previewReference })
    } catch {
      toast({ tone: 'error', title: '复制失败', description: '浏览器未授予剪贴板权限。' })
    }
  }

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title={task.sceneName}
        description={`${task.code} · 生成完成于 ${relativeTime(task.completedAt)}`}
        breadcrumbs={[
          { label: '3D 场景生成', to: '/scenes' },
          { label: '生成任务', to: '/scenes/tasks' },
          { label: task.code, to: `/scenes/tasks/${task.id}` },
          { label: '结果预览' },
        ]}
        meta={
          <>
            <TaskStatusBadge task={task} />
            {settings.apiMode === 'live' && (task.isDemo || task.providerMode === 'mock') && <Badge tone="warning">示例场景</Badge>}
            <SourceTypeBadge sourceType={task.sourceType} />
          </>
        }
        actions={
          <>
            {getProjectionSource(asset, task) && (
              <Link to={projectionUrl('task', task.id)}>
                <Button variant="outline">三面墙试投</Button>
              </Link>
            )}
            {getProjectionSource(asset, task, 'walk') && (
              <Link to={projectionUrl('task', task.id, 'walk')}>
                <Button variant="outline">三面墙漫游</Button>
              </Link>
            )}
            <Link to={`/scenes/tasks/${task.id}`}>
              <Button variant="outline" icon={<ArrowLeft />}>
                返回任务详情
              </Button>
            </Link>
            {task.assetId && (
              <Link to={`/assets/${task.assetId}`}>
                <Button icon={<ImageIcon />}>查看场景资产</Button>
              </Link>
            )}
            {asset && action !== 'preview' && action !== 'roam' && (action === 'record' || action === 'demo' ? (
              <Link to={`/training/asset/${asset.id}`}>
                <Button icon={<Play />}>{action === 'demo' ? '开始演示' : '开始记录训练'}</Button>
              </Link>
            ) : (
              <Link to={`/assets/${asset.id}`}>
                <Button variant="outline" icon={<ListChecks />}>
                  {action === 'observe' ? '查看观察计划' : '编排为训练场景'}
                </Button>
              </Link>
            ))}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-5">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-success-50 text-success-600">
                  <CheckCircle2 className="size-4" />
                </span>
                <p className="text-label font-medium text-ink-800">场景结果预览</p>
              </div>
              <Badge tone="success">生成完成</Badge>
            </div>
            {asset?.representation === '3dgs' && (asset.sceneFileUrl ?? task.result.sceneFileUrl) ? (
              <div className="relative aspect-[2/1] w-full overflow-hidden bg-ink-950">
                <PhotorealStage
                  representation="3dgs"
                  environmentUrl={(asset.sceneFileUrl ?? task.result.sceneFileUrl) as string}
                  anchor={asset.planJson?.anchors?.[0]}
                  reducedMotion
                  quality="preview"
                  sceneRotation={asset.planJson?.sceneRotation}
                  scenePivot={asset.planJson?.scenePivot}
                  className="h-full w-full"
                />
                <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-ink-950/70 px-2.5 py-1 text-[11px] text-white/75 backdrop-blur">
                  3DGS 场景预览
                </span>
                <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-ink-950/60 px-2.5 py-1 text-[10px] text-white/50 backdrop-blur">
                  拖动可查看四周
                </span>
              </div>
            ) : task.result.panoramaUrl || task.result.previewUrl ? (
              <PanoramaViewer
                src={previewTextureUrl(task.result.panoramaUrl ?? task.result.previewUrl) ?? ''}
                alt={task.sceneName}
                className="aspect-[2/1] w-full"
              />
            ) : (
              <ScenePreview
                seed={task.result.previewSeed}
                sceneType={task.sceneConfig.sceneType}
                colorKey={task.id}
                className="aspect-[16/10] w-full"
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-400">
                <span>分辨率 {task.result.resolution}</span>
                <span>生成于 {formatDateTime(task.completedAt)}</span>
                <span>来源 {task.sourceType === 'script' ? '训练脚本' : task.sourceType === 'image' ? '图像上传' : '文本描述'}</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                icon={<Copy />}
                onClick={copyReference}
              >
                复制结果引用
              </Button>
            </div>
          </Card>

          <SectionCard title="输入内容摘要" description="生成该场景时提交的主要描述与配置。">
            {task.sourceType !== 'script' && (
              <div>
                <p className="text-caption text-ink-400">场景描述</p>
                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-ink-50/70 p-3 text-label leading-6 text-ink-600">
                  {task.prompt}
                </p>
              </div>
            )}
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-4">
              {[...task.sceneConfig.visualStyle, ...task.sceneConfig.keyElements].map((item) => (
                <Badge key={item} tone="neutral">
                  {item}
                </Badge>
              ))}
              {task.sceneConfig.avoidElements.map((item) => (
                <Badge key={item} tone="warning">
                  避免：{item}
                </Badge>
              ))}
            </div>
          </SectionCard>
        </div>

        <div className="space-y-5">
          <SectionCard title="结果信息">
            <InfoGrid
              columns={2}
              items={[
                { label: '任务编号', value: task.code },
                { label: '结果分辨率', value: task.result.resolution },
                { label: '创建时间', value: formatDateTime(task.createdAt) },
                { label: '完成时间', value: formatDateTime(task.completedAt) },
                {
                  label: '场景资产',
                  value: asset ? (
                    <Link
                      to={`/assets/${asset.id}`}
                      className="font-medium text-brand-600 hover:text-brand-700"
                    >
                      {asset.name}
                    </Link>
                  ) : (
                    '尚未归入资产库'
                  ),
                },
                { label: '结果来源', value: '场景生成服务' },
              ]}
            />
          </SectionCard>

          <SectionCard title="关联记录" contentClassName="p-0">
            {[
              {
                label: '关联学员',
                value: learner?.name ?? '未关联',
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
                  className="flex items-center gap-2.5 border-b border-line/70 p-5 transition last:border-0 hover:bg-ink-50/60"
                >
                  {content}
                </Link>
              ) : (
                <div
                  key={item.label}
                  className="flex items-center gap-2.5 border-b border-line/70 p-5 last:border-0"
                >
                  {content}
                </div>
              )
            })}
          </SectionCard>

          <Card className="p-5">
            <p className="text-label font-medium text-ink-700">结果引用</p>
            <div className="mt-2 space-y-1.5 rounded-card border border-line bg-warm p-3 font-mono text-[11px] leading-[18px] text-ink-600">
              <p className="break-all">
                <span className="text-ink-400">taskId: </span>
                {task.code}
              </p>
              <p className="break-all">
                <span className="text-ink-400">preview: </span>
                {previewReference}
              </p>
              <p className="break-all">
                <span className="text-ink-400">modelUrl: </span>
                {task.result.modelUrl ? (
                  <a
                    href={task.result.modelUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand-700 underline"
                  >
                    {task.result.modelUrl}
                  </a>
                ) : (
                  'null'
                )}
              </p>
              <p className="break-all">
                <span className="text-ink-400">sceneUrl: </span>
                {task.result.sceneUrl ? (
                  <a
                    href={task.result.sceneUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand-700 underline"
                  >
                    {task.result.sceneUrl}
                  </a>
                ) : (
                  'null'
                )}
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
