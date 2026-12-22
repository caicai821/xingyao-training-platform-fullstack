import { getSettings } from './settingsStore'

export const UNAUTHORIZED_EVENT = 'qicheng:unauthorized'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

interface ApiErrorBody {
  error?: {
    code?: string
    message?: string
    details?: unknown
  }
}

function resolveUrl(url: string, base: string): string {
  if (/^https?:\/\//i.test(url)) return url
  const normalizedBase = base.replace(/\/$/, '')
  return `${normalizedBase}${url.startsWith('/') ? '' : '/'}${url}`
}

export function apiResourceUrl(path: string): string {
  return resolveUrl(path, getSettings().apiBaseUrl)
}

function parseErrorBody(body: unknown, status: number): ApiError {
  const payload = body as ApiErrorBody | undefined
  return new ApiError(
    payload?.error?.message || `请求失败（HTTP ${status}）`,
    status,
    payload?.error?.code || 'HTTP_ERROR',
    payload?.error?.details,
  )
}

async function readBody(response: Response): Promise<unknown> {
  const type = response.headers.get('content-type') ?? ''
  if (response.status === 204) return undefined
  if (type.includes('application/json')) {
    try {
      return await response.json()
    } catch {
      return undefined
    }
  }
  try {
    return await response.text()
  } catch {
    return undefined
  }
}

async function performFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const external = init.signal
  let signal = controller.signal
  if (external) {
    if (typeof AbortSignal.any === 'function') {
      signal = AbortSignal.any([controller.signal, external])
    } else if (external.aborted) {
      controller.abort()
    } else {
      external.addEventListener('abort', () => controller.abort(), { once: true })
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, {
      ...init,
      credentials: 'include',
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      if (external?.aborted) {
        throw new ApiError('请求已取消', 0, 'REQUEST_CANCELLED')
      }
      throw new ApiError('请求超时，请检查服务地址或稍后重试', 0, 'REQUEST_TIMEOUT')
    }
    throw new ApiError(
      '无法连接后端服务，请检查网络连接与服务地址',
      0,
      'NETWORK_ERROR',
    )
  } finally {
    clearTimeout(timer)
  }
}

function notifyUnauthorized(error: ApiError, path: string) {
  if (
    error.status === 401 &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/me')
  ) {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: error }))
  }
}

async function requestEnvelope(
  path: string,
  init: RequestInit,
  timeoutMsOverride?: number,
): Promise<unknown> {
  const settings = getSettings()
  const url = resolveUrl(path, settings.apiBaseUrl)
  const isFormData = init.body instanceof FormData
  const response = await performFetch(
    url,
    {
      ...init,
      headers: {
        ...(init.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    },
    timeoutMsOverride ?? settings.requestTimeout,
  )
  const body = await readBody(response)
  if (!response.ok) {
    const error = parseErrorBody(body, response.status)
    notifyUnauthorized(error, path)
    throw error
  }
  return body
}

function unwrapData<T>(body: unknown): T {
  const envelope = body as { data?: T } | undefined
  return envelope && typeof envelope === 'object' && 'data' in envelope
    ? (envelope.data as T)
    : (body as T)
}

export interface ApiRequestOptions {
  /** 覆盖全局 requestTimeout；用于大模型分析等长耗时请求。 */
  timeoutMs?: number
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {},
): Promise<T> {
  return unwrapData<T>(await requestEnvelope(path, init, options.timeoutMs))
}

export interface ApiPageMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

/** 读取列表端点的 { data, meta } 信封；未分页端点 meta 为 undefined。 */
export async function apiRequestPage<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ data: T; meta?: ApiPageMeta }> {
  const body = (await requestEnvelope(path, init)) as
    | { data?: T; meta?: ApiPageMeta }
    | undefined
  if (body && typeof body === 'object' && 'data' in body) {
    return { data: body.data as T, meta: body.meta }
  }
  return { data: body as T }
}

export interface ApiUploadOptions {
  /** 覆盖默认上传地址；相对 apiBaseUrl 的路径，例如 /observation-samples。 */
  url?: string
  /** 额外 multipart 字段，例如 learnerId / kind / guardianConsent。 */
  fields?: Record<string, string | number | boolean>
  fieldName?: string
  onProgress?: (progress: number) => void
  /** 取消上传：abort 后终止请求并抛出 UPLOAD_CANCELLED */
  signal?: AbortSignal
}

/** 解析 XHR 响应体：与 readBody 相同的 JSON/文本约定 */
function parseXhrBody(xhr: XMLHttpRequest): unknown {
  if (xhr.status === 204 || !xhr.responseText) return undefined
  const type = xhr.getResponseHeader('content-type') ?? ''
  if (type.includes('application/json')) {
    try {
      return JSON.parse(xhr.responseText) as unknown
    } catch {
      return undefined
    }
  }
  return xhr.responseText
}

/**
 * multipart 上传。第二参数既兼容旧的 `(file, onProgress)` 调用，
 * 也支持传入选项对象以携带额外 form 字段与自定义目标路径。
 *
 * 用 XHR 而非 fetch：upload.onprogress 提供真实字节进度；
 * 超时独立于普通请求（默认 120s，VITE_UPLOAD_TIMEOUT 可调），
 * 大文件不再被 30s 请求超时误杀；options.signal 支持取消。
 */
export async function apiUpload<T>(
  file: File,
  onProgressOrOptions?: ((progress: number) => void) | ApiUploadOptions,
): Promise<T> {
  const options: ApiUploadOptions =
    typeof onProgressOrOptions === 'function'
      ? { onProgress: onProgressOrOptions }
      : (onProgressOrOptions ?? {})
  const onProgress = options.onProgress
  const settings = getSettings()
  const url = resolveUrl(options.url ?? settings.uploadUrl, settings.apiBaseUrl)
  const form = new FormData()
  if (options.fields) {
    for (const [key, value] of Object.entries(options.fields)) {
      form.append(key, String(value))
    }
  }
  form.append(options.fieldName ?? 'file', file)

  const xhr = new XMLHttpRequest()
  const body = await new Promise<unknown>((resolve, reject) => {
    const onAbort = () => xhr.abort()
    options.signal?.addEventListener('abort', onAbort, { once: true })
    const cleanup = () => options.signal?.removeEventListener('abort', onAbort)

    xhr.open('POST', url)
    xhr.withCredentials = true
    xhr.timeout = settings.uploadTimeout
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)))
      }
    }
    xhr.onload = () => {
      cleanup()
      const payload = parseXhrBody(xhr)
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload)
        return
      }
      const error = parseErrorBody(payload, xhr.status)
      notifyUnauthorized(error, options.url ?? '/uploads')
      reject(error)
    }
    xhr.onerror = () => {
      cleanup()
      reject(new ApiError('无法连接后端服务，请检查网络连接与服务地址', 0, 'NETWORK_ERROR'))
    }
    xhr.ontimeout = () => {
      cleanup()
      reject(new ApiError('上传超时，请检查网络后重试', 0, 'REQUEST_TIMEOUT'))
    }
    xhr.onabort = () => {
      cleanup()
      reject(new ApiError('上传已取消', 0, 'UPLOAD_CANCELLED'))
    }
    if (options.signal?.aborted) {
      cleanup()
      reject(new ApiError('上传已取消', 0, 'UPLOAD_CANCELLED'))
      return
    }
    xhr.send(form)
  })
  onProgress?.(100)
  const envelope = body as { data?: T } | undefined
  return (envelope && typeof envelope === 'object' && 'data' in envelope
    ? (envelope.data as T)
    : (body as T))
}

export function errorMessageOf(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return fallback
}

/**
 * 把生成服务返回的预览图地址改写成平台同源代理地址。
 *
 * 全景查看器需要把图片当作 WebGL 纹理，浏览器要求纹理来源通过 CORS 校验；
 * 生成服务不返回 CORS 头，直接加载会污染画布。走同源代理后既解决跨域，
 * 也避免把生成服务的真实地址暴露到前端。
 */
export function previewTextureUrl(remoteUrl?: string | null): string | undefined {
  if (!remoteUrl) return undefined
  // data:/blob:/相对路径本身同源，无需代理
  if (!/^https?:\/\//i.test(remoteUrl)) return remoteUrl
  const settings = getSettings()
  return resolveUrl(
    `/scene-assets/preview?url=${encodeURIComponent(remoteUrl)}`,
    settings.apiBaseUrl,
  )
}

export async function apiRequestOrNull<T>(
  path: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {},
): Promise<T | null> {
  try {
    return await apiRequest<T>(path, init, options)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
