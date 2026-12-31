import { useReducedMotion } from '@/hooks/useMotion'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Eye,
  Loader2,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { TRAINING_SYNC, queueSession, sendSession, useTrainingScope } from '@/training/pending'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { Badge } from '@/components/ui/feedback'
import { Button, ConfirmDialog } from '@/components/ui'
import { PhotorealStage } from '@/components/training/PhotorealStage'
import { TrainingHUD } from '@/components/training/TrainingHUD'
import { TherapistBar } from '@/components/training/TherapistBar'
import { executableScript, isSceneOnlyScript, trainingAction } from '@/lib/selectors'
import { compileTrainingPlan } from '@/training/compilePlan'
import { compileClassroomRequestHelpPlan } from '@/training/plans/classroom-request-help'
import { createDemoScript, DEMO_LEARNER_NAME, DEMO_PANORAMA_URL } from '@/training/demo'
import { blueprintForScene } from '@/training/plans/scene-blueprints'
import {
  getLocalPackage,
  localPackageUrl,
} from '@/training/localPackages'
import {
  buildInteractionInput,
  buildSessionSummary,
  helpLevelLabel,
} from '@/training/session'
import { previewTextureUrl } from '@/services/http'
import { uid } from '@/lib/utils'
import type { SceneAsset, TrainingScript } from '@/types'
import type {
  PromptLevel,
  SceneRepresentation,
  SceneTrainingPlan,
  TrainingSessionSummary,
  TrainingStepResult,
  TrainingStepResultValue,
} from '@/types/training'

type Phase = 'intro' | 'running' | 'paused' | 'review' | 'summary'

interface ResolvedTraining {
  errorTitle?: string
  errorDetail?: string
  title: string
  script?: TrainingScript
  learnerName?: string
  learnerId?: string
  plan?: SceneTrainingPlan
  representation: SceneRepresentation
  environmentUrl?: string
  actorUrl?: string
  taskId?: string
  sourceLabel: string
  asset?: SceneAsset
  isDemo?: boolean
}

function isSplatUrl(url?: string): boolean {
  if (!url) return false
  const clean = url.split('?')[0].toLowerCase()
  return ['.spz', '.sog', '.ply', '.splat', '.ksplat'].some((ext) => clean.endsWith(ext))
}

function ScreenShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col bg-ink-950 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(54,120,160,0.18),transparent_55%)]" />
      <div className="relative z-10 flex min-h-screen flex-col">{children}</div>
    </div>
  )
}

export default function TrainingPlayerPage() {
  const { assetId, packageId } = useParams()
  const location = useLocation()
  const isDemoRoute = location.pathname === '/training/demo'
  const navigate = useNavigate()
  const { assets, tasks, scripts, learners, services, refreshAll } = useAppData()
  const { toast } = useToast()
  const { user } = useAuth()
  const scope = useTrainingScope()
  const [queued, setQueued] = useState(false)

  const resolved = useMemo<ResolvedTraining>(() => {
    if (isDemoRoute) {
      const demoScript = createDemoScript()
      return {
        title: '演示 · 小学课堂请求帮助',
        script: demoScript,
        learnerId: 'demo-learner',
        learnerName: DEMO_LEARNER_NAME,
        plan: compileClassroomRequestHelpPlan(demoScript),
        representation: 'panorama',
        environmentUrl: DEMO_PANORAMA_URL,
        sourceLabel: 'AI 全景演示',
        isDemo: true,
      }
    }

    if (assetId) {
      const asset = assets.find((item) => item.id === assetId)
      if (!asset) {
        return { errorTitle: '未找到场景资产', title: '训练', representation: 'panorama', sourceLabel: '—' }
      }
      const script = asset.scriptId ? scripts.find((item) => item.id === asset.scriptId) : undefined
      if (isSceneOnlyScript(script)) {
        return { errorTitle: '该场景可在资产库预览', title: asset.name, representation: 'panorama', sourceLabel: '3D 场景' }
      }
      const learnerId = asset.learnerId ?? script?.learnerId
      const learner = learnerId ? learners.find((item) => item.id === learnerId) : undefined
      const action = trainingAction(asset, script, learner, tasks.find(row => row.id === asset.taskId))
      if (action !== 'record' && action !== 'demo') {
        return {
          errorTitle: action === 'observe' ? '当前场景仅供观察' : action === 'arrange' ? '请先编排训练步骤' : '该场景仅可预览',
          title: asset.name, asset, representation: asset.representation ?? 'panorama', sourceLabel: '场景资产',
        }
      }
      const representation = asset.representation ?? 'panorama'
      let environmentUrl: string | undefined
      if (representation === 'panorama') {
        environmentUrl = asset.previewUrl
          ? previewTextureUrl(asset.previewUrl) ?? asset.previewUrl
          : undefined
        // 演示数据没有真实生成图；只对演示教室补一张本地演示全景，不影响真实资产。
        if (!environmentUrl && asset.isDemo && /教室|课堂/.test(asset.sceneType)) {
          environmentUrl = '/demo/classroom-panorama.jpg'
        }
      } else if (representation === '3dgs') {
        environmentUrl = [asset.sceneFileUrl, asset.sceneUrl, asset.previewUrl].find(isSplatUrl)
      } else {
        environmentUrl = asset.sceneFileUrl ?? asset.sceneUrl
      }
      if (!asset.planJson) {
        return {
          errorTitle: '该场景还没有编排为训练场景',
          errorDetail: '请先在场景资产页生成训练计划草稿并标定锚点，再开始训练。',
          title: asset.name,
          asset,
          script,
          learnerId,
          learnerName: learner?.name,
          representation,
          environmentUrl,
          taskId: asset.taskId,
          sourceLabel: representation === '3dgs' ? '3DGS 场景' : 'AI 生成场景',
        }
      }
      if (!script) {
        return {
          errorTitle: '该场景还没有关联训练脚本',
          errorDetail: '训练需要脚本步骤、提示语和观察点；请先在资产页关联已确认脚本。',
          title: asset.name,
          asset,
          representation,
          environmentUrl,
          taskId: asset.taskId,
          sourceLabel: representation === '3dgs' ? '3DGS 场景' : 'AI 生成场景',
        }
      }
      if (!learner) {
        return {
          errorTitle: '缺少学员信息',
          errorDetail: '请先在场景资产或训练脚本中关联学员，训练记录才能写入画像。',
          title: asset.name,
          asset,
          script,
          representation,
          environmentUrl,
          taskId: asset.taskId,
          sourceLabel: representation === '3dgs' ? '3DGS 场景' : 'AI 生成场景',
        }
      }
      return {
        title: asset.name,
        asset,
        script,
        learnerId: learner.id,
        learnerName: learner.name,
        plan: asset.planJson,
        representation,
        environmentUrl,
        taskId: asset.taskId,
        sourceLabel: representation === '3dgs' ? '3DGS 场景' : 'AI 生成场景',
        isDemo: asset.isDemo,
      }
    }

    if (packageId) {
      const pkg = getLocalPackage(packageId)
      if (!pkg) {
        return { errorTitle: '未找到本地场景包', title: '训练', representation: '3dgs', sourceLabel: '3DGS 场景' }
      }
      const script = pkg.scriptId ? scripts.find((item) => item.id === pkg.scriptId) : undefined
      if (!executableScript(script)) {
        return { errorTitle: '该场景包需要关联含训练步骤的脚本', title: pkg.name, representation: '3dgs', sourceLabel: '3D 场景' }
      }
      const learnerId = pkg.learnerId ?? script?.learnerId
      const learner = learnerId ? learners.find((item) => item.id === learnerId) : undefined
      if (!script) {
        return {
          errorTitle: '该场景包还没有关联训练脚本',
          errorDetail: '当前本地场景包缺少已确认脚本，请打开一个已关联脚本的场景。',
          title: pkg.name,
          representation: '3dgs',
          environmentUrl: localPackageUrl(pkg, pkg.splatFile),
          sourceLabel: '3DGS 场景',
        }
      }
      if (!learner || learner.status === 'archived' || learner.id !== script.learnerId) {
        return {
          errorTitle: '请核对场景包关联的学员',
          errorDetail: '场景包和脚本需关联同一位未归档学员。',
          title: pkg.name,
          script,
          representation: '3dgs',
          environmentUrl: localPackageUrl(pkg, pkg.splatFile),
          sourceLabel: '3DGS 场景',
        }
      }
      const compiledPlan = compileTrainingPlan({
        script,
        blueprint: blueprintForScene(pkg.sceneType),
      })
      if (pkg.anchors?.length) {
        const anchorIds = new Set(pkg.anchors.map((anchor) => anchor.id))
        const fallbackAnchor = pkg.anchors[0]
        compiledPlan.anchors = pkg.anchors
        compiledPlan.steps = compiledPlan.steps.map((step) =>
          anchorIds.has(step.anchorId)
            ? step
            : { ...step, anchorId: fallbackAnchor.id, hotspotIds: [] },
        )
      }
      return {
        title: pkg.name,
        script,
        learnerId: learner.id,
        learnerName: learner.name,
        plan: compiledPlan,
        representation: '3dgs',
        environmentUrl: localPackageUrl(pkg, pkg.splatFile),
        actorUrl: pkg.actorFile ? localPackageUrl(pkg, pkg.actorFile) : undefined,
        sourceLabel: '3DGS 场景',
      }
    }

    return { errorTitle: '训练入口参数缺失', title: '训练', representation: 'panorama', sourceLabel: '—' }
  }, [assetId, packageId, isDemoRoute, assets, tasks, scripts, learners])

  const steps = resolved.plan?.steps ?? []

  const [phase, setPhase] = useState<Phase>('intro')
  const [stepIndex, setStepIndex] = useState(0)
  const currentStep = steps[Math.min(stepIndex, Math.max(steps.length - 1, 0))] ?? steps[0]
  const [results, setResults] = useState<TrainingStepResult[]>([])
  const [helpLevel, setHelpLevel] = useState<PromptLevel>(0)
  const [note, setNote] = useState('')
  const [ttsEnabled, setTtsEnabled] = useState(true)
  const systemReduced = useReducedMotion()
  const [reduceCameraMotion, setReducedMotion] = useState(false)
  const reducedMotion = systemReduced || reduceCameraMotion
  const [sessionSummary, setSessionSummary] = useState<TrainingSessionSummary | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitStatus, setSubmitStatus] = useState('')
  const [confirmEndOpen, setConfirmEndOpen] = useState(false)

  // 纯观察场景不播放语音，也不展示对话提示。
  const planTtsDisabled = resolved.plan?.ttsDisabled === true

  useEffect(() => {
    setTtsEnabled(!planTtsDisabled)
  }, [planTtsDisabled, resolved.asset?.id, isDemoRoute])

  const sessionIdRef = useRef('')
  const sessionStartedAtRef = useRef(0)
  const stepStartedAtRef = useRef(0)
  const pauseStartedAtRef = useRef(0)
  const pausedMsRef = useRef(0)
  const resumeAfterDialog = useRef(false)
  const drafts = useRef(new Map<number, Pick<TrainingStepResult, 'note' | 'helpLevel' | 'latencyMs'>>())

  const currentAnchor = useMemo(() => {
    if (!resolved.plan || !currentStep) return undefined
    return (
      resolved.plan.anchors.find((anchor) => anchor.id === currentStep.anchorId) ??
      resolved.plan.anchors[0]
    )
  }, [resolved.plan, currentStep])

  const speak = useCallback(
    (text: string) => {
      if (!text.trim()) return
      if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'zh-CN'
      utterance.rate = 0.9
      utterance.pitch = 1
      window.speechSynthesis.speak(utterance)
    },
    [ttsEnabled],
  )

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }, [])

  const submitSummary = useCallback(
    async (summary: TrainingSessionSummary) => {
      if (!resolved.plan || !resolved.learnerId) return
      if (resolved.isDemo) {
        setSubmitting(false)
        setSubmitError('')
        setSubmitStatus('已结束演示')
        toast({
          title: '演示会话已结束',
          description: 'AI 全景演示不写入画像；真实训练会话才会产生画像反馈。',
        })
        return
      }
      setSubmitting(true)
      setSubmitError('')
      const input = { ...buildInteractionInput(summary, resolved.plan, resolved.taskId), expectedUserId: user?.id }
      setQueued(queueSession(scope, input))
      try {
        const evidence = await sendSession(scope, services.evidence, input)
        setQueued(false)
        const title = evidence.profileFeedbackId ? '训练观察已计入画像' : '训练记录已保存'
        setSubmitStatus(title)
        await refreshAll(true)
        toast({
          title,
          description: evidence.profileFeedbackId ? undefined : '这次训练没有可用于画像评分的观察。',
        })
      } catch (cause) {
        setSubmitError(errorMessage(cause))
        setSubmitStatus('')
      } finally {
        setSubmitting(false)
      }
    },
    [user?.id, scope, refreshAll, resolved.isDemo, resolved.learnerId, resolved.plan, resolved.taskId, services.evidence, toast],
  )

  useEffect(() => {
    if (!scope || !queued || !sessionSummary) return
    const onSync = (event: Event) => {
      const { key, evidence } = (event as CustomEvent).detail
      if (key !== scope + 'training:' + sessionSummary.id) return
      setQueued(false)
      setSubmitError('')
      setSubmitStatus(evidence.profileFeedbackId ? '训练观察已计入画像' : '训练记录已保存')
    }
    window.addEventListener(TRAINING_SYNC, onSync)
    return () => window.removeEventListener(TRAINING_SYNC, onSync)
  }, [queued, scope, sessionSummary])

  const finish = useCallback(
    (finalResults: TrainingStepResult[], status: 'completed' | 'abandoned') => {
      if (!resolved.script || !resolved.learnerId || !resolved.plan) return
      const endedAt = new Date().toISOString()
      const pausedExtra =
        phase === 'paused' && pauseStartedAtRef.current > 0
          ? Date.now() - pauseStartedAtRef.current
          : 0
      const durationMs = Math.max(
        0,
        Date.now() - sessionStartedAtRef.current - pausedMsRef.current - pausedExtra,
      )
      const summary = buildSessionSummary({
        id: sessionIdRef.current,
        scriptId: resolved.script.id,
        assetId: resolved.asset?.id ?? packageId ?? 'local',
        learnerId: resolved.learnerId,
        startedAt: new Date(sessionStartedAtRef.current).toISOString(),
        endedAt,
        status,
        results: finalResults,
        totalSteps: steps.length,
        durationMs,
      })
      stopSpeaking()
      setSessionSummary(summary)
      // 最后一步也可纠正。写入后不再允许本地撤销，避免重复计入画像。
      if (status === 'completed') {
        pauseStartedAtRef.current = Date.now()
        setPhase('review')
      } else {
        setPhase('summary')
        void submitSummary(summary)
      }
    },
    [packageId, phase, resolved.asset?.id, resolved.learnerId, resolved.plan, resolved.script, steps.length, stopSpeaking, submitSummary],
  )

  const start = useCallback(() => {
    sessionIdRef.current = uid('training')
    sessionStartedAtRef.current = Date.now()
    stepStartedAtRef.current = Date.now()
    pausedMsRef.current = 0
    pauseStartedAtRef.current = 0
    drafts.current.clear()
    setQueued(false)
    setResults([])
    setStepIndex(0)
    setHelpLevel(0)
    setNote('')
    setSessionSummary(null)
    setSubmitError('')
    setSubmitStatus('')
    setPhase('running')
  }, [])

  const record = useCallback(
    (value: TrainingStepResultValue) => {
      if (!currentStep || (confirmEndOpen && value !== 'abandoned')) return
      if (value === 'independent' && helpLevel !== 0 || value === 'prompted' && helpLevel === 0) return
      if (phase !== 'running' && !(phase === 'paused' && value === 'abandoned')) return
      const now = phase === 'paused' ? pauseStartedAtRef.current : Date.now()
      const result: TrainingStepResult = {
        stepId: currentStep.stepId,
        stepTitle: currentStep.title,
        startedAt: new Date(stepStartedAtRef.current).toISOString(),
        endedAt: new Date(now).toISOString(),
        latencyMs: Math.max(0, now - stepStartedAtRef.current),
        helpLevel,
        result: value,
        note: note.trim(),
      }
      const next = [...results, result]
      setResults(next)
      setNote('')
      if (value === 'abandoned') {
        finish(next, 'abandoned')
        return
      }
      if (stepIndex >= steps.length - 1) {
        finish(next, 'completed')
        return
      }
      const draft = drafts.current.get(stepIndex + 1)
      setStepIndex(stepIndex + 1)
      setHelpLevel(draft?.helpLevel ?? 0)
      setNote(draft?.note ?? '')
      stepStartedAtRef.current = now - (draft?.latencyMs ?? 0)
    },
    [confirmEndOpen, currentStep, finish, helpLevel, note, phase, results, stepIndex, steps.length],
  )

  const undo = () => {
    const previous = results.at(-1)
    if (!previous || confirmEndOpen || (phase !== 'running' && phase !== 'review')) return
    const now = Date.now()
    if (phase === 'running') {
      drafts.current.set(stepIndex, { note, helpLevel, latencyMs: Math.max(0, now - stepStartedAtRef.current) })
    } else {
      pausedMsRef.current += now - pauseStartedAtRef.current
    }
    setSessionSummary(null)
    setResults(results.slice(0, -1))
    setStepIndex(results.length - 1)
    setHelpLevel(previous.helpLevel)
    setNote(previous.note)
    stepStartedAtRef.current = now - previous.latencyMs
    setPhase('running')
  }

  const togglePause = useCallback(() => {
    if (phase === 'running') {
      pauseStartedAtRef.current = Date.now()
      stopSpeaking()
      setPhase('paused')
      return
    }
    if (phase === 'paused') {
      const delta = Date.now() - pauseStartedAtRef.current
      pausedMsRef.current += delta
      stepStartedAtRef.current += delta
      setPhase('running')
    }
  }, [phase, stopSpeaking])

  const askEnd = () => {
    resumeAfterDialog.current = phase === 'running'
    if (resumeAfterDialog.current) togglePause()
    setConfirmEndOpen(true)
  }

  const cancelEnd = () => {
    setConfirmEndOpen(false)
    if (resumeAfterDialog.current) togglePause()
  }

  const repeatPrompt = useCallback(() => {
    if (currentStep) speak(currentStep.promptText)
  }, [currentStep, speak])

  const handleHotspotClick = useCallback(
    (hotspot: { label: string }) => {
      if (phase !== 'running' || confirmEndOpen) return
      setNote((previous) => previous || `孩子点击了「${hotspot.label}」`)
      speak(hotspot.label)
    },
    [confirmEndOpen, phase, speak],
  )

  useEffect(() => {
    if (phase !== 'running' || !currentStep) return
    speak(currentStep.promptText)
    return () => stopSpeaking()
  }, [phase, stepIndex, currentStep, speak, stopSpeaking])

  useEffect(() => () => stopSpeaking(), [stopSpeaking])

  useEffect(() => {
    if (confirmEndOpen || (phase !== 'running' && phase !== 'paused')) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.isContentEditable || target?.closest('input, textarea, select, [role="dialog"]')) return
      // 按住 Enter 还会让浏览器连续点击聚焦的按钮，需要同时阻止原生重复激活。
      if (event.repeat) {
        if (event.key === 'Enter' || event.key === 'Backspace') event.preventDefault()
        return
      }
      if (target?.closest('button, a, summary, [role="button"], [role="link"], [role="tab"]')) return
      if (event.key.toLowerCase() === 'p') {
        event.preventDefault()
        togglePause()
        return
      }
      if (phase !== 'running') return
      if (event.key >= '0' && event.key <= '5') {
        setHelpLevel(Number(event.key) as PromptLevel)
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        record(helpLevel === 0 ? 'independent' : 'prompted')
        return
      }
      if (event.key === 'Backspace') {
        event.preventDefault()
        record('not_completed')
        return
      }
      if (event.key.toLowerCase() === 'r') {
        event.preventDefault()
        repeatPrompt()
        return
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmEndOpen, helpLevel, phase, record, repeatPrompt, togglePause])

  if (resolved.errorTitle) {
    return (
      <ScreenShell>
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-white/5 p-6 text-center shadow-2xl backdrop-blur">
            <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-amber-300/15 text-amber-200">
              <Eye className="size-5" />
            </div>
            <h1 className="mt-3 text-lg font-semibold">{resolved.errorTitle}</h1>
            <p className="mt-2 text-[12px] leading-6 text-white/55">{resolved.errorDetail}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {resolved.asset && (
                <Link to={`/assets/${resolved.asset.id}`}>
                  <Button variant="outline" className="border-white/20 text-white hover:bg-white/10">
                    返回场景资产
                  </Button>
                </Link>
              )}
              <Link to="/scenes">
                <Button variant="ghost" className="text-white/60 hover:bg-white/10 hover:text-white">
                  返回场景生成
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </ScreenShell>
    )
  }

  if (phase === 'intro') {
    return (
      <ScreenShell>
        <div className="flex flex-1 items-center justify-center p-5">
          <div className="w-full max-w-2xl rounded-2xl border border-white/15 bg-white/5 p-6 shadow-2xl backdrop-blur sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">训练会话</Badge>
              <Badge tone={resolved.representation === '3dgs' ? 'success' : 'neutral'}>
                {resolved.sourceLabel}
              </Badge>
              {planTtsDisabled && <Badge tone="neutral">无语音 · 观察模式</Badge>}
              {resolved.isDemo && <Badge tone="warning">演示场景</Badge>}
              <span className="text-[11px] text-white/40">{steps.length} 个步骤</span>
            </div>
            <h1 className="mt-3 text-2xl font-semibold">{resolved.title}</h1>
            <p className="mt-2 text-[13px] leading-6 text-white/55">
              {resolved.learnerName} · {resolved.script?.name}
            </p>
            <div className="mt-5 rounded-xl border border-white/10 bg-ink-950/50 p-4 text-[12px] leading-6 text-white/60">
              <p className="font-medium text-white/80">开始前请确认</p>
              <ul className="mt-2 space-y-1.5">
                <li>· 孩子看大屏，在现实世界用语言或手势回应；不需要键盘移动。</li>
                <li>· 治疗师控制步骤、提示等级、暂停和记录；孩子可随时暂停或退出。</li>
                <li>
                  ·{' '}
                  {planTtsDisabled
                    ? '本场景不播放语音，也不包含对话任务；步骤只呈现画面与简短文字。'
                    : '语音提示只读当前一步；如果孩子对声音敏感，可先关闭语音。'}
                </li>
                <li>
                  ·{' '}
                  {resolved.isDemo
                    ? '演示会话不写入画像；真实训练才会产生交互证据。'
                    : '记录会汇总为交互证据，写入能力画像；不宣称疗效。'}
                </li>
              </ul>
            </div>
            {resolved.isDemo && (
              <div className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-[11px] leading-5 text-amber-100/75">
                这是 AI 全景演示，不是真实 3DGS 场景；用于先走通训练流程。真实场景需现场采集 3DGS。
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {!planTtsDisabled && (
                <button
                  type="button"
                  aria-pressed={ttsEnabled}
                onClick={() => setTtsEnabled((value) => !value)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] text-white/70 hover:bg-white/10"
                >
                  {ttsEnabled ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
                  语音提示：{ttsEnabled ? '开' : '关'}
                </button>
              )}
              <button
                type="button"
                disabled={systemReduced}
                aria-pressed={reducedMotion}
                onClick={() => setReducedMotion((value) => !value)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] text-white/70 hover:bg-white/10"
              >
                <Waves className="size-3.5" />
                减少动态：{reducedMotion ? '开' : '关'}
              </button>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Button
                icon={<Play />}
                onClick={start}
                disabled={!resolved.environmentUrl}
                className="bg-brand-600 text-white hover:bg-brand-700"
              >
                开始训练
              </Button>
              <Button
                variant="ghost"
                className="text-white/55 hover:bg-white/10 hover:text-white"
                onClick={() => navigate(-1)}
              >
                返回
              </Button>
              {!resolved.environmentUrl && (
                <span className="text-[11px] text-amber-200/80">场景文件缺失，暂时无法开始。</span>
              )}
            </div>
          </div>
        </div>
      </ScreenShell>
    )
  }

  if ((phase === 'summary' || phase === 'review') && sessionSummary) {
    const durationSeconds = Math.round(sessionSummary.durationMs / 1000)
    return (
      <ScreenShell>
        <div className="flex flex-1 items-center justify-center p-5">
          <div className="w-full max-w-3xl rounded-2xl border border-white/15 bg-white/5 p-6 shadow-2xl backdrop-blur sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={sessionSummary.status === 'completed' ? 'success' : 'warning'}>
                {sessionSummary.status === 'completed' ? '训练完成' : '提前结束'}
              </Badge>
              <span className="text-[11px] text-white/40">
                {resolved.learnerName} · {resolved.script?.name}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-semibold">会话摘要</h1>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['完成步数', `${sessionSummary.completedSteps}/${sessionSummary.totalSteps}`],
                ['独立完成率', `${Math.round(sessionSummary.independentRate * 100)}%`],
                ['平均提示等级', String(sessionSummary.averageHelpLevel)],
                ['总时长', `${Math.floor(durationSeconds / 60)}分${durationSeconds % 60}秒`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-white/10 bg-ink-950/45 p-3">
                  <p className="text-[10px] text-white/40">{label}</p>
                  <p className="mt-1 text-xl font-semibold text-white">{value}</p>
                </div>
              ))}
            </div>

            <div className="mt-5 overflow-hidden rounded-xl border border-white/10">
              <div className="grid grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,0.7fr))] gap-2 border-b border-white/10 bg-white/5 px-3 py-2 text-[10px] text-white/40">
                <span>步骤</span>
                <span>结果</span>
                <span>提示等级</span>
                <span>用时</span>
              </div>
              {sessionSummary.results.map((result) => (
                <div
                  key={`${result.stepId}-${result.endedAt}`}
                  className="grid grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,0.7fr))] gap-2 border-b border-white/5 px-3 py-2 text-[11px] text-white/65 last:border-0"
                >
                  <span className="break-words">{result.stepTitle}</span>
                  <span>{result.result === 'independent' ? '独立' : result.result === 'prompted' ? '提示后' : result.result === 'abandoned' ? '退出' : '未完成'}</span>
                  <span>{helpLevelLabel(result.helpLevel)}</span>
                  <span>{Math.round(result.latencyMs / 1000)}s</span>
                  {result.note && <span className="col-span-full break-words text-white/85">{result.note}</span>}
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
              {submitting && (
                <span className="inline-flex items-center gap-1.5 text-white/50">
                  <Loader2 className="size-3.5 animate-spin" />
                  正在保存训练记录…
                </span>
              )}
              {submitStatus && (
                <span className="inline-flex items-center gap-1.5 text-success-300">
                  <CheckCircle2 className="size-3.5" />
                  {submitStatus}
                </span>
              )}
              {submitError && (
                <span className="inline-flex items-center gap-2 text-amber-200">
                  {queued ? '已保存在本机，等待同步' : '未保存，请留在本页重试'} · {submitError}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => sessionSummary && void submitSummary(sessionSummary)}
                  >
                    重试
                  </button>
                </span>
              )}
            </div>

            {phase === 'review' ? (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button onClick={() => {
                  setPhase('summary')
                  void submitSummary(sessionSummary)
                }}>{resolved.isDemo ? '结束演示' : '确认保存训练记录'}</Button>
                <Button variant="ghost" className="text-white hover:bg-white/10" onClick={undo}>撤销上一步</Button>
              </div>
            ) : !submitting && (!submitError || queued) && (
            <div className="mt-6 flex flex-wrap gap-2">
              {resolved.isDemo ? (
                <Link to="/scenes">
                  <Button className="bg-brand-600 text-white hover:bg-brand-700">
                    返回场景生成
                  </Button>
                </Link>
              ) : (
                <Link to={resolved.learnerId ? `/profiles/${resolved.learnerId}` : '/profiles'}>
                  <Button className="bg-brand-600 text-white hover:bg-brand-700">查看能力画像</Button>
                </Link>
              )}
              <Button
                variant="outline"
                className="border-white/20 text-white hover:bg-white/10"
                icon={<RefreshCw />}
                onClick={start}
              >
                再练一次
              </Button>
              {!resolved.isDemo && <Link className="self-center text-label text-white/80 underline"
                to="/records?view=training">训练记录</Link>}
              {!resolved.isDemo && (
                <Link to={resolved.script ? `/scripts/${resolved.script.id}` : '/scripts'}>
                  <Button variant="ghost" className="text-white/55 hover:bg-white/10 hover:text-white">
                    返回脚本
                  </Button>
                </Link>
              )}
            </div>
            )}
          </div>
        </div>
      </ScreenShell>
    )
  }

  return (
    <ScreenShell>
      <div className="relative flex flex-1 flex-col">
        <div inert={phase === 'paused'} className="flex flex-wrap items-center justify-between gap-2 bg-ink-950 px-4 py-2.5">
          <div className="flex min-w-0 max-w-full items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              icon={<ArrowLeft />}
              className="text-white/70 hover:bg-white/10 hover:text-white"
              onClick={askEnd}
            >
              结束会话
            </Button>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-medium text-white/85">{resolved.title}</p>
              <p className="text-[10px] text-white/40">
                {resolved.learnerName} · 第 {stepIndex + 1}/{steps.length} 步
              </p>
            </div>
          </div>
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-white/60">
              <Clock3 className="size-3" />
              {phase === 'paused' ? '已暂停' : '进行中'}
            </span>
            {!planTtsDisabled && (
              <button
                type="button"
                aria-pressed={ttsEnabled}
                onClick={() => setTtsEnabled((value) => !value)}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-white/65 hover:bg-white/15"
              >
                {ttsEnabled ? <Volume2 className="size-3" /> : <VolumeX className="size-3" />}
                语音
              </button>
            )}
            <button
              type="button"
              disabled={systemReduced}
              aria-pressed={reducedMotion}
              onClick={() => setReducedMotion((value) => !value)}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-white/65 hover:bg-white/15"
            >
              <Waves className="size-3" />
              减少动态
            </button>
          </div>
        </div>

        <div className="relative min-h-[200px] flex-1" inert={phase === 'paused'}>
          <div className="absolute inset-0">
            <PhotorealStage
              hideControls
              representation={resolved.representation}
              environmentUrl={resolved.environmentUrl}
              anchor={currentAnchor}
              reducedMotion={reducedMotion}
              hotspots={resolved.plan?.hotspots ?? []}
              onHotspotClick={handleHotspotClick}
              actorUrl={resolved.actorUrl}
              sceneRotation={resolved.plan?.sceneRotation}
              scenePivot={resolved.plan?.scenePivot}
              className="h-full w-full"
            />
          </div>
        </div>

        {phase === 'paused' && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-ink-950/60 backdrop-blur-sm">
            <div className="rounded-2xl border border-white/15 bg-ink-950/80 px-8 py-6 text-center">
              <p className="text-lg font-semibold">已暂停</p>
              <Button variant="ghost" className="mt-4 mr-2 text-white/80" onClick={askEnd}>结束训练</Button>
              <Button
                className="mt-4 bg-brand-600 text-white hover:bg-brand-700"
                icon={<Play />}
                onClick={togglePause}
              >
                继续训练
              </Button>
            </div>
          </div>
        )}

        {currentStep && (
          <div inert={phase === 'paused'} className="px-4 py-3">
            <div className="mx-auto flex max-w-[1500px] flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <TrainingHUD
                reducedMotion={reducedMotion}
                step={currentStep}
                stepIndex={stepIndex}
                totalSteps={steps.length}
                onRepeat={repeatPrompt}
                ttsEnabled={ttsEnabled && phase === 'running'}
                ttsDisabled={planTtsDisabled}
              />
              <div className="xl:max-w-2xl xl:flex-1">
                <TherapistBar
                  helpLevel={helpLevel}
                  onHelpLevel={setHelpLevel}
                  note={note}
                  onNote={setNote}
                  onResult={record}
                  onPause={togglePause}
                  paused={phase === 'paused'}
                  onUndo={results.length ? undo : undefined}
                  observationKeys={currentStep.observationKeys}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmEndOpen}
        title="结束本次训练？"
        description={resolved.isDemo ? '演示不会写入学员档案。' : '保留已完成的步骤，本次训练将记为提前结束。'}
        confirmLabel={resolved.isDemo ? '结束演示' : '结束并记录'}
        tone="danger"
        onConfirm={() => {
          setConfirmEndOpen(false)
          record('abandoned')
        }}
        onClose={cancelEnd}
      />
    </ScreenShell>
  )
}
