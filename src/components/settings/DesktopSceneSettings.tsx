import { useEffect, useState } from 'react'
import { Boxes, Cable, CheckCircle2, ExternalLink, FolderOpen, Loader2, PlugZap, RefreshCw, XCircle } from 'lucide-react'
import { Button, Field, Input, SectionCard, Select } from '@/components/ui'
import { Alert, Badge, Skeleton, SkeletonText } from '@/components/ui/feedback'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'

type TestState =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'ok'; message: string; detail?: string }
  | { status: 'fail'; message: string; detail?: string }

/** 桌面版 3D 场景生成配置，可直连混元世界（HunyuanWorld-1.0）适配器。 */
export function DesktopSceneSettings() {
  const bridge = typeof window !== 'undefined' ? window.xingyao : undefined
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<'mock' | 'real'>('mock')
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [savedTokenKind, setSavedTokenKind] = useState<'none' | 'os' | 'base64'>('none')
  const [sshPassword, setSshPassword] = useState('')
  const [hasPresetToken, setHasPresetToken] = useState(false)
  const [needsPassword, setNeedsPassword] = useState(false)
  const [test, setTest] = useState<TestState>({ status: 'idle' })
  const [saving, setSaving] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [restarting, setRestarting] = useState(false)

  useEffect(() => {
    if (!bridge) {
      setLoading(false)
      return
    }
    let alive = true
    bridge
      .getSceneConfig()
      .then((config) => {
        if (!alive) return
        setMode(config.mode)
        setUrl(config.url)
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

  // 「真实模式」需要地址 + 令牌同时就位，后端才会真正调用混元世界适配器。
  // 缺任一项时不能显示为已接通，否则用户会以为 3D 任务走的是真实模型。
  const effectiveHasToken = hasToken || token.trim().length > 0 || hasPresetToken
  const realReady = Boolean(url.trim()) && effectiveHasToken
  const ready = mode === 'mock' || realReady

  const quickConnect = async () => {
    setConnecting(true)
    setTest({ status: 'testing' })
    try {
      const result = await bridge.quickConnectScene({ sshPassword, token: token.trim() })
      setMode('real')
      setUrl(result.url)
      setHasPresetToken(Boolean(result.hasPresetToken))
      setNeedsPassword(Boolean(result.needsPassword))
      setSshPassword('')
      setTest({ status: result.ok ? 'ok' : 'fail', message: result.message || '一键直连未完成' })
    } catch (cause) {
      setTest({ status: 'fail', message: errorMessage(cause) })
    } finally {
      setConnecting(false)
    }
  }

  const runTest = async () => {
    setTest({ status: 'testing' })
    try {
      const result = await bridge.testSceneConfig({
        url,
        token: token.trim() || undefined,
        usePresetToken: hasPresetToken,
      })
      setTest({ status: result.ok ? 'ok' : 'fail', message: result.message, detail: result.detail })
    } catch (cause) {
      setTest({ status: 'fail', message: errorMessage(cause) })
    }
  }

  const save = async () => {
    if (mode === 'real' && !url.trim()) {
      toast({ tone: 'error', title: '请填写服务地址', description: '真实模式下需要 3D 服务地址才能提交任务。' })
      return
    }
    setSaving(true)
    try {
      const saved = await bridge.saveSceneConfig({
        mode,
        url: url.trim(),
        token: token.trim() ? token.trim() : undefined,
        usePresetToken: hasPresetToken,
      })
      setHasToken(saved.hasToken)
      setSavedTokenKind(saved.tokenSealedKind)
      setToken('')
      setHasPresetToken(false)
      toast({
        title: '已保存并重启后台服务',
        description:
          saved.mode === 'mock'
            ? '已切换为演示模式，场景任务使用本地演示产物。'
            : saved.hasToken && url.trim()
              ? '3D 场景生成已指向服务器上的混元世界模型。'
              : '已切到真实模式，但地址或令牌还不完整，提交 3D 任务会被拒绝。',
        tone: saved.mode === 'real' && !(saved.hasToken && url.trim()) ? 'warning' : 'success',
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
    } catch (cause) {
      toast({ tone: 'error', title: '重启失败', description: errorMessage(cause) })
    } finally {
      setRestarting(false)
    }
  }

  return (
    <SectionCard
      title="桌面端生成配置"
      description="选择场景生成模式，配置混元世界（HunyuanWorld-1.0）适配器。"
      icon={<Boxes />}
      actions={
        <div className="flex items-center gap-2">
          <Badge tone={mode === 'mock' ? 'neutral' : ready ? 'brand' : 'warning'}>
            {mode === 'mock' ? '演示产物' : ready ? '真实模型' : '真实模型 · 未配置'}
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
            <Field label="生成模式" hint="演示模式不依赖服务器，产物为本地示例模型">
              <Select
                value={mode}
                onChange={(event) => {
                  setMode(event.target.value as 'mock' | 'real')
                  setTest({ status: 'idle' })
                }}
              >
                <option value="mock">演示模式（本地产物）</option>
                <option value="real">真实模型（服务器上的混元世界）</option>
              </Select>
            </Field>
            <Field label="连接状态">
              <div className="flex h-10 items-center gap-2 rounded-lg border border-line bg-ink-50/40 px-3 text-[12px] text-ink-500">
                {mode === 'real' ? (
                  effectiveHasToken ? (
                    <>
                      <CheckCircle2 className="size-3.5 text-success-600" />
                      {hasPresetToken && !hasToken && !token.trim()
                        ? '已填入本机预设（待保存）'
                        : `Token 已就绪（${hasToken ? (savedTokenKind === 'os' ? '系统加密' : '本地编码') : '待保存'}）`}
                    </>
                  ) : (
                    <>
                      <XCircle className="size-3.5 text-warning-600" />
                      尚未填写访问令牌
                    </>
                  )
                ) : (
                  <>
                    <CheckCircle2 className="size-3.5 text-ink-400" />
                    不需要服务器
                  </>
                )}
              </div>
            </Field>
          </div>

          <Field
            label="服务地址"
            hint="通过 SSH 隧道连接时，使用 http://127.0.0.1:8100/api/v1"
            className="sm:max-w-[560px]"
          >
            <Input
              value={url}
              placeholder="https://gpu.example.com/api/v1"
              onChange={(event) => {
                setUrl(event.target.value)
                setTest({ status: 'idle' })
              }}
            />
          </Field>

          <Field
            label="访问令牌"
            hint={
              hasToken
                ? '已保存过令牌，留空表示继续使用原令牌'
                : '与服务器适配器 .env 中的 PROVIDER_TOKEN 保持一致'
            }
            className="sm:max-w-[560px]"
          >
            <Input
              type="password"
              value={token}
              autoComplete="off"
              placeholder={
                hasPresetToken && !token.trim()
                  ? '••••••••（本机预设）'
                  : hasToken ? '••••••••（已保存）' : '粘贴访问令牌'
              }
              onChange={(event) => {
                setToken(event.target.value)
                setTest({ status: 'idle' })
              }}
            />
          </Field>

          {needsPassword && (
            <Field
              label="SSH 登录密码"
              hint="填写后再点「一键直连」，首次连接成功后会在本机加密保存。"
              className="sm:max-w-[560px]"
            >
              <Input
                type="password"
                autoComplete="off"
                disabled={saving}
                value={sshPassword}
                onChange={(event) => setSshPassword(event.target.value)}
              />
            </Field>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {typeof bridge.quickConnectScene === 'function' && (
              <Button
                variant="outline"
                size="sm"
                icon={<Cable />}
                onClick={() => void quickConnect()}
                loading={connecting}
                disabled={saving || restarting || test.status === 'testing' || (needsPassword && !sshPassword)}
              >
                一键直连
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              icon={test.status === 'testing' && !connecting ? <Loader2 className="animate-spin" /> : <PlugZap />}
              onClick={runTest}
              disabled={test.status === 'testing' || connecting || !url.trim()}
            >
              测试连接
            </Button>
            <Button size="sm" icon={<CheckCircle2 />} onClick={save} loading={saving}>
              保存并生效
            </Button>
            <Button variant="ghost" size="sm" icon={<RefreshCw />} onClick={restart} loading={restarting}>
              重启后台服务
            </Button>
          </div>

          {test.status === 'ok' && (
            <Alert tone="success" title={test.message} description={test.detail || '适配器已就绪，可以提交 3D 场景任务。'} />
          )}
          {test.status === 'fail' && (
            <Alert
              tone="warning"
              title={test.message}
              description={
                test.detail ||
                '请检查服务器是否已运行适配器、防火墙是否放行端口，以及令牌是否与服务器配置一致。'
              }
            />
          )}

          <Alert
            tone="info"
            title="场景里为什么没有人"
            description="默认只生成空场景：同一间教室、固定布局的素材才适合反复用于训练，画面出现人物会带来表情、姿态、人数的不可控差异。训练脚本里的角色描述（如「老师蹲下身等待」）不会进入画面。"
          />

          {mode === 'real' && !ready && (
            <Alert
              tone="warning"
              title="真实模式尚未配置完成"
              description={
                url.trim()
                  ? '还差访问令牌。令牌需与服务器适配器 .env 中的 PROVIDER_TOKEN 一致，缺失时提交 3D 任务会被拒绝（PROVIDER_NOT_CONFIGURED），不会自动退回演示产物。'
                  : '请填写 3D 服务地址（形如 https://<服务器地址>/api/v1）。配置不完整时提交 3D 任务会被拒绝，不会自动退回演示产物。'
              }
            />
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-ink-400">
            <ExternalLink className="size-3" />
            「一键直连」启动的隧道在后台运行，退出软件时会自动断开。
          </p>
        </div>
      )}
    </SectionCard>
  )
}
