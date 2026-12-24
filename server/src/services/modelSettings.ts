import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { DEFAULT_LLM_MODEL, type AppConfig, type AnalyzerProviderConfig } from '../config/env.js'
import { createModelProviders, type Providers } from '../providers/index.js'
import { probeLlmConnection } from '../providers/llmClient.js'
import { resolveProfileTextModel } from '../providers/monthlyDimensions.js'
import { modelConnectionSchema, type ModelSaveInput, type ModelTestInput } from '../schemas/modelSettings.js'
import { badRequest } from '../utils/errors.js'
import { quickConnectQwenModel, type ModelQuickConnectResult } from './modelTunnel.js'

const DEFAULT_ASR_PATH = '/audio/transcriptions'
const ASR_PATH_PATTERN = /^\/(?![/\\])[^\s?#\\]+$/
const storedSettingsSchema = modelConnectionSchema.extend({
  enabled: z.boolean(),
  encryptedApiKey: z.string().min(1),
})
type StoredSettings = z.infer<typeof storedSettingsSchema>
type ModelRuntime = { config: AppConfig; providers: Providers }

function readOptional(file: string): Buffer | undefined {
  try {
    return readFileSync(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

function readConnection(file: string): StoredSettings | undefined {
  const content = readOptional(file)
  if (!content) return undefined
  try {
    return storedSettingsSchema.parse(JSON.parse(content.toString('utf8')))
  } catch {
    throw new Error('无法读取已保存的模型服务配置，请检查配置文件是否完整')
  }
}

function getOrCreateEncryptionKey(file: string) {
  const existing = readOptional(file)
  if (existing) return existing

  const key = randomBytes(32)
  try {
    writeFileSync(file, key, { flag: 'wx', mode: 0o600 })
    return key
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    return readFileSync(file)
  }
}

function sealApiKey(connection: ModelTestInput, encryptionKeyFile: string) {
  const key = getOrCreateEncryptionKey(encryptionKeyFile)
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(connection.baseUrl))
  const encrypted = Buffer.concat([cipher.update(connection.apiKey, 'utf8'), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url')
}

function unsealApiKey(stored: StoredSettings, encryptionKeyFile: string) {
  try {
    const key = readFileSync(encryptionKeyFile)
    const data = Buffer.from(stored.encryptedApiKey, 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    decipher.setAAD(Buffer.from(stored.baseUrl))
    decipher.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8')
  } catch {
    // 迁移数据后若缺少密钥文件，仍允许管理员重新填写，分析服务保持缺少密钥的状态。
    return ''
  }
}

function modelServiceUrl(value: string) {
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) return undefined
  const url = new URL(value)
  return url.username || url.password || url.search || url.hash ? undefined : url
}

function normalizedModelServiceUrl(value: string | undefined) {
  const url = value ? modelServiceUrl(value) : undefined
  if (!url) return undefined
  return `${url.origin}${url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '')}`
}

function sameModelService(left: string | undefined, right: string | undefined) {
  const normalized = normalizedModelServiceUrl(left)
  return Boolean(normalized) && normalized === normalizedModelServiceUrl(right)
}

function resolveConnection(input: ModelTestInput, current: ModelTestInput): ModelTestInput {
  const url = modelServiceUrl(input.baseUrl)
  if (!url) {
    throw badRequest('请填写有效的 HTTP(S) 服务地址，地址中无需包含凭据或查询参数')
  }
  const baseUrl = `${url.origin}${url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '')}`
  const sameOrigin = modelServiceUrl(current.baseUrl)?.origin === url.origin
  const apiKey = input.apiKey || (sameOrigin ? current.apiKey : '')
  if (!apiKey) throw badRequest('请填写此服务地址对应的 API Key')

  const asrPath = input.asrPath || DEFAULT_ASR_PATH
  if (!ASR_PATH_PATTERN.test(asrPath)) {
    throw badRequest('请输入以 / 开头的语音转写接口路径，例如 /audio/transcriptions')
  }
  return { baseUrl, model: input.model, apiKey, asrPath, asrModel: input.asrModel }
}

function environmentConnection(config: AppConfig): ModelTestInput {
  const llm = resolveProfileTextModel(config)
  const baseUrl = llm?.baseUrl ?? config.sharedLlmProvider.url ?? ''
  const displayable = Boolean(modelServiceUrl(baseUrl))
  const sharedAsr = Boolean(llm && llm.baseUrl === config.speechAsr.url)
  return {
    baseUrl: displayable ? baseUrl : '',
    model: llm?.model ?? config.sharedLlmProvider.model ?? '',
    apiKey: displayable ? llm?.apiKey ?? '' : '',
    asrPath: sharedAsr && ASR_PATH_PATTERN.test(config.speechAsr.path) ? config.speechAsr.path : DEFAULT_ASR_PATH,
    asrModel: sharedAsr ? config.speechAsr.model ?? '' : '',
  }
}

function applyDirectModel(base: ModelRuntime, connection: ModelTestInput): ModelRuntime {
  // 同一服务地址保留环境里的 Qwen 思考开关；切换为外接 API 时不再发送 Qwen 专属参数。
  const sameAsEnvironment = sameModelService(connection.baseUrl, base.config.sharedLlmProvider.url)
  const keepTemplateKwargs = sameAsEnvironment
  // 默认 Qwen 不含语音转写，环境里另配了外接 ASR（如 DeepSeek）时保留，避免保存直连把 ASR 指向 Qwen。
  const preserveEnvironmentAsr = sameAsEnvironment &&
    Boolean(base.config.speechAsr.url) &&
    !sameModelService(base.config.speechAsr.url, connection.baseUrl)
  const shared: AnalyzerProviderConfig = {
    ...base.config.sharedLlmProvider,
    mode: 'llm',
    url: connection.baseUrl,
    token: connection.apiKey || undefined,
    model: connection.model,
    thinking: 'auto',
    chatTemplateKwargs: keepTemplateKwargs
      ? base.config.sharedLlmProvider.chatTemplateKwargs
      : undefined,
  }
  const config: AppConfig = {
    ...base.config,
    sharedLlmProvider: shared,
    handwritingProvider: shared,
    speechProvider: shared,
    motionProvider: shared,
    interactionProvider: base.config.interactionProvider.mode === 'llm' ? shared : base.config.interactionProvider,
    speechAsr: preserveEnvironmentAsr
      ? base.config.speechAsr
      : {
          ...base.config.speechAsr,
          url: shared.url,
          token: shared.token,
          path: connection.asrPath,
          model: connection.asrModel || undefined,
        },
  }
  return { config, providers: { ...base.providers, ...createModelProviders(config) } }
}

export class ModelSettings {
  private readonly directory: string
  private readonly settingsFile: string
  private readonly encryptionKeyFile: string
  private stored: StoredSettings | undefined
  private connection: ModelTestInput
  private active: ModelRuntime

  constructor(private readonly base: ModelRuntime) {
    this.directory = base.config.modelSettingsDir
    this.settingsFile = path.join(this.directory, 'settings.json')
    this.encryptionKeyFile = path.join(this.directory, 'secret.key')
    this.stored = readConnection(this.settingsFile)
    const saved = this.stored
    this.connection = saved
      ? {
          baseUrl: saved.baseUrl,
          model: saved.model,
          asrPath: saved.asrPath,
          asrModel: saved.asrModel,
          apiKey: unsealApiKey(saved, this.encryptionKeyFile),
        }
      : environmentConnection(base.config)
    this.active = saved?.enabled ? applyDirectModel(base, this.connection) : base
  }

  get runtime() {
    return this.active
  }

  getPublicConfig() {
    const { apiKey, ...fields } = this.connection
    return { ...fields, enabled: this.stored?.enabled ?? false, hasApiKey: Boolean(apiKey), keyFromEnvironment: !this.stored && Boolean(apiKey) }
  }

  test(input: ModelTestInput) {
    const connection = resolveConnection(input, this.connection)
    const keepTemplateKwargs = sameModelService(connection.baseUrl, this.base.config.sharedLlmProvider.url)
    return probeLlmConnection({
      ...connection,
      thinking: keepTemplateKwargs ? this.base.config.sharedLlmProvider.thinking : 'auto',
      chatTemplateKwargs: keepTemplateKwargs
        ? this.base.config.sharedLlmProvider.chatTemplateKwargs
        : undefined,
    })
  }

  save(input: ModelSaveInput) {
    if (!input.enabled) {
      if (this.stored?.enabled) this.persist({ ...this.stored, enabled: false })
      this.active = this.base
      return this.getPublicConfig()
    }

    const connection = resolveConnection(input, this.connection)
    const active = applyDirectModel(this.base, connection)
    const { baseUrl, model, asrPath, asrModel } = connection
    mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    this.persist({
      baseUrl, model, asrPath, asrModel,
      enabled: true,
      encryptedApiKey: sealApiKey(connection, this.encryptionKeyFile),
    })
    this.connection = connection
    this.active = active
    return this.getPublicConfig()
  }

  /**
   * 一键直连自部署 Qwen：启动远端服务（如未运行）、建立 SSH 隧道并验证模型，
   * 成功后把 Qwen 保存为当前生效的直连配置（此前的外接 API 设置会被替换）。
   */
  async quickConnect(): Promise<ModelQuickConnectResult & { config?: ReturnType<ModelSettings['getPublicConfig']> }> {
    const provider = this.base.config.sharedLlmProvider
    const targetUrl = provider.url?.trim() ?? ''
    const targetKey =
      provider.token?.trim() ||
      (sameModelService(targetUrl, this.connection.baseUrl) ? this.connection.apiKey : '')
    const result = await quickConnectQwenModel({
      sharedLlmProvider: { ...provider, token: targetKey || undefined },
      qwenTunnel: this.base.config.qwenTunnel,
      qwenServiceDir: this.base.config.qwenServiceDir,
    })
    if (!result.ok) return result
    try {
      const config = this.save({
        enabled: true,
        baseUrl: targetUrl,
        model: provider.model?.trim() || DEFAULT_LLM_MODEL,
        apiKey: targetKey,
        asrPath: this.connection.asrPath || DEFAULT_ASR_PATH,
        asrModel: this.connection.asrModel,
      })
      return { ...result, config }
    } catch (error) {
      return {
        ...result,
        ok: false,
        status: 'unverified',
        message: `Qwen 已连通，但保存直连配置失败：${error instanceof Error ? error.message : '未知错误'}`,
      }
    }
  }

  private persist(settings: StoredSettings) {
    const temporary = path.join(this.directory, `${randomUUID()}.tmp`)
    try {
      writeFileSync(temporary, JSON.stringify(settings), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
      renameSync(temporary, this.settingsFile)
    } catch (error) {
      rmSync(temporary, { force: true })
      throw error
    }
    this.stored = settings
  }
}
