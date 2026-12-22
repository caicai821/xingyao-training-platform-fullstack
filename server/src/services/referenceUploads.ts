import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { PrismaClient } from '@prisma/client'
import type { AppConfig } from '../config/env.js'
import { AppError } from '../utils/errors.js'
import { resolveUploadPath } from './uploads.js'

export function referenceUploadConfigured(config: AppConfig): boolean {
  return config.sceneReferenceUploadMode === 'adapter' || Boolean(config.sceneReferenceUploadUrl)
}

/** 参考图外传前的兜底约束：只允许图片、限制体积，避免把证据音视频原样转发出去 */
const MAX_REFERENCE_BYTES = 10 * 1024 * 1024
const REFERENCE_CACHE_LIMIT = 100

/** 提交失败重试时复用已上传图片的地址或文件编号。 */
const uploadedReferenceCache = new Map<string, string>()

function cachedReference(key: string): string | undefined {
  const value = uploadedReferenceCache.get(key)
  if (value) {
    uploadedReferenceCache.delete(key)
    uploadedReferenceCache.set(key, value)
  }
  return value
}

function rememberReference(key: string, reference: string): void {
  uploadedReferenceCache.set(key, reference)
  if (uploadedReferenceCache.size > REFERENCE_CACHE_LIMIT) {
    const oldest = uploadedReferenceCache.keys().next().value
    if (oldest !== undefined) uploadedReferenceCache.delete(oldest)
  }
}

/** 上传参考图，返回网关托管地址或适配器的私有文件编号。 */
export async function uploadReferenceImages(
  prisma: PrismaClient,
  config: AppConfig,
  imageIds: string[],
): Promise<string[]> {
  const useAdapter = config.sceneReferenceUploadMode === 'adapter'
  const baseUrl = useAdapter ? config.sceneProvider.url : config.sceneReferenceUploadUrl
  const uploadUrl = baseUrl && useAdapter ? `${baseUrl.replace(/\/+$/, '')}/uploads` : baseUrl
  const token = useAdapter ? config.sceneProvider.token : config.sceneReferenceUploadToken
  if (!uploadUrl) {
    throw new AppError(500, 'PROVIDER_NOT_CONFIGURED', '参考图上传地址未配置')
  }
  if (!token) {
    throw new AppError(500, 'PROVIDER_NOT_CONFIGURED', '参考图上传令牌未配置')
  }

  const references: string[] = []
  for (const imageId of imageIds) {
    const file = await prisma.uploadFile.findUnique({ where: { id: imageId } })
    if (!file) {
      throw new AppError(400, 'REFERENCE_MISSING', '参考图不存在或已被清理，请重新上传')
    }
    if (file.purgedAt) {
      throw new AppError(400, 'VALIDATION_ERROR', '参考图已被清理，请重新上传')
    }
    if (!file.mimeType.toLowerCase().startsWith('image/')) {
      throw new AppError(400, 'VALIDATION_ERROR', '场景参考图必须是图片文件')
    }
    if (file.size > MAX_REFERENCE_BYTES) {
      throw new AppError(413, 'UPLOAD_TOO_LARGE', '参考图不能超过 10MB')
    }

    const cacheKey = `${config.sceneReferenceUploadMode}\n${uploadUrl}\n${file.id}`
    const cached = cachedReference(cacheKey)
    if (cached) {
      references.push(cached)
      continue
    }

    let bytes: Buffer
    try {
      bytes = await readFile(resolveUploadPath(config, file.storageKey))
    } catch {
      throw new AppError(
        502,
        'REFERENCE_READ_FAILED',
        '无法读取本地参考图，请重新上传',
      )
    }

    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      config.sceneReferenceUploadTimeoutMs,
    )
    try {
      const requestUrl = new URL(uploadUrl)
      const filename = file.originalName || basename(file.storageKey)
      if (useAdapter) requestUrl.searchParams.set('filename', filename)
      const response = await fetch(requestUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': file.mimeType,
          'X-File-Name': encodeURIComponent(filename),
        },
        body: new Uint8Array(bytes),
        redirect: useAdapter ? 'error' : undefined,
        signal: controller.signal,
      })
      if (!response.ok) {
        const status = response.status
        const transient = status >= 500 || status === 429 || status === 408
        const suggestion = status === 401 || status === 403
          ? '请检查上传服务令牌和权限'
          : transient ? '上传服务暂时不可用' : '请检查参考图和上传服务配置'
        throw new AppError(502, transient ? 'REFERENCE_UPLOAD_UNAVAILABLE' : 'REFERENCE_UPLOAD_REJECTED',
          `参考图上传失败（HTTP ${status}），${suggestion}`)
      }

      const payload = (await response.json().catch(() => null)) as { url?: unknown; uploadId?: unknown } | null
      const reference = useAdapter ? payload?.uploadId : payload?.url
      const expectedFormat = useAdapter ? /^[a-f0-9]{16}\.(?:jpg|jpeg|png|webp|bmp)$/ : /^https?:\/\//i
      if (typeof reference !== 'string' || !expectedFormat.test(reference)) {
        throw new AppError(502, 'REFERENCE_UPLOAD_INVALID_RESPONSE', '参考图上传服务未返回有效的图片引用')
      }
      rememberReference(cacheKey, reference)
      references.push(reference)
    } catch (error) {
      if (error instanceof AppError) throw error
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AppError(504, 'PROVIDER_TIMEOUT', '参考图上传超时，请稍后重试')
      }
      throw new AppError(
        502,
        'REFERENCE_UPLOAD_UNAVAILABLE',
        '无法连接参考图上传服务，请检查网络',
      )
    } finally {
      clearTimeout(timer)
    }
  }
  return references
}
