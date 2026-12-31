import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Bot,
  Boxes,
  Cable,
  CheckCircle2,
  Cloud,
  Database,
  FlaskConical,
  Link2,
  RefreshCw,
  Save,
  Server,
  Settings2,
  XCircle,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useIsAdmin } from '@/context/AuthContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import { DirectModelSettings } from '@/components/settings/DirectModelSettings'
import { FnirsSettings } from '@/components/settings/FnirsSettings'
import { DesktopGatewaySettings } from '@/components/settings/DesktopGatewaySettings'
import { DesktopSceneSettings } from '@/components/settings/DesktopSceneSettings'
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  InfoGrid,
  Input,
  SectionCard,
  Select,
  Tabs,
  Toggle,
} from '@/components/ui'
import { DEFAULT_SETTINGS } from '@/services'
import { apiRequest } from '@/services/http'
import { cn } from '@/lib/utils'
import type { AppSettings } from '@/types'

const modules = [
  { name: 'authService', label: '身份验证', endpoint: 'POST /auth/login · GET /auth/me' },
  { name: 'learnerService', label: '学员档案', endpoint: 'GET /learners · POST /learners' },
  { name: 'abilityProfileService', label: '能力画像', endpoint: 'POST /learners/{id}/profiles' },
  { name: 'trainingGoalService', label: '训练目标', endpoint: 'GET /training-goals · POST /training-goals' },
  { name: 'trainingScriptService', label: '训练脚本', endpoint: 'POST /training-scripts/generate' },
  { name: 'sceneGenerationService', label: '场景生成请求', endpoint: 'POST /scene-tasks' },
  { name: 'sceneTaskService', label: '任务状态查询', endpoint: 'GET /scene-tasks/{id}' },
  { name: 'sceneAssetService', label: '场景资产', endpoint: 'GET /scene-assets' },
  { name: 'uploadService', label: '文件上传', endpoint: 'POST /uploads · GET /uploads/{id}/content' },
  { name: 'evidenceService', label: '多模态证据 · 融合评分', endpoint: 'GET /evidence · POST /observation-samples · GET /learners/{id}/fusions' },
  { name: 'interactionFeedbackService', label: '交互评分 → 画像反馈', endpoint: 'POST /interaction-evidence · GET /learners/{id}/profile-feedbacks' },
]

const TAB_ITEMS = [
  { key: 'service', label: '3D场景生成服务', icon: <Boxes className="size-3.5" /> },
  { key: 'fnirs', label: '近红外管理', icon: <Database className="size-3.5" /> },
  { key: 'ai-model', label: '能力画像分析服务', icon: <Bot className="size-3.5" /> },
  { key: 'debug', label: '演示与调试', icon: <FlaskConical className="size-3.5" /> },
  { key: 'about', label: '接口与系统信息', icon: <Database className="size-3.5" /> },
  { key: 'gateway', label: 'AI 网关', icon: <Cloud className="size-3.5" /> },
]

const sceneConnectionLabel = {
  mock: '生成服务提供示例场景',
  unconfigured: '后端尚未配置场景生成服务',
  online: '场景生成服务连接正常',
  offline: '无法连接场景生成服务',
  unauthorized: '场景服务未接受当前凭据',
  unverified: '场景服务已响应，但无法确认其状态',
}

interface SceneQuickConnectResult {
  ok: boolean
  status: keyof typeof sceneConnectionLabel | 'invalid'
  message: string
  started: boolean
  checkedAt: string
}

export default function SettingsPage() {
  const { settings, updateSettings, resetDemoData } = useAppData()
  const { toast } = useToast()
  const isDesktop = typeof window !== 'undefined' && Boolean(window.xingyao)
  const isAdmin = useIsAdmin()
  const tabs = TAB_ITEMS.filter(({ key }) => {
    if (key === 'fnirs') return isAdmin && !isDesktop && import.meta.env.VITE_FNIRS_ENABLED !== 'false'
    if (key === 'ai-model') return isDesktop || isAdmin
    if (key === 'gateway') return isDesktop
    return true
  })
  const [searchParams, setSearchParams] = useSearchParams()
  const [form, setForm] = useState<AppSettings>(settings)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const sceneProbe = useAsyncAction()
  const [sceneConnection, setSceneConnection] = useState('')
  const [sceneConnectionOk, setSceneConnectionOk] = useState<boolean | null>(null)
  const [sceneQuickConnecting, setSceneQuickConnecting] = useState(false)

  async function checkSceneConnection() {
    try {
      const { status } = await sceneProbe.run(() =>
        apiRequest<{ status: keyof typeof sceneConnectionLabel }>('/health/scene-provider?probe=1'))
      setSceneConnection(sceneConnectionLabel[status] ?? sceneConnectionLabel.unverified)
      setSceneConnectionOk(status === 'online')
    } catch (cause) {
      setSceneConnection(errorMessage(cause))
      setSceneConnectionOk(false)
    }
  }

  // 网页版「一键直连」：由后端在运行本机的机器上按需建立 SSH 隧道并验证令牌
  async function quickConnectScene() {
    setSceneQuickConnecting(true)
    try {
      const result = await apiRequest<SceneQuickConnectResult>(
        '/health/scene-provider/quick-connect',
        { method: 'POST' },
        { timeoutMs: 60000 },
      )
      const message = result.message || sceneConnectionLabel[result.status as keyof typeof sceneConnectionLabel]
      setSceneConnection(message || '')
      setSceneConnectionOk(result.ok)
      toast(
        result.ok
          ? { title: '一键直连成功', description: message, tone: 'success' }
          : { title: '一键直连未完成', description: message, tone: 'warning' },
      )
    } catch (cause) {
      const message = errorMessage(cause)
      setSceneConnection(message)
      setSceneConnectionOk(false)
      toast({ title: '一键直连失败', description: message, tone: 'error' })
    } finally {
      setSceneQuickConnecting(false)
    }
  }

  useEffect(() => {
    setForm(settings)
  }, [settings])

  const tabParam = searchParams.get('tab')
  const activeTab = tabs.find((item) => item.key === tabParam)?.key ?? 'service'
  const selectTab = (key: string) => setSearchParams({ tab: key })

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    if (errors[key as string]) setErrors((previous) => ({ ...previous, [key]: '' }))
  }

  const isUrl = (value: string) => {
    const trimmed = value.trim()
    if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return true
    // 允许同源相对路径（如桌面端默认的 /api/v1）；排除 // 协议相对地址与 /\ 绕过，
    // javascript:、data: 等危险 scheme 不以 / 或 http(s) 开头，同样被拒绝。
    return /^\/(?![/\\])[^\s]*$/.test(trimmed)
  }

  const save = async () => {
    const nextErrors: Record<string, string> = {}
    if (form.apiMode === 'live') {
      if (!isUrl(form.apiBaseUrl)) nextErrors.apiBaseUrl = '请填写有效的 HTTP(S) 地址或以 / 开头的同源路径'
      if (!isUrl(form.uploadUrl)) nextErrors.uploadUrl = '请填写有效的上传地址或以 / 开头的同源路径'
    }
    if (form.requestTimeout < 5000 || form.requestTimeout > 120000) {
      nextErrors.requestTimeout = '请求超时需在 5000–120000 毫秒之间'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      toast({ tone: 'error', title: '请检查服务配置' })
      return
    }

    setSaving(true)
    const modeChanged = form.apiMode !== settings.apiMode
    updateSettings({ ...form, requestTimeout: Number(form.requestTimeout) })
    setSaving(false)
    toast({
      title: '系统配置已保存',
      description:
        form.apiMode === 'live'
          ? modeChanged
            ? '正在尝试连接真实 API 服务。'
            : '后续请求将使用新的服务地址。'
          : '当前使用本地数据服务。',
    })
  }

  const restoreDefaults = () => {
    setForm({ ...DEFAULT_SETTINGS })
    setErrors({})
    toast({ tone: 'info', title: '已恢复默认配置', description: '点击“保存平台配置”后生效。' })
  }

  const resetData = async () => {
    setResetting(true)
    try {
      await resetDemoData()
      setResetOpen(false)
      toast({ title: '数据已重置', description: '学员、脚本与场景任务已恢复为初始数据。' })
    } catch (cause) {
      toast({ tone: 'error', title: '重置失败', description: errorMessage(cause) })
    } finally {
      setResetting(false)
    }
  }

  if (!isAdmin) {
    const preview = settings.apiMode === 'mock'
    return (
      <div className="animate-fade-up mx-auto w-full max-w-page space-y-5">
        <PageHeader title="工作区设置" />
        <SectionCard title={preview ? '本地体验' : '正式工作区'} icon={<Database />}>
          <div className="flex flex-wrap items-center gap-3">
            {preview ? (
              <>
                <Button onClick={() => updateSettings({ apiMode: 'live' })}>返回正式工作区</Button>
                <Button variant="outline" onClick={() => setResetOpen(true)}>重置本地体验数据</Button>
              </>
            ) : (
              <>
                <Button icon={<RefreshCw />} loading={sceneProbe.pending} onClick={checkSceneConnection}>
                  检查场景生成服务
                </Button>
                <span role="status" className="text-label text-ink-700">{sceneConnection}</span>
              </>
            )}
          </div>
        </SectionCard>
        <ConfirmDialog
          open={resetOpen}
          title="重置本地体验数据"
          description="所有当前修改（学员档案、能力记录、训练脚本、场景任务与资产）将恢复为初始数据，且无法撤销。"
          confirmLabel="确认重置"
          tone="danger"
          onConfirm={resetData}
          onClose={() => setResetOpen(false)}
          loading={resetting}
        />
      </div>
    )
  }

  return (
    <div className="animate-fade-up mx-auto w-full max-w-page space-y-5">
      <PageHeader
        title="系统设置"
        description="管理服务地址、运行模式和调试选项。"
        actions={(activeTab === 'service' || activeTab === 'debug') && (
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={<Save />} onClick={save} loading={saving}>
              保存平台配置
            </Button>
          </div>
        )}
      />

      <Tabs className="settings-tabs" items={tabs} value={activeTab} onChange={selectTab} />
      {activeTab === 'fnirs' && isAdmin && <FnirsSettings />}

      {activeTab === 'service' && (
        <>
          {isDesktop && <DesktopSceneSettings />}
          {!isDesktop && settings.apiMode === 'live' && (
            <SectionCard title="场景生成服务连接" icon={<Server />}>
              <div className="flex flex-wrap items-center gap-3">
                {isAdmin && (
                  <Button
                    variant="outline"
                    icon={<Cable />}
                    loading={sceneQuickConnecting}
                    disabled={sceneProbe.pending || sceneQuickConnecting}
                    onClick={() => void quickConnectScene()}
                  >
                    一键直连
                  </Button>
                )}
                <Button
                  variant="outline"
                  icon={<RefreshCw />}
                  loading={sceneProbe.pending}
                  disabled={sceneQuickConnecting}
                  onClick={() => void checkSceneConnection()}
                >
                  检查连接
                </Button>
                {sceneConnection && (
                  <p role="status" className="flex items-center gap-1.5 text-label text-ink-600">
                    {sceneConnectionOk === true && <CheckCircle2 className="size-3.5 text-success-600" />}
                    {sceneConnectionOk === false && <XCircle className="size-3.5 text-warning-600" />}
                    {sceneConnection}
                  </p>
                )}
              </div>
              {isAdmin && (
                <p className="mt-3 text-caption leading-5 text-ink-400">
                  一键直连由后端在运行本服务的机器上按需建立到 GPU 服务器的 SSH 隧道（如 127.0.0.1:8100 → 8100），并验证访问令牌；需要该机器已配置 SSH 密钥免密登录，仅对指向本机回环地址的服务地址生效。
                </p>
              )}
            </SectionCard>
          )}

          <SectionCard
            title="数据工作区"
            description="选择使用本地数据或连接平台后端 API。"
            icon={<Settings2 />}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                {
                  value: 'mock' as const,
                  title: '本地体验',
                  badge: '本地数据',
                  description: '使用本地数据，完整呈现业务流程与任务状态变化。',
                  points: ['无需后端服务', '支持模拟成功与失败', '仅当前标签页'],
                  icon: FlaskConical,
                },
                {
                  value: 'live' as const,
                  title: '正式工作区',
                  badge: '外部服务',
                  description: '通过 HTTP 请求访问已配置的服务地址，由服务层统一处理错误与超时。',
                  points: ['支持异步任务状态查询', '可获取场景结果引用', '需可访问的服务地址'],
                  icon: Server,
                },
              ].map((option) => {
                const Icon = option.icon
                const selected = form.apiMode === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => update('apiMode', option.value)}
                    className={cn(
                      'rounded-xl border p-4 text-left transition',
                      selected
                        ? 'border-brand-300 bg-brand-50/40 ring-2 ring-brand-500/10'
                        : 'border-line hover:border-brand-200',
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={cn(
                          'flex size-9 items-center justify-center rounded-lg',
                          selected ? 'bg-brand-600 text-white' : 'bg-ink-50 text-ink-500',
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <span
                        className={cn(
                          'mt-1 flex size-4 items-center justify-center rounded-full border',
                          selected ? 'border-brand-600' : 'border-line-strong',
                        )}
                      >
                        {selected && <span className="size-2 rounded-full bg-brand-600" />}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <p className="text-label font-semibold text-ink-900">{option.title}</p>
                      <Badge tone={selected ? 'brand' : 'neutral'}>{option.badge}</Badge>
                    </div>
                    <p className="mt-1 text-caption leading-5 text-ink-400">{option.description}</p>
                    <ul className="mt-2 space-y-1">
                      {option.points.map((point) => (
                        <li key={point} className="flex gap-1.5 text-caption leading-5 text-ink-500">
                          <span className="mt-2 size-1 shrink-0 rounded-full bg-brand-400" />
                          {point}
                        </li>
                      ))}
                    </ul>
                  </button>
                )
              })}
            </div>
          </SectionCard>

          <details className="rounded-card border border-line bg-white p-4" open={Object.values(errors).some(Boolean) || undefined}>
            <summary className="cursor-pointer text-label font-semibold text-ink-800">
              <Link2 className="mx-2 inline size-4" />平台地址与超时设置
            </summary>
            <div className="grid gap-4 pt-4 sm:grid-cols-2">
              <Field
                label="API 基础地址"
                hint="例如：http://localhost:4000/api/v1，或同源路径 /api/v1"
                error={errors.apiBaseUrl}
                className="sm:col-span-2"
              >
                <Input
                  value={form.apiBaseUrl}
                  onChange={(event) => update('apiBaseUrl', event.target.value)}
                  placeholder="http://localhost:4000/api/v1"
                />
              </Field>
              <Field
                label="文件上传服务地址"
                hint="图片等大文件先上传，再将引用提交给生成服务。"
                error={errors.uploadUrl}
                className="sm:col-span-2"
              >
                <Input
                  value={form.uploadUrl}
                  onChange={(event) => update('uploadUrl', event.target.value)}
                  placeholder="http://localhost:4000/api/v1/uploads"
                />
              </Field>
              <Field
                label="请求超时（毫秒）"
                hint="建议 15000–60000 毫秒。"
                error={errors.requestTimeout}
              >
                <Input
                  type="number"
                  min={5000}
                  max={120000}
                  step={1000}
                  value={form.requestTimeout}
                  onChange={(event) => update('requestTimeout', Number(event.target.value))}
                />
              </Field>
              <Field label="当前生效状态">
                <div className="flex h-10 items-center gap-2 rounded-lg border border-line bg-ink-50/60 px-3.5">
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      settings.apiMode === 'mock' ? 'bg-warning-500' : 'bg-success-500',
                    )}
                  />
                  <span className="text-label text-ink-600">
                    {settings.apiMode === 'mock' ? '本地体验' : '正式工作区'}
                  </span>
                </div>
              </Field>
            </div>
          </details>
        </>
      )}

      {activeTab === 'ai-model' && <DirectModelSettings demoMode={settings.apiMode === 'mock'} />}
      {activeTab === 'gateway' && isDesktop && <DesktopGatewaySettings />}

      {activeTab === 'debug' && (
        <>
          <SectionCard
            title="演示行为"
            description="这些选项用于调整本地模拟服务的行为。"
            icon={<FlaskConical />}
          >
            <div className="space-y-4">
              <Toggle
                checked={form.simulateFailure}
                onChange={(checked) => update('simulateFailure', checked)}
                label="模拟场景生成失败"
                description="开启后，新提交的场景任务会在数秒后模拟失败，便于查看错误状态；在失败任务上点击重新生成可体验恢复流程。"
              />
              <div className="border-t border-line pt-4">
                <Field label="模拟服务响应延迟" hint="影响模拟服务的等待时间，便于查看加载状态。">
                  <Select
                    value={String(form.simulateDelay)}
                    onChange={(event) => update('simulateDelay', Number(event.target.value))}
                  >
                    <option value="400">快速（0.4 秒）</option>
                    <option value="900">标准（0.9 秒）</option>
                    <option value="1500">较慢（1.5 秒）</option>
                    <option value="2500">演示加载（2.5 秒）</option>
                  </Select>
                </Field>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="平台配置" icon={<RefreshCw />}>
            <Button variant="outline" onClick={restoreDefaults}>恢复默认配置</Button>
          </SectionCard>
        </>
      )}

      {activeTab === 'about' && (
        <>
          <SectionCard
            title="服务模块清单"
            description="各服务模块通过统一服务层访问；生成服务模式由后端单独配置。"
            icon={<Database />}
          >
            <div className="overflow-hidden rounded-lg border border-line">
              {modules.map((module) => (
                <div
                  key={module.name}
                  className="flex flex-col gap-1 border-b border-line/70 px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-3"
                >
                  <span className="w-52 shrink-0 font-mono text-caption text-ink-700">
                    {module.name}
                  </span>
                  <span className="w-24 shrink-0 text-label text-ink-500">{module.label}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-caption text-ink-400">
                    {module.endpoint}
                  </span>
                  <Badge tone="success">已接入</Badge>
                </div>
              ))}
            </div>
            <p className="mt-3 text-caption leading-5 text-ink-400">
              接口路径与后端 /api/v1 保持一致。数据模式与生成服务模式由前端设置和后端环境变量分别管理，两者互不绑定。
            </p>
          </SectionCard>

          <SectionCard
            title="系统信息"
            description="当前运行环境的只读信息。"
            icon={<Settings2 />}
          >
            <InfoGrid
              columns={2}
              items={[
                { label: '产品名称', value: '星耀童行 · 3D 场景辅助训练系统' },
                { label: '原型版本', value: 'v0.2.0' },
                { label: '运行模式', value: form.apiMode === 'mock' ? '演示模式' : '真实 API 模式' },
                { label: '数据存储', value: form.apiMode === 'mock' ? '浏览器本地存储' : 'PostgreSQL（后端 API）' },
                { label: '身份验证', value: form.apiMode === 'mock' ? '演示模式（无鉴权）' : 'HttpOnly Cookie 会话' },
                { label: '生成服务', value: '由后端环境变量配置（mock / real）' },
                { label: '当前请求超时', value: `${form.requestTimeout} 毫秒` },
                { label: '上传格式', value: 'JPG / PNG / WebP，单张不超过 2 MB' },
              ]}
            />
          </SectionCard>
        </>
      )}


    </div>
  )
}
