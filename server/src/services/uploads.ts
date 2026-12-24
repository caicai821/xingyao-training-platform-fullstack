import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { PrismaClient } from '@prisma/client'
import type { MultipartFile } from '@fastify/multipart'
import type { AppConfig } from '../config/env.js'
import {
  AppError,
  guardianConsentRequired,
  notFound,
  uploadExpired,
} from '../utils/errors.js'
import { signUploadContent } from '../utils/signing.js'

/** 声明的 MIME → 魔数族；仅用于在内容一致时保留更精确的声明类型（如 audio/mp4 / video/mp4） */
const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'audio/wav': '.wav',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/webm': '.webm',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'application/pdf': '.pdf',
}

export type DetectedFormat =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'wav'
  | 'mp3'
  | 'mp4'
  | 'webm'
  | 'gif'
  | 'bmp'
  | 'tiff'
  | 'heic'
  | 'avif'
  | 'pdf'

type UploadCategory = 'image' | 'audio' | 'video' | 'document'

interface FormatInfo {
  mime: string
  ext: string
  category: UploadCategory
}

/** 真正支持落库与分析的格式；其余格式给出明确提示 */
const SUPPORTED_FORMATS: Partial<Record<DetectedFormat, FormatInfo>> = {
  jpeg: { mime: 'image/jpeg', ext: '.jpg', category: 'image' },
  png: { mime: 'image/png', ext: '.png', category: 'image' },
  webp: { mime: 'image/webp', ext: '.webp', category: 'image' },
  wav: { mime: 'audio/wav', ext: '.wav', category: 'audio' },
  mp3: { mime: 'audio/mpeg', ext: '.mp3', category: 'audio' },
  mp4: { mime: 'video/mp4', ext: '.mp4', category: 'video' },
  webm: { mime: 'video/webm', ext: '.webm', category: 'video' },
  pdf: { mime: 'application/pdf', ext: '.pdf', category: 'document' },
}

const UNSUPPORTED_LABELS: Partial<Record<DetectedFormat, string>> = {
  gif: 'GIF 动图',
  bmp: 'BMP 图片',
  tiff: 'TIFF 图片',
  heic: 'HEIC/HEIF（iPhone 照片）',
  avif: 'AVIF 图片',
}

/** 声明的 MIME → 魔数族；同一族的不同声明共享同一组魔数 */
function mimeFamily(mime: string): string | null {
  switch (mime) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpeg'
    case 'image/png':
      return 'png'
    case 'image/webp':
      return 'webp'
    case 'audio/wav':
      return 'wav'
    case 'audio/mpeg':
      return 'mp3'
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'video/mp4':
    case 'video/quicktime':
      return 'mp4'
    case 'audio/webm':
    case 'video/webm':
      return 'webm'
    case 'application/pdf':
      return 'pdf'
    default:
      return null
  }
}

/**
 * 读前 32 字节判定真实格式。
 * 以文件内容为准，声明的 MIME/扩展名只作为“更精确类型”的补充，
 * 避免 PNG/WebP 改名成 .jpg、或手机 HEIC 照片被误判为损坏。
 */
export function detectMime(buffer: Buffer): DetectedFormat | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg'
  }
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') {
    return 'png'
  }
  if (buffer.length >= 6 && buffer.toString('ascii', 0, 4) === 'GIF8') return 'gif'
  if (buffer.length >= 2 && buffer.toString('ascii', 0, 2) === 'BM') return 'bmp'
  if (buffer.length >= 4) {
    const le = buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00
    const be = buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a
    if (le || be) return 'tiff'
  }
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === '%PDF') return 'pdf'
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF') {
    const fourcc = buffer.toString('ascii', 8, 12)
    if (fourcc === 'WEBP') return 'webp'
    if (fourcc === 'WAVE') return 'wav'
  }
  if (buffer.length >= 3 && buffer.toString('ascii', 0, 3) === 'ID3') return 'mp3'
  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
    return 'mp3'
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12).toLowerCase()
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) {
      return 'heic'
    }
    if (brand === 'avif' || brand === 'avis') return 'avif'
    return 'mp4'
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'webm'
  }
  return null
}

/** 读前 32 字节做魔数判定，避免 50MB 文件整文件读入内存 */
async function readMagic(absolutePath: string): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of createReadStream(absolutePath, { start: 0, end: 31 })) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

/** 流式 sha256，避免大文件内存峰值 */
async function sha256File(absolutePath: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(absolutePath)) {
    hash.update(chunk as Buffer)
  }
  return hash.digest('hex')
}

/** 把 storageKey 解析为 uploads 目录下的绝对路径；越界路径直接拒绝。 */
export function resolveUploadPath(config: AppConfig, storageKey: string): string {
  const root = path.resolve(config.uploadDir)
  const absolute = path.resolve(root, storageKey)
  if (absolute !== root && !absolute.startsWith(root + path.sep)) {
    throw notFound('未找到对应的文件')
  }
  return absolute
}

function safeOriginalName(filename: string | undefined): string {
  const base = path.basename(filename ?? '').replace(/[\u0000-\u001f]/g, '').trim()
  return (base || 'upload').slice(0, 260)
}

interface SaveUploadOptions {
  maxBytes: number
  allowedCategories: UploadCategory[]
  /** 命中允许格式之外的类型时的提示 */
  notAllowedMessage?: string
  /** 无法识别文件内容格式时的转换提示 */
  unsupportedHint?: string
  policy?: {
    purpose: 'EVIDENCE' | 'NEURO_REPORT'
    category: string
    guardianConsent: boolean
  }
}

async function saveUploadInternal(
  prisma: PrismaClient,
  config: AppConfig,
  actorId: string,
  part: MultipartFile,
  options: SaveUploadOptions,
) {
  const declaredMime = part.mimetype === 'image/jpg' ? 'image/jpeg' : part.mimetype
  const declaredFamily = mimeFamily(declaredMime)

  const now = new Date()
  const directory = path.posix.join(
    String(now.getFullYear()),
    String(now.getMonth() + 1).padStart(2, '0'),
  )
  const baseName = randomUUID()
  // 先写入临时扩展名，等魔数判定后再改成真实扩展名
  const tempKey = path.posix.join(directory, `${baseName}.upload`)
  const tempPath = resolveUploadPath(config, tempKey)
  await mkdir(path.dirname(tempPath), { recursive: true, mode: 0o750 })

  try {
    // 流式限额：超过 options.maxBytes 立即中断（图片 2MB 不再先写满磁盘再拒绝）
    let received = 0
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length
        if (received > options.maxBytes) {
          callback(new AppError(413, 'UPLOAD_TOO_LARGE', '文件大小超过上传限制'))
          return
        }
        callback(null, chunk)
      },
    })
    await pipeline(part.file, limiter, createWriteStream(tempPath, { flags: 'wx' }))
  } catch (error) {
    await unlink(tempPath).catch(() => undefined)
    if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new AppError(413, 'UPLOAD_TOO_LARGE', '文件大小超过上传限制')
    }
    throw error
  }

  if (part.file.truncated) {
    await unlink(tempPath).catch(() => undefined)
    throw new AppError(413, 'UPLOAD_TOO_LARGE', '文件大小超过上传限制')
  }

  const fileStat = await stat(tempPath)
  if (fileStat.size === 0) {
    await unlink(tempPath).catch(() => undefined)
    throw new AppError(400, 'VALIDATION_ERROR', '上传的文件为空')
  }
  if (fileStat.size > options.maxBytes) {
    await unlink(tempPath).catch(() => undefined)
    throw new AppError(413, 'UPLOAD_TOO_LARGE', '文件大小超过上传限制')
  }

  // 以真实文件内容为准：声明的 MIME/扩展名可能与实际不符（PNG 改名 .jpg、HEIC 照片等）
  const detected = detectMime(await readMagic(tempPath))
  if (!detected) {
    await unlink(tempPath).catch(() => undefined)
    throw new AppError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      `无法识别文件内容格式（文件可能损坏或扩展名不正确）。${options.unsupportedHint ?? '请转换为 JPG、PNG 或 WebP 后重试'}`,
    )
  }
  const format = SUPPORTED_FORMATS[detected]
  if (!format) {
    await unlink(tempPath).catch(() => undefined)
    const label = UNSUPPORTED_LABELS[detected] ?? '未知格式'
    throw new AppError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      `文件实际格式为 ${label}，暂不支持。${options.unsupportedHint ?? '请转换为 JPG、PNG 或 WebP 后重新上传'}`,
    )
  }
  if (!options.allowedCategories.includes(format.category)) {
    await unlink(tempPath).catch(() => undefined)
    throw new AppError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      options.notAllowedMessage ?? '文件格式不在当前上传入口的支持范围内',
    )
  }

  const storageKey = path.posix.join(directory, `${baseName}${format.ext}`)
  const absolutePath = resolveUploadPath(config, storageKey)
  try {
    await rename(tempPath, absolutePath)
  } catch (error) {
    await unlink(tempPath).catch(() => undefined)
    throw error
  }

  // 声明类型与实际一致时保留更精确的 MIME（如 audio/mp4 而非 video/mp4）
  const storedMime =
    declaredFamily === detected && ALLOWED_MIME[declaredMime]
      ? declaredMime
      : format.mime

  const policy = options.policy
  try {
    const checksum = await sha256File(absolutePath)
    return await prisma.uploadFile.create({
      data: {
        originalName: safeOriginalName(part.filename),
        storageName: path.posix.basename(storageKey),
        mimeType: storedMime,
        size: fileStat.size,
        storageKey,
        checksum,
        uploadedById: actorId,
        ...(policy
          ? {
              category: policy.category,
              purpose: policy.purpose,
              guardianConsent: policy.guardianConsent,
              consentAt: policy.guardianConsent ? now : null,
              consentById: policy.guardianConsent ? actorId : null,
              retentionUntil: new Date(
                now.getTime() + config.evidenceRetentionDays * 86_400_000,
              ),
            }
          : {}),
      },
    })
  } catch (error) {
    await unlink(absolutePath).catch(() => undefined)
    throw error
  }
}

/** 既有图片上传：2MB 限额、图片白名单、行为完全不变 */
export async function saveUpload(
  prisma: PrismaClient,
  config: AppConfig,
  actorId: string,
  part: MultipartFile,
) {
  return saveUploadInternal(prisma, config, actorId, part, {
    maxBytes: config.maxUploadBytes,
    allowedCategories: ['image'],
    notAllowedMessage: '仅支持 JPG、PNG 或 WebP 格式的图片',
  })
}

export interface EvidenceUploadOptions {
  category?: string
  guardianConsent: boolean
}

/**
 * 多模态证据上传：独立 50MB 限额、写入隐私字段、监护人同意门禁。
 * purpose 固定为 'EVIDENCE'，与 SCENE_REFERENCE 完全隔离。
 */
export async function saveEvidenceUpload(
  prisma: PrismaClient,
  config: AppConfig,
  actorId: string,
  part: MultipartFile,
  options: EvidenceUploadOptions,
) {
  if (config.guardianConsentRequired && !options.guardianConsent) {
    part.file.resume()
    throw guardianConsentRequired()
  }
  return saveUploadInternal(prisma, config, actorId, part, {
    maxBytes: config.maxEvidenceUploadBytes,
    allowedCategories: ['image', 'audio', 'video'],
    policy: {
      purpose: 'EVIDENCE',
      category: options.category ?? 'EVIDENCE',
      guardianConsent: options.guardianConsent,
    },
  })
}

/**
 * 神经评估报告原件上传：仅允许 PDF 或常见图片，purpose=NEURO_REPORT。
 * 只能通过登录会话读取（不接受通用短期签名链接），与证据媒体和场景素材隔离。
 */
export async function saveNeuroReportUpload(
  prisma: PrismaClient,
  config: AppConfig,
  actorId: string,
  part: MultipartFile,
  options: { guardianConsent: boolean },
) {
  if (config.guardianConsentRequired && !options.guardianConsent) {
    part.file.resume()
    throw new AppError(
      403,
      'GUARDIAN_CONSENT_REQUIRED',
      '上传儿童神经评估报告前必须取得监护人同意',
    )
  }
  return saveUploadInternal(prisma, config, actorId, part, {
    maxBytes: config.maxEvidenceUploadBytes,
    allowedCategories: ['image', 'document'],
    notAllowedMessage: '仅支持 PDF、JPG、PNG 或 WebP 格式的报告原件',
    unsupportedHint: '请上传 PDF、JPG、PNG 或 WebP 格式的报告原件',
    policy: {
      purpose: 'NEURO_REPORT',
      category: 'NEURO_REPORT',
      guardianConsent: options.guardianConsent,
    },
  })
}

export function createSignedContentUrl(config: AppConfig, fileId: string): string {
  const expiresAt = Date.now() + config.uploadSignedUrlTtlMs
  const signature = signUploadContent(config.uploadSigningSecret, fileId, expiresAt)
  return `${config.publicBaseUrl}/api/v1/uploads/${fileId}/content?expires=${expiresAt}&signature=${signature}`
}

export async function getUpload(prisma: PrismaClient, id: string) {
  const file = await prisma.uploadFile.findUnique({ where: { id } })
  if (!file) throw notFound('未找到对应的文件')
  return file
}

export async function getUploadContent(
  prisma: PrismaClient,
  config: AppConfig,
  id: string,
) {
  const file = await getUpload(prisma, id)
  if (file.purgedAt) {
    throw uploadExpired()
  }
  if (file.retentionUntil && file.retentionUntil.getTime() < Date.now()) {
    throw uploadExpired()
  }
  const absolutePath = resolveUploadPath(config, file.storageKey)
  try {
    const fileStat = await stat(absolutePath)
    if (!fileStat.isFile()) throw new Error('not a file')
  } catch {
    throw notFound('文件内容已丢失')
  }
  return { file, absolutePath }
}

export function createUploadReadStream(absolutePath: string) {
  return createReadStream(absolutePath)
}
