import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { AppConfig } from '../config/env.js'
import { AppError } from '../utils/errors.js'
import { fetchPreviewImage, previewOriginAllowlist } from './previewFetch.js'

/**
 * 场景预览图本地缓存。
 *
 * 背景：3D 生成服务跑在单独的 GPU 机器上，无法保证始终在线。
 * 只要图片曾经成功取到过一次（任务成功时预抓，或用户打开过资产），
 * 就落盘保存，之后生成服务关机也能继续查看已生成的场景。
 *
 * 治理约束（本机磁盘长期紧张）：
 * - key 用规范化 URL（去 query/fragment），签名参数变体不会重复刷盘；
 * - 总容量上限 CACHE_BUDGET_BYTES，写入时顺带按 savedAt 做 LRU 清理；
 * - 读写全程流式（临时文件 + rename），内存占用为 chunk 级。
 */

export interface CachedPreview {
  filePath: string
  contentType: string
  size: number
}

const MAX_BYTES = 40 * 1024 * 1024
const CACHE_BUDGET_BYTES = 2 * 1024 * 1024 * 1024

function cacheDirOf(config: AppConfig): string {
  return path.join(config.uploadDir, 'scene-previews')
}

/** 规范化：同一图片的签名 URL 变体（query/fragment 不同）共享一个缓存条目。 */
function cacheKeyOf(url: string): string {
  let normalized = url
  try {
    const parsed = new URL(url)
    normalized = `${parsed.origin}${parsed.pathname}`
  } catch {
    // 非法 URL 由调用方拦截；这里兜底用原值
  }
  return createHash('sha256').update(normalized).digest('hex')
}

const EXT_BY_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/avif': 'avif',
}

export function isRemoteImageUrl(raw?: string | null): raw is string {
  if (!raw) return false
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export async function readPreviewCache(
  config: AppConfig,
  url: string,
): Promise<CachedPreview | null> {
  const file = path.join(cacheDirOf(config), cacheKeyOf(url))
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size === 0) return null
    let contentType = 'image/png'
    try {
      const meta = JSON.parse(await readFile(`${file}.json`, 'utf8')) as { contentType?: string }
      if (meta.contentType) contentType = meta.contentType
    } catch {
      // 元数据缺失时按 PNG 处理，图片本身仍可用
    }
    return { filePath: file, contentType, size: info.size }
  } catch {
    return null
  }
}

interface CacheEntry {
  key: string
  size: number
  savedAt: number
}

/** 单进程内串行化清理，避免并发写入时重复扫描/互删。 */
let evictionInFlight: Promise<void> | null = null

async function evictOverBudget(dir: string): Promise<void> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return
  }
  const entries: CacheEntry[] = []
  let total = 0
  for (const name of names) {
    // 数据文件是无扩展名的 sha256；跳过元数据与写入中的临时文件
    if (name.endsWith('.json') || name.includes('.tmp-')) continue
    const filePath = path.join(dir, name)
    try {
      const info = await stat(filePath)
      if (!info.isFile()) continue
      let savedAt = info.mtimeMs
      try {
        const meta = JSON.parse(await readFile(`${filePath}.json`, 'utf8')) as {
          savedAt?: string
        }
        if (meta.savedAt) savedAt = new Date(meta.savedAt).getTime() || savedAt
      } catch {
        // 旧版本缓存没有元数据，按文件修改时间参与 LRU
      }
      entries.push({ key: name, size: info.size, savedAt })
      total += info.size
    } catch {
      // 读取间隙被清理的文件直接跳过
    }
  }
  if (total <= CACHE_BUDGET_BYTES) return
  entries.sort((a, b) => a.savedAt - b.savedAt)
  for (const entry of entries) {
    if (total <= CACHE_BUDGET_BYTES) break
    await rm(path.join(dir, entry.key), { force: true })
    await rm(path.join(dir, `${entry.key}.json`), { force: true })
    total -= entry.size
  }
}

function scheduleEviction(dir: string): Promise<void> {
  if (!evictionInFlight) {
    evictionInFlight = evictOverBudget(dir).finally(() => {
      evictionInFlight = null
    })
  }
  return evictionInFlight
}

/**
 * 流式写入缓存：上游 body → 临时文件（计数限流）→ rename 为正式条目。
 * 超过 maxBytes 抛 AppError(413, TOO_LARGE)；其余 IO 错误原样抛出，
 * 由调用方决定降级策略。写入成功后顺带触发预算清理。
 */
export async function cachePreviewStream(
  config: AppConfig,
  url: string,
  body: ReadableStream<Uint8Array>,
  contentType: string,
  maxBytes: number = MAX_BYTES,
): Promise<CachedPreview> {
  const dir = cacheDirOf(config)
  const key = cacheKeyOf(url)
  const file = path.join(dir, key)
  const tmp = path.join(dir, `${key}.tmp-${randomUUID()}`)
  await mkdir(dir, { recursive: true })

  let size = 0
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length
      if (size > maxBytes) {
        callback(new AppError(413, 'TOO_LARGE', '预览图超出允许的体积上限'))
        return
      }
      callback(null, chunk)
    },
  })

  try {
    await pipeline(Readable.fromWeb(body), limiter, createWriteStream(tmp, { flags: 'wx' }))
    await rename(tmp, file)
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
  await writeFile(
    `${file}.json`,
    JSON.stringify({ contentType, url, savedAt: new Date().toISOString() }),
  )
  await scheduleEviction(dir)
  return { filePath: file, contentType, size }
}

/**
 * 主动把远程预览图抓进本地缓存。失败时静默返回 false —— 这是锦上添花，
 * 不能让缓存问题影响任务本身的结果。
 * 来源白名单与逐跳重定向校验与代理路由共用（防 SSRF）。
 */
export async function prefetchPreview(config: AppConfig, url?: string | null): Promise<boolean> {
  if (!isRemoteImageUrl(url)) return false
  if (await readPreviewCache(config, url)) return true

  try {
    const upstream = await fetchPreviewImage(previewOriginAllowlist(config), url, {
      timeoutMs: 20000,
    })
    if (!upstream.ok || !upstream.body) return false
    const contentType = upstream.headers.get('content-type') ?? ''
    if (!contentType.startsWith('image/')) return false
    const declaredLength = Number(upstream.headers.get('content-length') ?? '0')
    if (declaredLength > MAX_BYTES) return false
    await cachePreviewStream(config, url, upstream.body, contentType)
    return true
  } catch {
    return false
  }
}

/** 供静态挂载/调试时推测扩展名 */
export function extensionFor(contentType: string): string {
  return EXT_BY_TYPE[contentType] ?? 'bin'
}