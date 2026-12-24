import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { BrandMark } from '@/components/brand/BrandMark'
import { useAppData } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
// 登录 / 初始化引导 / 404 保持静态：它们是首屏或兜底路径，不应再等一次网络往返。
import LoginPage from '@/pages/LoginPage'
import SetupPage from '@/pages/SetupPage'
import NotFoundPage from '@/pages/NotFoundPage'
import { apiRequest } from '@/services/http'
import { neuroEditHref, neuroNewHref, neuroRecordHref } from '@/lib/neuroRoutes'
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

  if (settings.apiMode !== 'live') return children ?? <AppLayout />
  if (status === 'loading') return <AuthCheckingScreen />
  if (status !== 'authenticated') {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }
  return children ?? <AppLayout />
}

function LoginRoute() {
  const { settings } = useAppData()
  const { status } = useAuth()
  if (settings.apiMode === 'live') {
    if (status === 'loading') return <AuthCheckingScreen />
    if (status === 'authenticated') return <Navigate to="/dashboard" replace />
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

function NeuroLegacyRedirect({ mode }: { mode: 'new' | 'detail' | 'edit' }) {
  const { learnerId = '', recordId = '' } = useParams()
  const { search } = useLocation()
  const { services } = useAppData()
  const requestedModality: NeuroModality = new URLSearchParams(search).get('modality') === 'bci'
    ? 'bci'
    : 'fnirs'
  const [target, setTarget] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    if (mode === 'new') {
      setTarget(neuroNewHref(learnerId, requestedModality))
      return () => {
        alive = false
      }
    }
    void services.neuro
      .get(recordId)
      .then((record) => {
        if (!alive) return
        const modality = record?.modality ?? requestedModality
        setTarget(
          mode === 'edit'
            ? neuroEditHref(learnerId, recordId, modality)
            : neuroRecordHref(learnerId, recordId, modality),
        )
      })
      .catch(() => {
        if (!alive) return
        setTarget(
          mode === 'edit'
            ? neuroEditHref(learnerId, recordId, requestedModality)
            : neuroRecordHref(learnerId, recordId, requestedModality),
        )
      })
    return () => {
      alive = false
    }
  }, [learnerId, mode, recordId, requestedModality, services])

  if (!target) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-label text-ink-500">
        正在打开报告…
      </div>
    )
  }
  return <Navigate to={target} replace />
}

export default function App() {
  return (
    <>
      <ScrollToTop />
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
            <Route path="profiles/collect" element={<AbilityCollectPage />} />
            <Route path="profiles/collect/multimodal" element={<AbilityMultimodalPage />} />
            <Route path="profiles/collect/:kind" element={<AbilitySamplePage />} />
            <Route path="profiles/reference" element={<AbilityReferencePage />} />
            <Route path="profiles/reference/test" element={<PsychTestPage />} />
            <Route path="profiles/analysis" element={<AbilityAnalysisPage />} />
            <Route path="neuro" element={<Navigate to="/neuro/fnirs" replace />} />
            <Route path="neuro/fnirs" element={<NeuroRecordsPage modality="fnirs" />} />
            <Route path="neuro/bci" element={<NeuroRecordsPage modality="bci" />} />
            <Route path="neuro/fnirs/:learnerId/new" element={<NeuroRecordFormPage />} />
            <Route path="neuro/bci/:learnerId/new" element={<NeuroRecordFormPage />} />
            <Route path="neuro/fnirs/:learnerId/:recordId" element={<NeuroRecordDetailPage />} />
            <Route path="neuro/bci/:learnerId/:recordId" element={<NeuroRecordDetailPage />} />
            <Route path="neuro/fnirs/:learnerId/:recordId/edit" element={<NeuroRecordFormPage />} />
            <Route path="neuro/bci/:learnerId/:recordId/edit" element={<NeuroRecordFormPage />} />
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
            <Route path="scenes/text" element={<TextScenePage />} />
            <Route path="scenes/image" element={<ImageScenePage />} />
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
