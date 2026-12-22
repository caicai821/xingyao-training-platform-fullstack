import type { AsrConfig, LlmThinking } from '../config/env.js'

export type ChatTextPart = { type: 'text'; text: string }
export type ChatImagePart = {
  type: 'image_url'
  image_url: { url: string; detail?: 'low' | 'high' | 'original' | 'auto' }
}
export type ChatContentPart = ChatTextPart | ChatImagePart

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ChatContentPart[]
}

export interface LlmChatConfig {
  baseUrl: string
  apiKey: string
  model: string
  thinking: LlmThinking
  timeoutMs: number
}

export interface ChatJsonResult {
  data: unknown
  model: string
  latencyMs: number
  attempts: number
  requestId?: string
}

export interface AsrResult {
  text: string
  durationMs?: number
  latencyMs: number
  requestId?: string
}

const NETWORK_RETRY_DELAY_MS = 1_500
const NETWORK_RETRY_STATUS = new Set([429, 500, 502, 503, 504])

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function buildChatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  return /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`
}

function buildAsrUrl(config: AsrConfig): string {
  const configured = (config.path ?? '').trim()
  if (/^https?:\/\//i.test(configured)) return configured
  const base = (config.url ?? '').trim().replace(/\/+$/, '')
  const path = configured.startsWith('/') ? configured : `/${configured}`
  // 兼容把 base 写成 .../v1 的常见配置，避免出现 /v1/v1/...
  if (/\/v1$/i.test(base) && path.startsWith('/v1/')) {
    return `${base}${path.slice(3)}`
  }
  return `${base}${path}`
}

function tail(text: string, limit = 300): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.length > limit ? normalized.slice(-limit) : normalized
}

async function readErrorMessage(response: Response): Promise<string> {
  let detail = `HTTP ${response.status}`
  try {
    const body = (await response.json()) as {
      error?: { message?: string }
      message?: string
    }
    const message = body?.error?.message ?? body?.message
    if (message) detail = `${detail}：${tail(message)}`
  } catch {
    // 保留状态码
  }
  return detail
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  serviceName: string,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`${serviceName}请求超时（${Math.round(timeoutMs / 1000)}s），请稍后重试`)
    }
    throw new Error(
      `无法连接${serviceName}：${error instanceof Error ? error.message : '网络请求失败'}`,
    )
  } finally {
    clearTimeout(timer)
  }
}

function parseJsonContent(content: string): unknown {
  const trimmed = content.trim()
  if (!trimmed) throw new Error('分析服务返回了空内容')
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
  const candidate = withoutFence.startsWith('{')
    ? withoutFence
    : withoutFence.slice(withoutFence.indexOf('{'), withoutFence.lastIndexOf('}') + 1)
  if (!candidate || candidate === '{}') {
    throw new Error('分析服务返回的内容无效')
  }
  return JSON.parse(candidate) as unknown
}

interface ChatCompletionResponse {
  id?: string
  choices?: Array<{
    message?: { content?: string | null }
    finish_reason?: string | null
  }>
  error?: { message?: string }
  message?: string
}

export async function probeLlmConnection(config: Pick<LlmChatConfig, 'baseUrl' | 'apiKey' | 'model'>) {
  try {
    const response = await fetch(buildChatCompletionsUrl(config.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: '请只返回 JSON 对象 {"ok":true}。' }],
        stream: false,
        max_tokens: 512,
        response_format: { type: 'json_object' },
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: `密钥校验失败（HTTP ${response.status}），请检查密钥和模型权限` }
    }
    if (!response.ok) {
      return { ok: false, message: `服务返回 HTTP ${response.status}，请检查服务地址和模型名称` }
    }

    try {
      const body = await response.json() as ChatCompletionResponse
      const content = body.choices?.[0]?.message?.content
      const parsed = content && parseJsonContent(content) as { ok?: boolean } | null
      if (parsed && parsed.ok === true) return { ok: true, message: '模型连接成功，已验证对话与 JSON 输出' }
    } catch {
      // 上游响应可能包含敏感字段，连接测试只报告可操作的结果。
    }
    return { ok: false, message: '服务已响应，但模型未按要求返回 JSON，请确认模型支持结构化输出' }
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError'
    return { ok: false, message: timedOut ? '模型连接测试超时' : '未能连接模型服务，请检查后端到模型服务的网络' }
  }
}

async function requestChat(
  config: LlmChatConfig,
  messages: ChatMessage[],
): Promise<{ content: string; latencyMs: number; requestId?: string }> {
  const url = buildChatCompletionsUrl(config.baseUrl)
  const body: Record<string, unknown> = {
    model: config.model,
    messages,
    stream: false,
    max_tokens: 5000,
    temperature: 0.2,
    response_format: { type: 'json_object' },
  }
  // DeepSeek 默认开启思考模式，会显著增加结构化评分延迟；auto 时不传该字段
  if (config.thinking !== 'auto') {
    body.thinking = { type: config.thinking }
  }

  const startedAt = Date.now()
  let response = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
    },
    config.timeoutMs,
    '分析服务',
  )

  if (NETWORK_RETRY_STATUS.has(response.status)) {
    await sleep(NETWORK_RETRY_DELAY_MS)
    response = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(body),
      },
      config.timeoutMs,
      '分析服务',
    )
  }

  if (!response.ok) {
    throw new Error(`分析服务返回错误：${await readErrorMessage(response)}`)
  }

  const payload = (await response.json()) as ChatCompletionResponse
  const content = payload.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('分析服务返回了空内容，请重试')
  }
  return { content, latencyMs: Date.now() - startedAt, requestId: payload.id }
}

/**
 * 请求 OpenAI 兼容 Chat Completions 并解析 JSON。
 * 网络类错误由 requestChat 内部重试一次；JSON 结构不合法时追加修复提示再试一次。
 */
export async function chatJson(
  config: LlmChatConfig,
  messages: ChatMessage[],
): Promise<ChatJsonResult> {
  const startedAt = Date.now()
  const first = await requestChat(config, messages)
  try {
    return {
      data: parseJsonContent(first.content),
      model: config.model,
      latencyMs: Date.now() - startedAt,
      attempts: 1,
      requestId: first.requestId,
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'JSON 解析失败'
    const repairMessages: ChatMessage[] = [
      ...messages,
      { role: 'assistant', content: first.content },
      {
        role: 'user',
        content: `上一次输出无法解析为 JSON（${reason}）。请只输出符合系统提示示例结构的 JSON，不要输出解释、Markdown 或代码围栏。`,
      },
    ]
    const second = await requestChat(config, repairMessages)
    return {
      data: parseJsonContent(second.content),
      model: config.model,
      latencyMs: Date.now() - startedAt,
      attempts: 2,
      requestId: second.requestId,
    }
  }
}

interface AsrResponse {
  text?: string
  duration_ms?: number
  request_id?: string
  error?: { message?: string }
  message?: string
}

/**
 * 语音转写：multipart 上传 `file` 字段。
 * 默认适配 DeepSeek `/v1/tools/asr`；通过 ASR_PATH / ASR_MODEL 可切到其他 OpenAI 兼容服务。
 */
export async function transcribeAudio(
  config: AsrConfig,
  audio: Buffer,
  filename: string,
): Promise<AsrResult> {
  if (!config.url || !config.token) {
    throw new Error('语音转写服务尚未配置地址或密钥')
  }
  const url = buildAsrUrl(config)
  const startedAt = Date.now()

  const buildForm = () => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), filename)
    if (config.model) form.append('model', config.model)
    return form
  }

  const send = () =>
    fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.token}` },
        body: buildForm(),
      },
      config.timeoutMs,
      '语音转写服务',
    )

  let response = await send()
  if (NETWORK_RETRY_STATUS.has(response.status)) {
    await sleep(NETWORK_RETRY_DELAY_MS)
    response = await send()
  }
  if (!response.ok) {
    throw new Error(`语音转写失败：${await readErrorMessage(response)}`)
  }

  const payload = (await response.json()) as AsrResponse
  const text = typeof payload.text === 'string' ? payload.text.trim() : ''
  if (!text) {
    throw new Error('未识别到语音内容，请确认音量、语言与片段长度后重试')
  }
  return {
    text,
    durationMs:
      typeof payload.duration_ms === 'number' && Number.isFinite(payload.duration_ms)
        ? payload.duration_ms
        : undefined,
    latencyMs: Date.now() - startedAt,
    requestId: typeof payload.request_id === 'string' ? payload.request_id : undefined,
  }
}
