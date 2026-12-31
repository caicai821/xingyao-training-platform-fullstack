import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Cloud,
  FolderOpen,
  Loader2,
  PlugZap,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import { Button, Field, Input, SectionCard, Toggle } from '@/components/ui'
import { Alert, Badge, Skeleton, SkeletonText } from '@/components/ui/feedback'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'

type TestState =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'ok'; message: string; detail?: string }
  | { status: 'fail'; message: string; detail?: string }

/**
 * 桌面版 AI 网关配置。
 *
 * 客户只保存网关地址与客户令牌；厂家 API Key 留在 Worker Secrets。
 * 手写 / 语音 / 动作分析走后端 llm 模式，图生 3D 参考图先上传到网关 R2。
 */
export function DesktopGatewaySettings() {
  const bridge = typeof window !== 'undefined' ? window.xingyao : undefined
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [baseUrl, setBaseUrl] = useState('')
  const [chatModel, setChatModel] = useState('')
  const [asrModel, setAsrModel] = useState('')
  const [syncScene, setSyncScene] = useState(true)
  const [token, setToken] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [savedTokenKind, setSavedTokenKind] = useState<'none' | 'os' | 'base64'>('none')
  const [test, setTest] = useState<TestState>({ status: 'idle' })
  const [saving, setSaving] = useState(false)
  const [restarting, setRestarting] = useState(false)

  useEffect(() => {
    if (!bridge) {
      setLoading(false)
      return
    }
    let alive = true
    bridge
      .getAiConfig()
      .then((config) => {
        if (!alive) return
        setBaseUrl(config.baseUrl)
        setChatModel(config.chatModel)
        setAsrModel(config.asrModel)
        setSyncScene(config.syncScene)
        setHasToken(config.hasToken)
        setSavedTokenKind(config.tokenSealedKind)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [bridge])

  if (!bridge) return null

  const configured = Boolean(baseUrl.trim())
  const effectiveHasToken = hasToken || token.trim().length > 0
  const ready = configured && effectiveHasToken

  const runTest = async () => {
    setTest({ status: 'testing' })
    try {
      const result = await bridge.testAiConfig({
        baseUrl,
        token: token.trim() ? token.trim() : undefined,
      })
      setTest({ status: result.ok ? 'ok' : 'fail', message: result.message, detail: result.detail })
    } catch (cause) {
      setTest({ status: 'fail', message: errorMessage(cause) })
    }
  }

  const save = async () => {
    const url = baseUrl.trim()
    if (!/^https?:\/\//i.test(url)) {
      toast({ tone: 'error', title: '网关地址无效', description: '请填写以 http:// 或 https:// 开头的地址。' })
      return
    }
    if (!chatModel.trim()) {
      toast({ tone: 'error', title: '请填写对话模型', description: '手写与动作分析会调用视觉模型，模型名不能为空。' })
      return
    }
    if (!effectiveHasToken) {
      toast({ tone: 'error', title: '请填写客户令牌', description: '令牌由服务商在网关管理端签发。' })
      return
    }

    setSaving(true)
    try {
      const saved = await bridge.saveAiConfig({
        baseUrl: url,
        chatModel: chatModel.trim(),
        asrModel: asrModel.trim(),
        syncScene,
        token: token.trim() ? token.trim() : undefined,
      })
      setHasToken(saved.hasToken)
      setSavedTokenKind(saved.tokenSealedKind)
      setToken('')
      toast({
        title: 'AI 网关已保存并重启后台服务',
        description: syncScene
          ? '3D 场景生成已启用网关接入。'
          : '桌面端生成请求将使用「3D场景生成服务」中的配置。',
        tone: 'success',
      })
    } catch (cause) {
      toast({ tone: 'error', title: '保存失败', description: errorMessage(cause) })
    } finally {
      setSaving(false)
    }
  }

  const restart = async () => {
    setRestarting(true)
    try {
      await bridge.restartBackend()
      toast({ title: '后台服务已重启', description: '页面即将重新加载。', tone: 'success' })
      // 重启后后端进程与连接状态已变化，刷新页面确保重新建立会话与数据
      setTimeout(() => window.location.reload(), 600)
    } catch (cause) {
      toast({ tone: 'error', title: '重启失败', description: errorMessage(cause) })
    } finally {
      setRestarting(false)
    }
  }

  return (
    <SectionCard
      title="AI 网关（厂家 API）"
      description="客户端只保存网关地址与客户令牌；厂家 API Key 留在网关，按客户限额与停用。"
      icon={<Cloud />}
      actions={
        <div className="flex items-center gap-2">
          <Badge tone={configured ? (ready ? 'brand' : 'warning') : 'neutral'}>
            {configured ? (ready ? '已配置' : '令牌缺失') : '未配置'}
          </Badge>
          <Button variant="ghost" size="sm" icon={<FolderOpen />} onClick={() => bridge.openLogs()}>
            日志
          </Button>
        </div>
      }
    >
      {loading ? (
        <div className="space-y-4 p-1">
          <SkeletonText lines={2} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-16 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="网关地址"
              hint="Cloudflare Worker 地址，末尾不要带 /v1 或 /jobs"
              className="sm:col-span-2"
            >
              <Input
                value={baseUrl}
                placeholder="https://xingyao-ai-gateway.example.workers.dev"
                onChange={(event) => {
                  setBaseUrl(event.target.value)
                  setTest({ status: 'idle' })
                }}
              />
            </Field>
            <Field
              label="客户令牌"
              hint={
                hasToken
                  ? `已保存（${savedTokenKind === 'os' ? '系统加密' : '本地编码'}），留空表示保持不变`
                  : '服务商签发的 xy_ 开头令牌'
              }
              className="sm:col-span-2"
            >
              <Input
                type="password"
                value={token}
                autoComplete="off"
                placeholder={hasToken ? '••••••••（已保存）' : '粘贴客户令牌'}
                onChange={(event) => {
                  setToken(event.target.value)
                  setTest({ status: 'idle' })
                }}
              />
            </Field>
            <Field
              label="对话模型"
              hint="需支持视觉输入（手写图片、动作抽帧）"
            >
              <Input
                value={chatModel}
                placeholder="例如 qwen-vl-max"
                onChange={(event) => setChatModel(event.target.value)}
              />
            </Field>
            <Field label="语音模型" hint="可留空；由网关转发到厂家 ASR 的默认模型">
              <Input
                value={asrModel}
                placeholder="例如 whisper-1"
                onChange={(event) => setAsrModel(event.target.value)}
              />
            </Field>
          </div>

          <Toggle
            checked={syncScene}
            onChange={setSyncScene}
            label="同时用于 3D 场景生成"
            description="开启后通过网关发送 3D 生成请求（/jobs）。关闭后使用「3D场景生成服务」中配置的地址。"
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={test.status === 'testing' ? <Loader2 className="animate-spin" /> : <PlugZap />}
              onClick={runTest}
              disabled={test.status === 'testing' || !baseUrl.trim()}
            >
              测试连接
            </Button>
            <Button size="sm" icon={<CheckCircle2 />} onClick={save} loading={saving}>
              保存网关配置、重启后台并刷新页面
            </Button>
            <Button variant="ghost" size="sm" icon={<RefreshCw />} onClick={restart} loading={restarting}>
              重启后台并刷新页面
            </Button>
          </div>

          {test.status === 'ok' && (
            <Alert
              tone="success"
              title={test.message}
              description={test.detail || '网关健康检查通过。'}
            />
          )}
          {test.status === 'fail' && (
            <Alert
              tone="warning"
              title={test.message}
              description={
                test.detail ||
                '请检查 Worker 是否已部署、地址是否可达，以及网络是否能访问 Cloudflare。'
              }
            />
          )}

          <div className="flex items-center gap-2 rounded-lg border border-line bg-ink-50/50 px-3 py-2 text-[12px] text-ink-500">
            {ready ? (
              <>
                <CheckCircle2 className="size-3.5 text-success-600" />
                网关令牌已就绪；保存后后端会重启并加载新配置。
              </>
            ) : (
              <>
                <XCircle className="size-3.5 text-warning-600" />
                填写网关地址和客户令牌后即可接入。
              </>
            )}
          </div>

          <Alert
            tone="info"
            title="能力范围"
            description="在「能力画像分析服务」中启用直连后，采集分析、画像综合和脚本生成使用直连配置。使用网关生成 3D 时，参考图会先上传到网关再交给厂家读取。"
          />
        </div>
      )}
    </SectionCard>
  )
}
