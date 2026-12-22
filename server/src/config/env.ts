import 'dotenv/config'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { z } from 'zod'

const boolFromString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')

const rawSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173'),
  PUBLIC_BASE_URL: z.string().url().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // 未显式配置时：开发/测试开启 Swagger 文档，生产默认关闭
  DOCS_ENABLED: boolFromString.optional(),
  // false（默认，直连部署）/ true / 逗号分隔的可信代理 IP、CIDR 列表
  TRUST_PROXY: z.string().default('false'),

  SESSION_COOKIE_NAME: z.string().default('qicheng_session'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(24 * 7),
  COOKIE_SECURE: boolFromString.optional(),
  SESSION_SLIDING: boolFromString.default(false),

  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(5),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(10),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(24 * 60).default(15),

  UPLOAD_DIR: z.string().default('./uploads'),
  MODEL_SETTINGS_DIR: z.string().default('./.model-service'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(50 * 1024 * 1024).default(2 * 1024 * 1024),
  // 前端构建产物目录；设置后后端会在同一端口托管前端，实现单端口同源访问（桌面版）
  WEB_DIST_DIR: z.string().optional(),
  UPLOAD_SIGNING_SECRET: z.string().optional(),
  UPLOAD_SIGNED_URL_TTL_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),

  SCRIPT_PROVIDER: z.enum(['mock', 'real']).default('mock'),
  PROFILE_PROVIDER: z.enum(['mock', 'real']).default('mock'),
  SCENE_PROVIDER: z.enum(['mock', 'real']).default('mock'),
  SCRIPT_PROVIDER_URL: z.string().optional(),
  SCRIPT_PROVIDER_TOKEN: z.string().optional(),
  PROFILE_PROVIDER_URL: z.string().optional(),
  PROFILE_PROVIDER_TOKEN: z.string().optional(),
  SCENE_PROVIDER_URL: z.string().optional(),
  SCENE_PROVIDER_TOKEN: z.string().optional(),
  // 网关上传返回 URL，直连适配器上传返回私有文件编号。
  SCENE_REFERENCE_UPLOAD_MODE: z.enum(['url', 'adapter']).default('url'),
  SCENE_REFERENCE_UPLOAD_URL: z.preprocess(
    (value) => typeof value === 'string' ? value.trim() || undefined : value,
    z.string().url().optional(),
  ),
  SCENE_REFERENCE_UPLOAD_TOKEN: z.string().optional(),
  SCENE_REFERENCE_UPLOAD_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(300000)
    .default(30000),
  PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  SCENE_TASK_TIMEOUT_MS: z.coerce.number().int().min(60000).max(86400000).default(2400000),

  // 多模态证据 Analyzer：mock（确定性演示）/ http（自定义识别服务）/ llm（直连大模型）
  // real 作为 http 的兼容别名保留，避免旧配置失效。
  HANDWRITING_PROVIDER: z.enum(['mock', 'http', 'real', 'llm']).default('mock'),
  SPEECH_PROVIDER: z.enum(['mock', 'http', 'real', 'llm']).default('mock'),
  MOTION_PROVIDER: z.enum(['mock', 'http', 'real', 'llm']).default('mock'),
  INTERACTION_PROVIDER: z.enum(['mock', 'http', 'real', 'llm']).default('mock'),
  HANDWRITING_PROVIDER_URL: z.string().optional(),
  HANDWRITING_PROVIDER_TOKEN: z.string().optional(),
  HANDWRITING_PROVIDER_MODEL: z.string().optional(),
  SPEECH_PROVIDER_URL: z.string().optional(),
  SPEECH_PROVIDER_TOKEN: z.string().optional(),
  SPEECH_PROVIDER_MODEL: z.string().optional(),
  MOTION_PROVIDER_URL: z.string().optional(),
  MOTION_PROVIDER_TOKEN: z.string().optional(),
  MOTION_PROVIDER_MODEL: z.string().optional(),
  INTERACTION_PROVIDER_URL: z.string().optional(),
  INTERACTION_PROVIDER_TOKEN: z.string().optional(),
  INTERACTION_PROVIDER_MODEL: z.string().optional(),

  // OpenAI 兼容大模型（llm 模式默认值）；URL 不含 /chat/completions
  LLM_BASE_URL: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default('deepseek-flash'),
  LLM_THINKING: z.enum(['disabled', 'enabled', 'auto']).default('disabled'),

  // 语音转写；默认复用 LLM_BASE_URL / LLM_API_KEY
  ASR_BASE_URL: z.string().optional(),
  ASR_API_KEY: z.string().optional(),
  ASR_PATH: z.string().default('/v1/tools/asr'),
  ASR_MODEL: z.string().optional(),
  ASR_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(120000),

  // Analyzer 外部调用超时（LLM 视觉 / 视频多帧通常明显长于 30s）
  ANALYZER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(180000),
  FFMPEG_PATH: z.string().optional(),

  // 证据上传与保留策略
  MAX_EVIDENCE_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(1024 * 1024 * 1024).default(50 * 1024 * 1024),
  EVIDENCE_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(365),
  GUARDIAN_CONSENT_REQUIRED: boolFromString.default(true),
  FUSION_DECAY_TAU_DAYS: z.coerce.number().int().min(1).max(3650).default(90),

  MOCK_SCENE_QUEUE_MS: z.coerce.number().int().min(0).max(600000).default(1500),
  MOCK_SCENE_GENERATE_MS: z.coerce.number().int().min(0).max(600000).default(5000),
  TASK_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(1000),
  ENABLE_TASK_RUNNER: boolFromString.default(true),
})

export type ProviderMode = 'mock' | 'real'

export interface ProviderConfig {
  mode: ProviderMode
  url?: string
  token?: string
  timeoutMs: number
}

/** 多模态样本分析模式：mock 演示 / http 自定义识别服务 / llm 直连大模型 */
export type AnalyzerMode = 'mock' | 'http' | 'llm'

export type LlmThinking = 'disabled' | 'enabled' | 'auto'

export interface AnalyzerProviderConfig {
  mode: AnalyzerMode
  url?: string
  token?: string
  model?: string
  thinking?: LlmThinking
  timeoutMs: number
}

export interface AsrConfig {
  url?: string
  token?: string
  path: string
  model?: string
  timeoutMs: number
}

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production'
  port: number
  host: string
  databaseUrl: string
  corsOrigins: string[]
  publicBaseUrl: string
  logLevel: string
  docsEnabled: boolean
  trustProxy: boolean | string[]
  sessionCookieName: string
  sessionTtlMs: number
  cookieSecure: boolean
  sessionSliding: boolean
  loginMaxAttempts: number
  loginRateLimitMax: number
  loginLockMs: number
  uploadDir: string
  modelSettingsDir: string
  maxUploadBytes: number
  webDistDir?: string
  uploadSigningSecret: string
  uploadSignedUrlTtlMs: number
  scriptProvider: ProviderConfig
  profileProvider: ProviderConfig
  sceneProvider: ProviderConfig
  sceneReferenceUploadMode: 'url' | 'adapter'
  sceneReferenceUploadUrl?: string
  sceneReferenceUploadToken?: string
  sceneReferenceUploadTimeoutMs: number
  handwritingProvider: AnalyzerProviderConfig
  speechProvider: AnalyzerProviderConfig
  motionProvider: AnalyzerProviderConfig
  interactionProvider: AnalyzerProviderConfig
  sharedLlmProvider: AnalyzerProviderConfig
  speechAsr: AsrConfig
  analyzerTimeoutMs: number
  ffmpegPath?: string
  maxEvidenceUploadBytes: number
  evidenceRetentionDays: number
  guardianConsentRequired: boolean
  fusionDecayTauDays: number
  mockSceneQueueMs: number
  mockSceneGenerateMs: number
  sceneTaskTimeoutMs: number
  taskPollIntervalMs: number
  enableTaskRunner: boolean
}

export type ConfigOverrides = Partial<Record<keyof z.infer<typeof rawSchema>, string>>

export function loadConfig(overrides: ConfigOverrides = {}): AppConfig {
  const merged: Record<string, unknown> = { ...process.env, ...overrides }
  const parsed = rawSchema.safeParse(merged)
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ')
    throw new Error(`环境变量配置无效：${detail}`)
  }
  const env = parsed.data
  const publicBaseUrl =
    env.PUBLIC_BASE_URL ?? `http://localhost:${env.PORT}`

  // 签名密钥必须稳定：缺省时每进程随机会让重启/多实例后的签名 URL 全部失效。
  // 生产环境强制显式配置；开发/测试允许临时随机，但给出明确警告。
  const configuredSigningSecret = env.UPLOAD_SIGNING_SECRET?.trim()
  if (!configuredSigningSecret && env.NODE_ENV === 'production') {
    throw new Error(
      '环境变量配置无效：UPLOAD_SIGNING_SECRET: 生产环境必须显式设置稳定的上传签名密钥',
    )
  }
  if (!configuredSigningSecret) {
    console.warn(
      '[config] UPLOAD_SIGNING_SECRET 未设置，已生成进程级临时密钥；重启后签名 URL 将失效（仅限开发/测试）',
    )
  }

  const llmBaseUrl = env.LLM_BASE_URL?.trim() || 'https://api.deepseek.com'
  const llmApiKey = env.LLM_API_KEY?.trim()
  const asrBaseUrl = env.ASR_BASE_URL?.trim() || llmBaseUrl
  const asrApiKey = env.ASR_API_KEY?.trim() || llmApiKey

  // llm 模式下 URL / Token / Model 留空时回退到共享 LLM_*；http 模式保持原有
  // 「必须同时配置 URL 与 Token」的语义，real 归一化为 http。
  const buildAnalyzer = (
    mode: 'mock' | 'http' | 'real' | 'llm',
    url: string | undefined,
    token: string | undefined,
    model: string | undefined,
  ): AnalyzerProviderConfig => {
    const normalized: AnalyzerMode = mode === 'real' ? 'http' : mode
    if (normalized === 'llm') {
      return {
        mode: 'llm',
        url: url?.trim() || llmBaseUrl,
        token: token?.trim() || llmApiKey,
        model: model?.trim() || env.LLM_MODEL,
        thinking: env.LLM_THINKING,
        timeoutMs: env.ANALYZER_TIMEOUT_MS,
      }
    }
    return {
      mode: normalized,
      url: url?.trim() || undefined,
      token: token?.trim() || undefined,
      model: model?.trim() || undefined,
      timeoutMs: env.PROVIDER_TIMEOUT_MS,
    }
  }

  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    host: env.HOST,
    databaseUrl: env.DATABASE_URL,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    publicBaseUrl: publicBaseUrl.replace(/\/$/, ''),
    logLevel: env.LOG_LEVEL,
    docsEnabled: env.DOCS_ENABLED ?? env.NODE_ENV !== 'production',
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    sessionCookieName: env.SESSION_COOKIE_NAME,
    sessionTtlMs: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    sessionSliding: env.SESSION_SLIDING,
    loginMaxAttempts: env.LOGIN_MAX_ATTEMPTS,
    loginRateLimitMax: env.LOGIN_RATE_LIMIT_MAX,
    loginLockMs: env.LOGIN_LOCK_MINUTES * 60 * 1000,
    uploadDir: path.resolve(process.cwd(), env.UPLOAD_DIR),
    modelSettingsDir: path.resolve(process.cwd(), env.MODEL_SETTINGS_DIR),
    maxUploadBytes: env.MAX_UPLOAD_BYTES,
    webDistDir: env.WEB_DIST_DIR ? path.resolve(process.cwd(), env.WEB_DIST_DIR) : undefined,
    uploadSigningSecret:
      configuredSigningSecret || randomBytes(32).toString('hex'),
    uploadSignedUrlTtlMs: env.UPLOAD_SIGNED_URL_TTL_MINUTES * 60 * 1000,
    scriptProvider: {
      mode: env.SCRIPT_PROVIDER,
      url: env.SCRIPT_PROVIDER_URL,
      token: env.SCRIPT_PROVIDER_TOKEN,
      timeoutMs: env.PROVIDER_TIMEOUT_MS,
    },
    profileProvider: {
      mode: env.PROFILE_PROVIDER,
      url: env.PROFILE_PROVIDER_URL,
      token: env.PROFILE_PROVIDER_TOKEN,
      timeoutMs: env.PROVIDER_TIMEOUT_MS,
    },
    sceneProvider: {
      mode: env.SCENE_PROVIDER,
      url: env.SCENE_PROVIDER_URL,
      token: env.SCENE_PROVIDER_TOKEN,
      timeoutMs: env.PROVIDER_TIMEOUT_MS,
    },
    sceneReferenceUploadMode: env.SCENE_REFERENCE_UPLOAD_MODE,
    sceneReferenceUploadUrl: env.SCENE_REFERENCE_UPLOAD_URL,
    sceneReferenceUploadToken:
      env.SCENE_REFERENCE_UPLOAD_TOKEN?.trim() || undefined,
    sceneReferenceUploadTimeoutMs: env.SCENE_REFERENCE_UPLOAD_TIMEOUT_MS,
    handwritingProvider: buildAnalyzer(
      env.HANDWRITING_PROVIDER,
      env.HANDWRITING_PROVIDER_URL,
      env.HANDWRITING_PROVIDER_TOKEN,
      env.HANDWRITING_PROVIDER_MODEL,
    ),
    speechProvider: buildAnalyzer(
      env.SPEECH_PROVIDER,
      env.SPEECH_PROVIDER_URL,
      env.SPEECH_PROVIDER_TOKEN,
      env.SPEECH_PROVIDER_MODEL,
    ),
    motionProvider: buildAnalyzer(
      env.MOTION_PROVIDER,
      env.MOTION_PROVIDER_URL,
      env.MOTION_PROVIDER_TOKEN,
      env.MOTION_PROVIDER_MODEL,
    ),
    interactionProvider: buildAnalyzer(
      env.INTERACTION_PROVIDER,
      env.INTERACTION_PROVIDER_URL,
      env.INTERACTION_PROVIDER_TOKEN,
      env.INTERACTION_PROVIDER_MODEL,
    ),
    speechAsr: {
      url: asrBaseUrl,
      token: asrApiKey,
      path: env.ASR_PATH.startsWith('/') ? env.ASR_PATH : `/${env.ASR_PATH}`,
      model: env.ASR_MODEL?.trim() || undefined,
      timeoutMs: env.ASR_TIMEOUT_MS,
    },
    sharedLlmProvider: buildAnalyzer('llm', undefined, undefined, undefined),
    analyzerTimeoutMs: env.ANALYZER_TIMEOUT_MS,
    ffmpegPath: env.FFMPEG_PATH?.trim() || undefined,
    maxEvidenceUploadBytes: env.MAX_EVIDENCE_UPLOAD_BYTES,
    evidenceRetentionDays: env.EVIDENCE_RETENTION_DAYS,
    guardianConsentRequired: env.GUARDIAN_CONSENT_REQUIRED,
    fusionDecayTauDays: env.FUSION_DECAY_TAU_DAYS,
    mockSceneQueueMs: env.MOCK_SCENE_QUEUE_MS,
    mockSceneGenerateMs: env.MOCK_SCENE_GENERATE_MS,
    sceneTaskTimeoutMs: env.SCENE_TASK_TIMEOUT_MS,
    taskPollIntervalMs: env.TASK_POLL_INTERVAL_MS,
    enableTaskRunner: env.ENABLE_TASK_RUNNER,
  }
}

export function isProviderConfigured(provider: ProviderConfig): boolean {
  return provider.mode === 'mock' || Boolean(provider.url && provider.token)
}

/** Analyzer 可用性：mock 永远可用；http 需 URL+Token；llm 需 Token（URL 有默认值），语音还需 ASR。 */
export function isAnalyzerConfigured(
  provider: AnalyzerProviderConfig,
  asr?: AsrConfig,
): boolean {
  if (provider.mode === 'mock') return true
  if (provider.mode === 'http') return Boolean(provider.url && provider.token)
  if (!provider.url || !provider.token) return false
  if (asr && (!asr.url || !asr.token)) return false
  return true
}

export function isAsrConfigured(asr: AsrConfig): boolean {
  return Boolean(asr.url && asr.token)
}

function parseTrustProxy(value: string): boolean | string[] {
  const trimmed = value.trim()
  if (trimmed === 'true') return true
  if (trimmed === 'false' || trimmed === '') return false
  return trimmed.split(',').map((item) => item.trim()).filter(Boolean)
}
