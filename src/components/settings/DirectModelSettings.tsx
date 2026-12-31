import { useEffect, useState } from 'react'
import { Bot, Cable, PlugZap, Save } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, SectionCard, SkeletonText } from '@/components/ui'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { modelSettingsApi } from '@/services/modelSettings'
import type { ModelConnectionTest, ModelSettings, ModelSettingsInput } from '@/types/modelSettings'

function modelForm(config: ModelSettings): ModelSettingsInput {
  return {
    baseUrl: config.baseUrl,
    model: config.model,
    asrPath: config.asrPath,
    asrModel: config.asrModel,
    apiKey: '',
  }
}

export function DirectModelSettings({ demoMode }: { demoMode: boolean }) {
  const desktop = window.xingyao
  const service = desktop ?? modelSettingsApi
  const { toast } = useToast()
  const [saved, setSaved] = useState<ModelSettings | null>(null)
  const [form, setForm] = useState<ModelSettingsInput | null>(null)
  const [loadError, setLoadError] = useState('')
  const [pending, setPending] = useState<'quick' | 'preset' | 'test' | 'save' | 'disable' | null>(null)
  const [test, setTest] = useState<ModelConnectionTest | null>(null)
  const [usePresetKey, setUsePresetKey] = useState(false)
  const canQuickConnect = !desktop

  useEffect(() => {
    let active = true
    service.getDirectModelConfig().then((config) => {
      if (!active) return
      setSaved(config)
      setForm(modelForm(config))
    }).catch((cause) => {
      if (active) setLoadError(errorMessage(cause))
    })
    return () => { active = false }
  }, [service])

  const update = (key: keyof ModelSettingsInput, value: string) => {
    setForm((current) => current && { ...current, [key]: value })
    if (key === 'baseUrl') setUsePresetKey(false)
    setTest(null)
  }

  const fillPreset = async () => {
    if (!desktop || !form || pending) return
    setPending('preset')
    setTest(null)
    try {
      const { hasPresetKey, ...preset } = await desktop.getDirectModelPreset()
      const keepKey =
        form.baseUrl.trim().replace(/\/+$/, '') === preset.baseUrl ? form.apiKey : ''
      setForm({ ...preset, apiKey: keepKey })
      setUsePresetKey(hasPresetKey)
      toast(
        hasPresetKey || keepKey
          ? { tone: 'success', title: '已填入模型直连预设' }
          : {
              tone: 'info',
              title: '已填入默认分析配置',
              description: '首次使用请填写分析服务的 API Key。',
            },
      )
    } catch (cause) {
      setTest({ ok: false, message: errorMessage(cause) })
    } finally {
      setPending(null)
    }
  }

  const quickConnectQwen = async () => {
    if (!form || pending || desktop) return
    setPending('quick')
    setTest(null)
    try {
      const result = await modelSettingsApi.quickConnectDirectModel()
      if (result.config) {
        setSaved(result.config)
        setForm(modelForm(result.config))
        setUsePresetKey(false)
      } else if (result.ok) {
        const config = await service.getDirectModelConfig()
        setSaved(config)
        setForm(modelForm(config))
        setUsePresetKey(false)
      }
      setTest({ ok: result.ok, message: result.message })
      toast(
        result.ok
          ? { tone: 'success', title: '一键直连成功', description: result.message }
          : result.status === 'starting'
            ? { tone: 'info', title: 'Qwen 正在加载', description: result.message }
            : { tone: 'warning', title: '一键直连未完成', description: result.message },
      )
    } catch (cause) {
      const message = errorMessage(cause)
      setTest({ ok: false, message })
      toast({ tone: 'error', title: '一键直连失败', description: message })
    } finally {
      setPending(null)
    }
  }

  const testConnection = async () => {
    if (!form || pending) return
    setPending('test')
    setTest(null)
    try {
      setTest(
        desktop
          ? await desktop.testDirectModelConfig({ ...form, usePresetKey })
          : await service.testDirectModelConfig(form),
      )
    } catch (cause) {
      setTest({ ok: false, message: errorMessage(cause) })
    } finally {
      setPending(null)
    }
  }

  const save = async (enabled: boolean) => {
    if (!form || pending) return
    setPending(enabled ? 'save' : 'disable')
    try {
      const config = desktop
        ? await desktop.saveDirectModelConfig(
            enabled ? { ...form, enabled, usePresetKey } : { enabled, usePresetKey },
          )
        : await service.saveDirectModelConfig(enabled ? { ...form, enabled } : { enabled })
      setSaved(config)
      setForm(modelForm(config))
      setUsePresetKey(false)
      if (!enabled) setTest(null)
      toast({ tone: 'success', title: enabled ? '模型直连已生效' : '模型直连已停用' })
    } catch (cause) {
      toast({ tone: 'error', title: '模型设置保存失败', description: errorMessage(cause) })
    } finally {
      setPending(null)
    }
  }

  const ready = Boolean(
    form?.baseUrl.trim() && form.model.trim() && (form.apiKey.trim() || saved?.hasApiKey || usePresetKey),
  )
  const missingKey = saved?.enabled && !saved.hasApiKey && !usePresetKey
  const disabledStatus = desktop ? '直连未启用' : '使用后端默认模型'
  const status = missingKey ? '请重新填写密钥' : saved?.enabled ? '直连已启用' : disabledStatus
  const savedKeyLocation = desktop ? '已加密保存在本机。' : '已加密保存在服务器。'
  const existingKey = saved?.keyFromEnvironment ? '已配置后端环境密钥。' : savedKeyLocation
  const keyHint = saved?.hasApiKey ? `${existingKey}留空可沿用当前密钥，切换服务时请填写对应的密钥。` : '填写你在模型服务商处取得的密钥。'

  return (
    <SectionCard
      title="模型 API 直连（自部署 Qwen / 外接 API）"
      description="默认使用后端配置的自部署模型（Qwen）；「一键直连」会自动启动并连接自部署 Qwen，也可以填写外接 API（如 DeepSeek）后保存启用，停用直连即恢复后端默认模型。"
      icon={<Bot />}
      actions={saved && <Badge tone={missingKey ? 'warning' : saved.enabled ? 'brand' : 'neutral'}>{status}</Badge>}
    >
      {loadError ? (
        <Alert tone="warning" title="无法读取模型配置" description={loadError} />
      ) : !form ? (
        <SkeletonText lines={3} />
      ) : (
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(true) }}>
          {demoMode && (
            <Alert tone="info" title="当前为演示模式" description="在「3D场景生成服务」中切换到真实 API 模式后，分析和训练脚本生成即可调用此模型；「一键直连」会启动并连接本机后端配置的自部署 Qwen。" />
          )}
          <fieldset disabled={Boolean(pending)} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field label="API 服务地址" hint="默认指向自部署 Qwen；切换外接 DeepSeek 等服务时填写兼容 OpenAI Chat Completions 的地址。" className="sm:col-span-2" required>
              <Input
                value={form.baseUrl}
                inputMode="url"
                placeholder="https://api.example.com/v1"
                onChange={(event) => update('baseUrl', event.target.value)}
              />
            </Field>
            <Field label="模型名称" hint="使用服务商给出的模型 ID，手写与动作分析需要模型支持图像输入。" required>
              <Input value={form.model} onChange={(event) => update('model', event.target.value)} />
            </Field>
            <Field label="API Key" hint={keyHint} required>
              <Input
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                placeholder={saved?.hasApiKey ? '••••••••（已配置）' : '粘贴 API Key'}
                onChange={(event) => update('apiKey', event.target.value)}
              />
            </Field>
            <details className="rounded-lg border border-line bg-white sm:col-span-2">
              <summary className="cursor-pointer px-3 py-2.5 text-label font-medium text-ink-700">语音转写设置</summary>
              <div className="grid gap-4 px-3 pb-3 sm:grid-cols-2">
                <Field label="转写路径" hint="启用外接直连时复用上面的服务地址和密钥，按服务商的转写接口填写；保持后端默认 Qwen 时，语音转写仍使用后端环境中的 ASR 配置。">
                  <Input value={form.asrPath} placeholder="/audio/transcriptions" onChange={(event) => update('asrPath', event.target.value)} />
                </Field>
                <Field label="转写模型" hint="服务商要求指定转写模型时填写。">
                  <Input value={form.asrModel} onChange={(event) => update('asrModel', event.target.value)} />
                </Field>
              </div>
            </details>
          </fieldset>

          <div className="flex flex-wrap items-center gap-2">
            {canQuickConnect && (
              <Button
                type="button"
                variant="outline"
                icon={<Cable />}
                onClick={() => void quickConnectQwen()}
                loading={pending === 'quick'}
                disabled={Boolean(pending)}
              >
                一键直连
              </Button>
            )}
            {typeof desktop?.getDirectModelPreset === 'function' && (
              <Button
                type="button"
                variant="outline"
                icon={<Cable />}
                onClick={() => void fillPreset()}
                loading={pending === 'preset'}
                disabled={Boolean(pending)}
              >
                一键直连
              </Button>
            )}
            <Button type="button" variant="outline" icon={<PlugZap />} onClick={testConnection} loading={pending === 'test'} disabled={!ready || Boolean(pending)}>
              测试连接
            </Button>
            <Button type="submit" icon={<Save />} loading={pending === 'save'} disabled={!ready || Boolean(pending)}>
              {desktop ? '保存模型配置并重启后台' : saved?.enabled ? '保存并生效' : '保存并启用'}
            </Button>
            {saved?.enabled && (
              <Button type="button" variant="ghost" title={desktop ? '停用后使用已配置的 AI 网关或桌面默认设置' : '停用后恢复使用后端环境配置'} onClick={() => void save(false)} loading={pending === 'disable'} disabled={Boolean(pending)}>
                {desktop ? '停用直连并重启后台' : '停用直连'}
              </Button>
            )}
          </div>
          {test && <Alert tone={test.ok ? 'success' : 'warning'} title={test.message} />}
          {canQuickConnect && (
            <p className="flex items-center gap-1.5 text-[11px] text-ink-400">
              <Cable className="size-3" />
              「一键直连」会自动启动 GPU 服务器上的自部署 Qwen（如未运行）、建立本机 SSH 隧道并验证密钥，成功后启用该模型作为能力画像分析模型。
            </p>
          )}
        </form>
      )}
    </SectionCard>
  )
}
