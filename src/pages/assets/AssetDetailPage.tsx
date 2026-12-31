import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Box,
  Image as ImageIcon,
  ListChecks,
  Maximize,
  Minimize,
  Pencil,
  Play,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
import { SceneLibraryAdminPanel } from '@/components/scenes/SceneLibraryAdminPanel'
import { getProjectionSource, projectionUrl } from '@/components/scenes/sceneProjection'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  InfoGrid,
  Input,
  Modal,
  SectionCard,
  Select,
  TagInput,
  Textarea,
} from '@/components/ui'
import { Badge, PageSkeleton } from '@/components/ui/feedback'
import { SourceTypeBadge } from '@/components/domain/StatusBadges'
import { AssociationTrail } from '@/components/domain/WorkflowChain'
import { PanoramaViewer } from '@/components/domain/PanoramaViewer'
import { ScenePreview } from '@/components/domain/ScenePreview'
import { AnchorCalibrator } from '@/components/training/AnchorCalibrator'
import { PhotorealStage, type PhotorealStageControls } from '@/components/training/PhotorealStage'
import { compileObservationPlan, compileTrainingPlan } from '@/training/compilePlan'
import { compileClassroomRequestHelpPlan } from '@/training/plans/classroom-request-help'
import { executableScript, trainingAction, latestProfileFor } from '@/lib/selectors'
import { previewTextureUrl } from '@/services/http'
import { formatDateTime, relativeTime } from '@/lib/utils'
import type { SceneAsset } from '@/types'
import type { SceneTrainingPlan } from '@/types/training'

interface EditForm {
  name: string
  description: string
  tags: string[]
  note: string
}

export default function AssetDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { assets, tasks, learners, goals, scripts, profiles, services, refreshAll, removeAsset, loading, initialized, settings } =
    useAppData()
  const { toast } = useToast()
  const { user } = useAuth()
  const [linkLearner, setLinkLearner] = useState('')
  const [linkScript, setLinkScript] = useState('')
  const [editOpen, setEditOpen] = useState(false)
  const [confirmLink, setConfirmLink] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [editForm, setEditForm] = useState<EditForm | null>(null)
  const [saving, setSaving] = useState(false)
  const [calibratorOpen, setCalibratorOpen] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [savingPlan, setSavingPlan] = useState(false)
  const [angleOpen, setAngleOpen] = useState(false)
  const [angle, setAngle] = useState<[number, number, number] | null>(null)
  const [savingAngle, setSavingAngle] = useState(false)
  const [sceneFullscreen, setSceneFullscreen] = useState(false)
  const sceneSurface = useRef<HTMLDivElement>(null)
  const sceneControls = useRef<PhotorealStageControls>(null)
  const fullscreenTrigger = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = sceneSurface.current !== null && document.fullscreenElement === sceneSurface.current
      setSceneFullscreen(active)
      if (!active) {
        fullscreenTrigger.current?.focus({ preventScroll: true })
        fullscreenTrigger.current = null
      }
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  const onSceneReady = useCallback((ready: boolean) => {
    if (ready && document.fullscreenElement === sceneSurface.current) sceneControls.current?.focus()
  }, [])

  const openFullscreen = async (trigger: HTMLButtonElement, fromStart = false) => {
    const surface = sceneSurface.current
    if (!surface) return
    if (!document.fullscreenEnabled) {
      toast({ tone: 'error', title: '当前浏览器无法进入全屏' })
      return
    }
    fullscreenTrigger.current = trigger
    try {
      await surface.requestFullscreen()
      if (fromStart) sceneControls.current?.resetView()
      sceneControls.current?.focus()
    } catch {
      fullscreenTrigger.current = null
      toast({ tone: 'error', title: '无法进入全屏，请重试' })
    }
  }

  const closeFullscreen = async () => {
    if (document.fullscreenElement !== sceneSurface.current) return
    try {
      await document.exitFullscreen()
    } catch {
      toast({ tone: 'error', title: '无法退出全屏，请按 Esc' })
    }
  }

  const asset = assets.find((item) => item.id === id)

  if (!asset) {
    if (loading || !initialized) {
      return (
        <div className="mx-auto w-full max-w-page animate-fade-in space-y-6">
          <PageSkeleton />
        </div>
      )
    }
    return (
      <EmptyState
        icon={<ImageIcon />}
        title="未找到该场景资产"
        description="资产可能已被移除，或链接地址不正确。"
        action={
          <Link to="/assets">
            <Button variant="outline">返回场景资产库</Button>
          </Link>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  const task = tasks.find((item) => item.id === asset.taskId)
  const goal = asset.trainingGoalId
    ? goals.find((item) => item.id === asset.trainingGoalId)
    : undefined
  const script = asset.scriptId ? scripts.find((item) => item.id === asset.scriptId) : undefined
  const learner = learners.find(item => item.id === (asset.learnerId ?? script?.learnerId))
  const linkOwner = asset.learnerId ?? linkLearner
  const choices = scripts.filter(item => item.learnerId === linkOwner && executableScript(item) &&
    (!asset.trainingGoalId || asset.trainingGoalId === item.goalId))
  const selected = choices.find(item => item.id === linkScript)
  const action = trainingAction(asset, script, learner, task)
  const observation = action === 'observe'
  const profile = learner ? latestProfileFor(profiles, learner.id) : undefined

  const startEdit = (target: SceneAsset) => {
    setEditForm({
      name: target.name,
      description: target.description,
      tags: [...target.tags],
      note: target.note,
    })
    setEditOpen(true)
  }

  const saveEdit = async () => {
    if (!editForm) return
    if (!editForm.name.trim()) {
      toast({ tone: 'error', title: '请填写资产名称' })
      return
    }
    setSaving(true)
    try {
      await services.assets.update(asset.id, {
        name: editForm.name.trim(),
        description: editForm.description.trim(),
        tags: editForm.tags,
        note: editForm.note,
      })
      await refreshAll(true)
      setEditOpen(false)
      setEditForm(null)
      toast({ title: '场景资产信息已更新' })
    } catch (cause) {
      toast({ tone: 'error', title: '保存失败', description: errorMessage(cause) })
    } finally {
      setSaving(false)
    }
  }

  const generateDraft = async () => {
    setDrafting(true)
    try {
      const plan = script && !observation
        ? /课堂|教室/.test(asset.sceneType)
          ? compileClassroomRequestHelpPlan(script)
          : compileTrainingPlan({ script })
        : compileObservationPlan(asset.sceneType)
      await services.assets.update(asset.id, {
        planJson: plan,
        representation: asset.representation ?? 'panorama',
      })
      await refreshAll(true)
      setCalibratorOpen(true)
      toast({
        title: observation ? '观察计划草稿已生成' : '训练计划草稿已生成',
      })
    } catch (cause) {
      toast({ tone: 'error', title: '生成草稿失败', description: errorMessage(cause) })
    } finally {
      setDrafting(false)
    }
  }

  const openOrchestration = () => {
    if (asset.planJson) {
      setCalibratorOpen(true)
      return
    }
    void generateDraft()
  }

  const savePlan = async (plan: SceneTrainingPlan) => {
    setSavingPlan(true)
    try {
      await services.assets.update(asset.id, {
        planJson: plan,
        representation: asset.representation ?? 'panorama',
      })
      await refreshAll(true)
      setCalibratorOpen(false)
      const ready = trainingAction({ ...asset, planJson: plan }, script, learner, task)
      toast({ title: ready === 'record' || ready === 'demo' ? '训练编排已保存' : '观察计划已保存' })
    } catch (cause) {
      toast({ tone: 'error', title: '保存编排失败', description: errorMessage(cause) })
    } finally {
      setSavingPlan(false)
    }
  }

  const openAngleEditor = () => {
    setAngle(asset.planJson?.sceneRotation ?? [90, 0, 0])
    setAngleOpen(true)
  }

  const saveAngle = async () => {
    if (!angle || !asset.planJson) return
    setSavingAngle(true)
    try {
      const pivot =
        asset.planJson.scenePivot ?? ([0, 0, 0] as [number, number, number])
      await services.assets.update(asset.id, {
        planJson: {
          ...asset.planJson,
          sceneRotation: angle,
          scenePivot: pivot,
        },
        representation: asset.representation ?? '3dgs',
      })
      await refreshAll(true)
      setAngleOpen(false)
      setAngle(null)
      toast({
        title: '场景角度已保存',
        description: '预览和训练都会使用保存后的角度。',
      })
    } catch (cause) {
      toast({ tone: 'error', title: '保存角度失败', description: errorMessage(cause) })
    } finally {
      setSavingAngle(false)
    }
  }

  const roamPreview = task?.result?.roamPreview
  const canFullscreen = Boolean(roamPreview && asset.representation === '3dgs' && asset.sceneFileUrl)
  const sceneOnly = action === 'roam' || action === 'preview'
  const trainingReady = action === 'record' || action === 'demo'
  const trainingLabel = action === 'demo' ? '开始演示' : '开始记录训练'
  const linkTraining = async () => {
    if (!selected || saving) return
    setSaving(true)
    try {
      const plan = compileTrainingPlan({ script: selected })
      await services.assets.update(asset.id, {
        scriptId: selected.id, learnerId: selected.learnerId, scriptVersion: selected.version,
        planJson: { ...plan, sceneRotation: asset.planJson?.sceneRotation, scenePivot: asset.planJson?.scenePivot },
      })
      await refreshAll(true)
      setConfirmLink(false)
      setCalibratorOpen(true)
      toast({ title: '已关联训练脚本，请核对训练步骤和视角' })
    } catch (cause) {
      toast({ tone: 'error', title: '关联失败', description: errorMessage(cause) })
    } finally { setSaving(false) }
  }
  const sourceBadge = roamPreview
    ? <Badge tone="neutral">本地导入</Badge>
    : <SourceTypeBadge sourceType={asset.sourceType} />

  async function archive() {
    if (!asset || archiving) return
    setArchiving(true)
    try {
      await services.assets.archive(asset.id)
      removeAsset(asset.id)
      toast({ title: '场景资产已归档' })
      navigate('/assets', { replace: true })
    } catch (cause) {
      toast({ tone: 'error', title: '归档场景失败', description: errorMessage(cause) })
    } finally {
      setArchiving(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <ConfirmDialog
        open={confirmLink && !!selected}
        title="替换现有观察计划？"
        description={'将按「' + selected?.name + '」重新编排，原观察步骤和标记点会被覆盖，场景角度将保留。'}
        confirmLabel="关联并替换"
        tone="danger"
        loading={saving}
        onConfirm={() => void linkTraining()}
        onClose={() => { if (!saving) setConfirmLink(false) }}
      />
      <ConfirmDialog
        open={archiveOpen}
        title="归档场景资产"
        description={`「${asset.name}」将从资产库移至已归档。模型文件和生成记录会保留。`}
        confirmLabel="确认归档"
        tone="danger"
        loading={archiving}
        onConfirm={() => void archive()}
        onClose={() => { if (!archiving) setArchiveOpen(false) }}
      />
      <PageHeader
        title={asset.name}
        description={`${asset.sceneType} · ${roamPreview ? '导入于' : '生成于'} ${relativeTime(asset.createdAt)}`}
        breadcrumbs={[
          { label: '场景资产库', to: '/assets' },
          { label: asset.name },
        ]}
        meta={
          <>
            <Badge tone="success">{roamPreview ? '可预览' : '已生成'}</Badge>
            {sourceBadge}
            {settings.apiMode === 'live' && asset.isDemo && <Badge tone="warning">示例场景</Badge>}
          </>
        }
        actions={
          <>
            {getProjectionSource(asset, task) && (
              <Link to={projectionUrl('asset', asset.id)}>
                <Button variant="outline">三面墙投影</Button>
              </Link>
            )}
            {getProjectionSource(asset, task, 'walk') && (
              <Link to={projectionUrl('asset', asset.id, 'walk')}>
                <Button variant="outline">三面墙漫游</Button>
              </Link>
            )}
            <Link to="/assets">
              <Button variant="outline">返回资产库</Button>
            </Link>
            <Button variant="outline" onClick={() => setArchiveOpen(true)}>归档资产</Button>
            {task && !roamPreview && (
              <Link to={`/scenes/tasks/${task.id}`}>
                <Button variant="outline" icon={<Box />}>
                  查看生成任务
                </Button>
              </Link>
            )}
            {trainingReady && (
              <Link to={`/training/asset/${asset.id}`}>
                <Button icon={<Play />}>{trainingLabel}</Button>
              </Link>
            )}
            {canFullscreen && (
              <Button icon={<Play />} onClick={(event) => void openFullscreen(event.currentTarget, true)}>
                全屏漫游
              </Button>
            )}
            {!sceneOnly && (
              <Button
                variant="outline"
                icon={<ListChecks />}
                onClick={openOrchestration}
                loading={drafting}
              >
                {observation ? '编排观察计划' : asset.planJson ? '编辑训练编排' : '编排为训练场景'}
              </Button>
            )}
            <Button variant={canFullscreen ? 'outline' : undefined} icon={<Pencil />} onClick={() => startEdit(asset)}>
              编辑信息
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        <div className="space-y-5 lg:col-span-2">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
              <p className="text-label font-medium text-ink-800">场景预览</p>
              {canFullscreen ? (
                <Button variant="outline" size="sm" icon={<Maximize />} onClick={(event) => void openFullscreen(event.currentTarget)}>
                  全屏观看
                </Button>
              ) : <Badge tone="success">场景结果</Badge>}
            </div>
            {asset.representation === '3dgs' && asset.sceneFileUrl ? (
              <div ref={sceneSurface} className="relative aspect-[2/1] w-full overflow-hidden bg-ink-950 [&:fullscreen]:h-full [&:fullscreen]:aspect-auto">
                <PhotorealStage
                  key={asset.id}
                  representation="3dgs"
                  environmentUrl={asset.sceneFileUrl}
                  anchor={roamPreview?.anchor ?? asset.planJson?.anchors?.[0]}
                  browseMode={Boolean(roamPreview)}
                  walkSpeed={roamPreview?.speed}
                  controlsRef={canFullscreen ? sceneControls : undefined}
                  onReady={canFullscreen ? onSceneReady : undefined}
                  reducedMotion
                  quality="preview"
                  sceneRotation={roamPreview?.sceneRotation ?? angle ?? asset.planJson?.sceneRotation}
                  scenePivot={asset.planJson?.scenePivot}
                  className="h-full w-full"
                />
                {sceneFullscreen && (
                  <button
                    type="button"
                    onClick={() => void closeFullscreen()}
                    className="absolute bottom-4 left-4 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-ink-950/75 px-3 py-1.5 text-caption text-white transition hover:bg-ink-950"
                  >
                    <Minimize className="size-3.5" aria-hidden="true" />
                    退出全屏
                  </button>
                )}
                {!roamPreview && (
                  <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-ink-950/70 px-2.5 py-1 text-[11px] text-white/75 backdrop-blur">
                    3DGS 场景预览
                  </span>
                )}
                {!roamPreview && !angleOpen && (
                  <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-ink-950/60 px-2.5 py-1 text-[10px] text-white/50 backdrop-blur">
                    拖动可查看四周 · 双击复位
                  </span>
                )}
                {trainingReady && (
                  <Link
                    to={`/training/asset/${asset.id}`}
                    className="absolute right-3 top-3 rounded-full bg-white/90 px-3 py-1.5 text-[11px] font-medium text-ink-800 shadow-sm backdrop-blur transition hover:bg-white"
                  >
                    {trainingLabel}
                  </Link>
                )}
                {!roamPreview && !angleOpen && (
                  <button
                    type="button"
                    onClick={openAngleEditor}
                    className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-ink-950/70 px-3 py-1.5 text-[11px] text-white/80 backdrop-blur transition hover:bg-ink-950/85 hover:text-white"
                  >
                    <SlidersHorizontal className="size-3.5" />
                    调整角度
                  </button>
                )}

                {!roamPreview && angleOpen && angle && (
                  <div className="absolute inset-x-3 bottom-3 z-20 rounded-xl border border-white/15 bg-ink-950/88 p-3 text-white shadow-2xl backdrop-blur-md">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-medium text-white/85">场景角度</p>
                        <p className="text-[10px] text-white/40">
                          拖动滑杆实时预览，保存后训练同步
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAngleOpen(false)
                          setAngle(null)
                        }}
                        className="flex size-6 items-center justify-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-white"
                        aria-label="关闭角度调整"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>

                    <div className="mt-2 space-y-1.5">
                      {(['X', 'Y', 'Z'] as const).map((axis, index) => (
                        <label key={axis} className="flex items-center gap-2 text-[10px]">
                          <span className="w-3 text-white/50">{axis}</span>
                          <input
                            type="range"
                            min={0}
                            max={360}
                            step={1}
                            value={angle[index]}
                            onChange={(event) => {
                              const next = [...angle] as [number, number, number]
                              next[index] = Number(event.target.value)
                              setAngle(next)
                            }}
                            className="h-1 flex-1 cursor-pointer accent-white"
                          />
                          <span className="tnum w-9 text-right text-white/75">
                            {angle[index]}°
                          </span>
                        </label>
                      ))}
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setAngle([(angle[0] + 180) % 360, angle[1], angle[2]])
                        }
                        className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] text-white/75 transition hover:bg-white/15 hover:text-white"
                      >
                        翻转 180°
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAngle(asset.planJson?.sceneRotation ?? [90, 0, 0])
                        }
                        className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] text-white/75 transition hover:bg-white/15 hover:text-white"
                      >
                        还原已保存
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveAngle()}
                        disabled={savingAngle}
                        className="ml-auto inline-flex items-center gap-1 rounded-full bg-brand-500 px-3 py-1 text-[10px] font-medium text-white transition hover:bg-brand-400 disabled:opacity-50"
                      >
                        <Save className="size-3" />
                        {savingAngle ? '保存中…' : '保存角度'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : task?.result?.panoramaUrl || asset.previewUrl ? (
              <PanoramaViewer
                src={previewTextureUrl(task?.result?.panoramaUrl ?? asset.previewUrl) ?? ''}
                alt={asset.name}
                className="aspect-[2/1] w-full"
              />
            ) : (
              <ScenePreview
                seed={asset.previewSeed}
                sceneType={asset.sceneType}
                colorKey={asset.taskId}
                className="aspect-[16/10] w-full"
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3.5 text-caption text-ink-400">
              {roamPreview
                ? <span>导入时间 {formatDateTime(asset.createdAt)}</span>
                : <span>关联任务 {task?.code ?? '—'}</span>}
              {asset.sceneUrl ? (
                <a
                  href={asset.sceneUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-brand-600 underline"
                >
                  打开场景
                </a>
              ) : asset.sceneFileUrl ? (
                <a
                  href={roamPreview ? `${asset.sceneFileUrl}?download=1` : asset.sceneFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-brand-600 underline"
                >
                  {roamPreview ? '下载 SPZ' : '打开模型文件'}
                </a>
              ) : null}
              {!roamPreview && <span>生成时间 {formatDateTime(asset.createdAt)}</span>}
            </div>
          </Card>

          <SectionCard title="资产说明" description={roamPreview ? undefined : '用于场景库检索与训练情境说明。'}>
            <p className="text-label leading-7 text-ink-600">{asset.description}</p>
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-4">
              {asset.tags.map((tag) => (
                <Badge key={tag} tone="neutral">
                  {tag}
                </Badge>
              ))}
            </div>
            {asset.note && (
              <p className="mt-4 rounded-lg bg-ink-50 px-3.5 py-3 text-caption leading-5 text-ink-500">
                备注：{asset.note}
              </p>
            )}
          </SectionCard>

          {!sceneOnly && (
            <SectionCard
              title={observation ? '仅供观察' : '训练编排'}
              actions={
                <Badge tone={asset.planJson ? 'success' : 'neutral'}>
                  {asset.planJson ? '已编排' : '未编排'}
                </Badge>
              }
            >
              {observation && !asset.scriptId && (
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  {!asset.learnerId && (
                    <Select aria-label="选择训练学员" className="w-48" value={linkLearner}
                      onChange={e => { setLinkLearner(e.target.value); setLinkScript('') }}>
                      <option value="">选择学员</option>
                      {learners.filter(item => item.status !== 'archived').map(item =>
                        <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}
                    </Select>
                  )}
                  {linkOwner && <Select aria-label="选择分步脚本" className="w-60" value={selected?.id ?? ''}
                    onChange={e => setLinkScript(e.target.value)}>
                    <option value="">{choices.length ? '选择已确认的分步脚本' : '暂无符合条件的分步脚本'}</option>
                    {choices.map(item => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}
                  </Select>}
                  {selected && <Button loading={saving} onClick={() => asset.planJson ? setConfirmLink(true) : void linkTraining()}>
                    {asset.planJson ? '关联并替换观察计划' : '关联并编排'}
                  </Button>}
                </div>
              )}
              {!asset.planJson ? (
                <div className="rounded-xl border border-dashed border-line bg-warm px-4 py-5">
                  <p className="flex items-center gap-1.5 text-label font-medium text-ink-700">
                    <Sparkles className="size-4 text-brand-500" />
                    {observation ? '还没有观察计划' : '还没有训练计划'}
                  </p>
                  <p className="mt-1 text-caption leading-5 text-ink-500">
                    生成草稿会根据{script ? '训练脚本步骤' : '场景类型与关键元素'}映射锚点、热区和观察点；
                    治疗师再按实际画面标定视角。
                  </p>
                  <Button
                    size="sm"
                    className="mt-3"
                    icon={<ListChecks />}
                    loading={drafting}
                    onClick={() => void generateDraft()}
                  >
                    {observation ? '生成观察计划' : '生成训练计划草稿'}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ['锚点', `${asset.planJson.anchors.length} 个`],
                      ['热区', `${asset.planJson.hotspots.length} 个`],
                      ['步骤', `${asset.planJson.steps.length} 个`],
                      [
                        '观察点',
                        `${new Set(asset.planJson.steps.flatMap((step) => step.observationKeys)).size} 个`,
                      ],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg border border-line bg-white px-3 py-2">
                        <p className="text-caption text-ink-400">{label}</p>
                        <p className="mt-0.5 text-label font-medium text-ink-800">{value}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-line p-3">
                      <p className="text-caption font-medium text-ink-400">视角锚点</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {asset.planJson.anchors.map((anchor) => (
                          <Badge key={anchor.id} tone="neutral">
                            {anchor.label}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="rounded-lg border border-line p-3">
                      <p className="text-caption font-medium text-ink-400">步骤映射</p>
                      <div className="mt-2 space-y-1.5">
                        {asset.planJson.steps.map((step, index) => {
                          const anchor = asset.planJson?.anchors.find(
                            (item) => item.id === step.anchorId,
                          )
                          return (
                            <p key={step.stepId} className="truncate text-caption text-ink-600">
                              {index + 1}. {step.title} → {anchor?.label ?? step.anchorId}
                            </p>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<ListChecks />}
                      onClick={openOrchestration}
                    >
                      编辑编排 / 标定视角
                    </Button>
                    {trainingReady ? (
                      <Link to={`/training/asset/${asset.id}`}>
                        <Button size="sm" icon={<Play />}>
                          {trainingLabel}
                        </Button>
                      </Link>
                    ) : (
                      <span className="text-caption text-warning-600">
                        当前计划仅供观察。
                      </span>
                    )}
                  </div>
                </div>
              )}
            </SectionCard>
          )}

          {!roamPreview && (
            <SectionCard
              title="关联链路"
              description="从学员档案到场景资产的完整关联关系，便于追踪生成依据。"
            >
              <AssociationTrail
                nodes={[
                  {
                    label: '学员',
                    value: learner?.name,
                    to: learner ? `/learners/${learner.id}` : undefined,
                  },
                  {
                    label: '能力画像',
                    value: profile
                      ? profile.status === 'confirmed'
                        ? '已确认'
                        : '待确认'
                      : '未生成',
                    to: learner ? `/profiles/${learner.id}` : undefined,
                  },
                  {
                    label: '训练目标',
                    value: goal?.title,
                    to: goal ? `/goals?learner=${goal.learnerId}` : undefined,
                  },
                  {
                    label: '训练脚本',
                    value: script?.name,
                    to: script ? `/scripts/${script.id}` : undefined,
                  },
                  {
                    label: '生成任务',
                    value: task?.code,
                    to: task ? `/scenes/tasks/${task.id}` : undefined,
                  },
                  { label: '场景资产', value: asset.name },
                ]}
              />
            </SectionCard>
          )}
        </div>

        <div className="space-y-5 lg:sticky lg:top-24">
          {!roamPreview && user?.role === 'ADMIN' && settings.apiMode === 'live' &&
            asset.representation === '3dgs' && !asset.isDemo && !asset.archivedAt && (
              <SceneLibraryAdminPanel key={asset.id} asset={asset} />
            )}
          <SectionCard title="资产信息">
            <InfoGrid
              columns={2}
              items={[
                { label: '场景类型', value: asset.sceneType },
                { label: '输入来源', value: sourceBadge },
                { label: '资产状态', value: <Badge tone="success">可用</Badge> },
                { label: '创建时间', value: formatDateTime(asset.createdAt) },
                { label: '更新时间', value: relativeTime(asset.updatedAt) },
                ...(roamPreview ? [] : [
                  { label: '关联任务', value: task?.code ?? '—' },
                  {
                    label: '关联学员',
                    value: learner ? (
                      <Link
                        to={`/learners/${learner.id}`}
                        className="font-medium text-brand-600 hover:text-brand-700"
                      >
                        {learner.name}
                      </Link>
                    ) : (
                      '未关联'
                    ),
                  },
                  {
                    label: '训练目标',
                    value: goal ? (
                      <Link
                        to={`/goals?learner=${goal.learnerId}`}
                        className="text-brand-600 hover:text-brand-700"
                      >
                        {goal.title}
                      </Link>
                    ) : (
                      '未关联'
                    ),
                  },
                  {
                    label: '训练脚本',
                    value: script ? (
                      <Link
                        to={`/scripts/${script.id}`}
                        className="text-brand-600 hover:text-brand-700"
                      >
                        {script.name}
                      </Link>
                    ) : (
                      '未关联'
                    ),
                    icon: undefined,
                  },
                ]),
              ]}
            />
          </SectionCard>

          {!roamPreview && (
            <Card className="p-5">
              <p className="text-label font-medium text-ink-700">后续操作</p>
              <p className="mt-1 text-caption leading-5 text-ink-400">
                可基于当前场景继续创建新的生成任务，或在方案记录中查看完整关联链路。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to="/scenes/text">
                  <Button size="sm" icon={<Plus />}>
                    创建新场景
                  </Button>
                </Link>
                <Link to="/records">
                  <Button size="sm" variant="outline">
                    方案与记录
                  </Button>
                </Link>
              </div>
            </Card>
          )}

          <Card className="p-5">
            <p className="text-label font-medium text-ink-700">资产维护</p>
            <p className="mt-1 text-caption leading-5 text-ink-400">
              可维护资产名称、说明、标签与备注。
            </p>
            <Button size="sm" variant="outline" className="mt-3" icon={<Save />} onClick={() => startEdit(asset)}>
              维护基础信息
            </Button>
          </Card>
        </div>
      </div>

      <Modal
        open={editOpen}
        onClose={() => {
          setEditOpen(false)
          setEditForm(null)
        }}
        title="编辑场景资产信息"
        description="修改名称、说明与标签，不会影响已生成的场景内容。"
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setEditOpen(false)
                setEditForm(null)
              }}
            >
              取消
            </Button>
            <Button onClick={saveEdit} loading={saving}>
              保存更改
            </Button>
          </>
        }
      >
        {editForm && (
          <div className="space-y-4">
            <Field label="资产名称" required>
              <Input
                value={editForm.name}
                onChange={(event) =>
                  setEditForm((previous) =>
                    previous ? { ...previous, name: event.target.value } : previous,
                  )
                }
              />
            </Field>
            <Field label="资产说明">
              <Textarea
                value={editForm.description}
                onChange={(event) =>
                  setEditForm((previous) =>
                    previous ? { ...previous, description: event.target.value } : previous,
                  )
                }
              />
            </Field>
            <Field label="标签">
              <TagInput
                value={editForm.tags}
                onChange={(value) =>
                  setEditForm((previous) => (previous ? { ...previous, tags: value } : previous))
                }
                placeholder="例如：低干扰、需求表达"
              />
            </Field>
            <Field label="备注">
              <Textarea
                value={editForm.note}
                onChange={(event) =>
                  setEditForm((previous) =>
                    previous ? { ...previous, note: event.target.value } : previous,
                  )
                }
                className="min-h-[80px]"
              />
            </Field>
          </div>
        )}
      </Modal>

      <AnchorCalibrator
        open={calibratorOpen}
        asset={asset}
        plan={asset.planJson}
        onClose={() => setCalibratorOpen(false)}
        onSave={savePlan}
        saving={savingPlan}
      />
    </div>
  )
}
