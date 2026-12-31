import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { TrainingSync } from '@/components/training/TrainingHistory'
import AbilityLearnerRoute from '@/pages/profiles/AbilityLearnerRoute'
import { ProjectionProvider } from '@/context/ProjectionContext'
import { AppLayout } from '@/components/layout/AppLayout'
import { BrandMark } from '@/components/brand/BrandMark'
import { useAppData } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
// 登录 / 初始化引导 / 404 保持静态：它们是首屏或兜底路径，不应再等一次网络往返。
import LoginPage, { safeRedirect } from '@/pages/LoginPage'
import SetupPage from '@/pages/SetupPage'
import NotFoundPage from '@/pages/NotFoundPage'
import { apiRequest } from '@/services/http'
import { hasFnirsWorkspace, NEURO_MODULE_LABELS, neuroEditHref, neuroNewHref, neuroRecordHref } from '@/lib/neuroRoutes'
import type { NeuroModality } from '@/types'

// 其余页面按路由懒加载，各自成块；Three.js 只随全景查看相关页面加载。
const DashboardPage = lazy(() => import('@/pages/DashboardPage'))
const LearnersPage = lazy(() => import('@/pages/learners/LearnersPage'))
const LearnerFormPage = lazy(() => import('@/pages/learners/LearnerFormPage'))
const LearnerDetailPage = lazy(() => import('@/pages/learners/LearnerDetailPage'))
const ProfilesPage = lazy(() => import('@/pages/profiles/ProfilesPage'))
const ProfilePage = lazy(() => import('@/pages/profiles/ProfilePage'))
const AbilityCollectPage = lazy(() => import('@/pages/profiles/AbilityCollectPage'))
const AbilitySamplePage = lazy(() => import('@/pages/profiles/AbilitySamplePage'))
const AbilityMultimodalPage = lazy(() => import('@/pages/profiles/AbilityMultimodalPage'))
const AbilityReferencePage = lazy(() => import('@/pages/profiles/AbilityReferencePage'))
const PsychTestPage = lazy(() => import('@/pages/profiles/PsychTestPage'))
const AbilityAnalysisPage = lazy(() => import('@/pages/profiles/AbilityAnalysisPage'))
const NeuroRecordsPage = lazy(() => import('@/pages/profiles/NeuroRecordsPage'))
const NeuroRecordFormPage = lazy(() => import('@/pages/profiles/NeuroRecordFormPage'))
const NeuroRecordDetailPage = lazy(() => import('@/pages/profiles/NeuroRecordDetailPage'))
const GoalsPage = lazy(() => import('@/pages/goals/GoalsPage'))
const GoalFormPage = lazy(() => import('@/pages/goals/GoalFormPage'))
const ScriptsPage = lazy(() => import('@/pages/scripts/ScriptsPage'))
const ScriptWizardPage = lazy(() => import('@/pages/scripts/ScriptWizardPage'))
const ScriptDetailPage = lazy(() => import('@/pages/scripts/ScriptDetailPage'))
const SceneCenterPage = lazy(() => import('@/pages/scenes/SceneCenterPage'))
const TextScenePage = lazy(() => import('@/pages/scenes/TextScenePage'))
const ImageScenePage = lazy(() => import('@/pages/scenes/ImageScenePage'))
const ScriptScenePage = lazy(() => import('@/pages/scenes/ScriptScenePage'))
const SceneMatchPage = lazy(() => import('@/pages/scenes/SceneMatchPage'))
const SceneSelectionPage = lazy(() => import('@/pages/scenes/SceneSelectionPage'))
const TasksPage = lazy(() => import('@/pages/scenes/TasksPage'))
const TaskDetailPage = lazy(() => import('@/pages/scenes/TaskDetailPage'))
const TaskResultPage = lazy(() => import('@/pages/scenes/TaskResultPage'))
const SceneProjectionPage = lazy(() => import('@/pages/scenes/SceneProjectionPage'))
const ProjectionOutputPage = lazy(() => import('@/pages/scenes/ProjectionOutputPage'))
const AssetsPage = lazy(() => import('@/pages/assets/AssetsPage'))
const AssetDetailPage = lazy(() => import('@/pages/assets/AssetDetailPage'))
const RecordsPage = lazy(() => import('@/pages/RecordsPage'))
const TrainingPlayerPage = lazy(() => import('@/pages/training/TrainingPlayerPage'))
const SettingsPage = lazy(() => import('@/pages/SettingsPage'))
const FnirsPage = lazy(() => import('@/pages/fnirs/FnirsPage'))

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])
  return null
}

function AuthCheckingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
      <div className="flex flex-col items-center text-center">
        <div className="flex size-14 items-center justify-center rounded-[15px] bg-[#fffdf8] p-1.5 shadow-[inset_0_0_0_1px_rgba(23,32,43,0.06)]">
          <BrandMark className="h-full w-full" />
        </div>
        <p className="mt-3 text-label font-medium text-ink-800">正在确认登录状态</p>
        <p className="mt-1 text-caption text-ink-400">真实 API 模式需要先登录后访问训练工作区。</p>
      </div>
    </div>
  )
}

function WorkspaceGuard({ children }: { children?: ReactNode }) {
  const { settings } = useAppData()
  const { status } = useAuth()
  const location = useLocation()

  if (settings.apiMode !== 'live') return children ?? <ProjectionProvider><AppLayout /></ProjectionProvider>
  if (status === 'loading') return <AuthCheckingScreen />
  if (status !== 'authenticated') {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}${location.hash}` }}
      />
    )
  }
  return children ?? <ProjectionProvider><AppLayout /></ProjectionProvider>
}

function LoginRoute() {
  const location = useLocation()
  const { settings } = useAppData()
  const { status } = useAuth()
  if (settings.apiMode === 'live') {
    if (status === 'loading') return <AuthCheckingScreen />
    if (status === 'authenticated') {
      const requested = new URLSearchParams(location.search).get('redirect')
      const target = safeRedirect(requested) ?? safeRedirect(location.state?.from) ?? '/dashboard'
      return <Navigate to={target} replace />
    }
  }
  return <LoginPage />
}

/**
 * 首次启动守卫：真实 API 模式下如果系统里还没有任何账号，
 * 直接进入初始化引导，避免用户卡在「没有账号可登录」的死循环。
 */
function BootstrapGate({ children }: { children: ReactNode }) {
  const { settings } = useAppData()
  const [state, setState] = useState<'checking' | 'needs-admin' | 'ready'>('checking')

  useEffect(() => {
    if (settings.apiMode !== 'live') {
      setState('ready')
      return
    }
    let alive = true
    setState('checking')
    apiRequest<{ needsAdmin?: boolean }>('/bootstrap/status')
      .then((data) => {
        if (alive) setState(data?.needsAdmin ? 'needs-admin' : 'ready')
      })
      .catch(() => {
        // 后端不可达时不要拦住整个应用，交给登录页给出明确错误
        if (alive) setState('ready')
      })
    return () => {
      alive = false
    }
  }, [settings.apiMode])

  if (settings.apiMode !== 'live') return <>{children}</>
  if (state === 'checking') return <AuthCheckingScreen />
  if (state === 'needs-admin') return <SetupPage onDone={() => setState('ready')} />
  return <>{children}</>
}

function SceneEditor({ type }: { type: 'image' | 'text' }) {
  const { search } = useLocation()
  return type === 'text' ? <TextScenePage key={search} /> : <ImageScenePage key={search} />
}

function NeuroPage({ modality, detail }: { modality: NeuroModality; detail?: boolean }) {
  const { pathname } = useLocation()
  return detail
    ? <NeuroRecordDetailPage key={pathname} routeModality={modality} />
    : <NeuroRecordFormPage key={pathname} routeModality={modality} />
}

function NeuroLegacyRedirect({ mode }: { mode: 'new' | 'detail' | 'edit' }) {
  const { learnerId = '', recordId = '' } = useParams()
  const { search } = useLocation()
  const { services } = useAppData()
  const requested = new URLSearchParams(search).get('modality')
  const [target, setTarget] = useState<string | null>(null)

  useEffect(() => {
    if (mode === 'new') return
    let alive = true
    const href = mode === 'edit' ? neuroEditHref : neuroRecordHref
    void services.neuro.get(recordId)
      .then(record => {
        if (alive) setTarget(record ? href(record.learnerId, record.id, record.modality) : '/profiles')
      })
      .catch(() => {
        if (alive) setTarget('/profiles')
      })
    return () => { alive = false }
  }, [mode, recordId, services])

  if (mode === 'new') {
    if (requested === 'bci' || requested === 'fnirs') {
      return <Navigate to={neuroNewHref(learnerId, requested)} replace />
    }
    return (
      <div className="flex flex-wrap items-center gap-4 rounded-card bg-white p-5">
        <h1 className="font-semibold">选择录入类型</h1>
        {(['bci', 'fnirs'] as const).map(type => (
          <Link key={type} replace to={neuroNewHref(learnerId, type)} className="text-brand-600">
            {NEURO_MODULE_LABELS[type]}
          </Link>
        ))}
      </div>
    )
  }
  return target ? <Navigate to={target} replace /> : <div role="status">正在打开报告…</div>
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <TrainingSync />
      <BootstrapGate>
        <Routes>
          <Route path="login" element={<LoginRoute />} />
          <Route path="scenes/projection/output/:session/:wall" element={
            <WorkspaceGuard>
              <Suspense fallback={<AuthCheckingScreen />}><ProjectionOutputPage /></Suspense>
            </WorkspaceGuard>
          } />
          <Route element={<WorkspaceGuard />}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="learners" element={<LearnersPage />} />
            <Route path="learners/new" element={<LearnerFormPage />} />
            <Route path="learners/:id" element={<LearnerDetailPage />} />
            <Route path="learners/:id/edit" element={<LearnerFormPage />} />
            <Route path="profiles" element={<ProfilesPage />} />
            <Route element={<AbilityLearnerRoute />}>
              <Route path="profiles/collect" element={<AbilityCollectPage />} />
              <Route path="profiles/collect/multimodal" element={<AbilityMultimodalPage />} />
              <Route path="profiles/collect/:kind" element={<AbilitySamplePage />} />
              <Route path="profiles/reference" element={<AbilityReferencePage />} />
              <Route path="profiles/reference/test" element={<PsychTestPage />} />
              <Route path="profiles/analysis" element={<AbilityAnalysisPage />} />
            </Route>
            <Route path="neuro" element={<Navigate to="/neuro/fnirs" replace />} />
            <Route path="neuro/fnirs" element={hasFnirsWorkspace()
              ? <FnirsPage /> : <NeuroRecordsPage modality="fnirs" />} />
            <Route path="neuro/fnirs/legacy" element={<NeuroRecordsPage modality="fnirs" />} />
            <Route path="neuro/bci" element={<NeuroRecordsPage modality="bci" />} />
            <Route path="neuro/fnirs/:learnerId/new" element={<NeuroPage modality="fnirs" />} />
            <Route path="neuro/bci/:learnerId/new" element={<NeuroPage modality="bci" />} />
            <Route path="neuro/fnirs/:learnerId/:recordId" element={<NeuroPage modality="fnirs" detail />} />
            <Route path="neuro/bci/:learnerId/:recordId" element={<NeuroPage modality="bci" detail />} />
            <Route path="neuro/fnirs/:learnerId/:recordId/edit" element={<NeuroPage modality="fnirs" />} />
            <Route path="neuro/bci/:learnerId/:recordId/edit" element={<NeuroPage modality="bci" />} />
            <Route path="neuro/:learnerId/new" element={<NeuroLegacyRedirect mode="new" />} />
            <Route path="neuro/:learnerId/:recordId" element={<NeuroLegacyRedirect mode="detail" />} />
            <Route path="neuro/:learnerId/:recordId/edit" element={<NeuroLegacyRedirect mode="edit" />} />
            <Route path="profiles/:learnerId/neuro/new" element={<NeuroLegacyRedirect mode="new" />} />
            <Route path="profiles/:learnerId/neuro/:recordId" element={<NeuroLegacyRedirect mode="detail" />} />
            <Route path="profiles/:learnerId/neuro/:recordId/edit" element={<NeuroLegacyRedirect mode="edit" />} />
            <Route path="profiles/:learnerId" element={<ProfilePage />} />
            <Route path="goals" element={<GoalsPage />} />
            <Route path="goals/new" element={<GoalFormPage />} />
            <Route path="scripts" element={<ScriptsPage />} />
            <Route path="scripts/new" element={<ScriptWizardPage />} />
            <Route path="scripts/:id" element={<ScriptDetailPage />} />
            <Route path="scenes" element={<SceneCenterPage />} />
            <Route path="scenes/projection" element={<SceneProjectionPage />} />
            <Route path="scenes/text" element={<SceneEditor type="text" />} />
            <Route path="scenes/image" element={<SceneEditor type="image" />} />
            <Route path="scenes/script" element={<ScriptScenePage />} />
            <Route path="scenes/script/:scriptId" element={<ScriptScenePage />} />
            <Route path="scenes/match" element={<SceneMatchPage />} />
            <Route path="scenes/match/selections/:selectionId" element={<SceneSelectionPage />} />
            <Route path="scenes/capture" element={<Navigate to="/scenes/match" replace />} />
            <Route path="scenes/tasks" element={<TasksPage />} />
            <Route path="scenes/tasks/:id" element={<TaskDetailPage />} />
            <Route path="scenes/tasks/:id/result" element={<TaskResultPage />} />
            <Route path="assets" element={<AssetsPage />} />
            <Route path="assets/:id" element={<AssetDetailPage />} />
            <Route path="records" element={<RecordsPage />} />
            <Route path="training/asset/:assetId" element={<TrainingPlayerPage />} />
            <Route path="training/package/:packageId" element={<TrainingPlayerPage />} />
            <Route path="training/demo" element={<TrainingPlayerPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BootstrapGate>
    </>
  )
}
