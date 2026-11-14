import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)

/** DeepSeek 图片单张上限 32MiB、请求体 48MiB；这里留出安全余量 */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
/** DeepSeek ASR 单文件上限 8MiB、时长上限 120s */
export const ASR_MAX_DURATION_MS = 120_000
const ASR_MAX_BYTES = 8 * 1024 * 1024
const FFMPEG_TIMEOUT_MS = 60_000

export interface PreparedImage {
  buffer: Buffer
  mimeType: string
  bytes: number
  downscaled: boolean
}

export interface PreparedAudio {
  buffer: Buffer
  durationMs: number
  trimmed: boolean
}

export interface PreparedFrames {
  frames: Array<{ buffer: Buffer; mimeType: string }>
  durationMs: number
  frameCount: number
}

export interface MediaTools {
  prepareImage(filePath: string, mimeType?: string): Promise<PreparedImage>
  prepareAudio(filePath: string): Promise<PreparedAudio>
  extractVideoFrames(filePath: string, count?: number): Promise<PreparedFrames>
}

let cachedFfmpegPath: string | undefined

/** 优先 FFMPEG_PATH，其次使用 npm 内置二进制（随平台包分发，不依赖 GitHub 下载） */
export function resolveFfmpegPath(explicit?: string): string {
  if (explicit) {
    if (!existsSync(explicit)) {
      throw new Error(`FFMPEG_PATH 指向的文件不存在：${explicit}`)
    }
    return explicit
  }
  if (cachedFfmpegPath && existsSync(cachedFfmpegPath)) return cachedFfmpegPath
  try {
    const installer = require('@ffmpeg-installer/ffmpeg') as { path?: string }
    if (installer.path && existsSync(installer.path)) {
      cachedFfmpegPath = installer.path
      return installer.path
    }
  } catch {
    // 交给下面的统一报错
  }
  throw new Error(
    '未找到 ffmpeg。请在 server 目录安装 @ffmpeg-installer/ffmpeg，或通过 FFMPEG_PATH 指定可执行文件',
  )
}

function tail(text: string, limit = 400): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.length > limit ? normalized.slice(-limit) : normalized
}

/** 运行 ffmpeg；超时或非 0 退出都转成可读错误，且不携带任何请求内容 */
function runFfmpeg(
  ffmpegPath: string,
  args: string[],
  options: { timeoutMs?: number; allowFailure?: boolean } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpegPath,
      ['-hide_banner', '-nostdin', '-y', ...args],
      { windowsHide: true },
    )
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('ffmpeg 处理超时，请缩短样本或稍后重试'))
    }, options.timeoutMs ?? FFMPEG_TIMEOUT_MS)

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
      if (stderr.length > 40_000) stderr = stderr.slice(-20_000)
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error(`ffmpeg 启动失败：${error.message}`))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0 || options.allowFailure) {
        resolve(stderr)
        return
      }
      reject(new Error(`ffmpeg 处理失败（exit ${code ?? 'unknown'}）：${tail(stderr)}`))
    })
  })
}

export function parseFfmpegDurationMs(stderr: string): number | null {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
  if (!match) return null
  const [, h, m, s] = match
  return (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000
}

async function withTempDir<T>(prefix: string, handler: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix))
  try {
    return await handler(dir)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function guessMimeType(filePath: string, fallback?: string): string {
  if (fallback?.startsWith('image/')) return fallback
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  return 'image/jpeg'
}

/**
 * 手写图片：缩到长边 ≤1568px 的 JPEG（DeepSeek 内部也会缩到约 1300px，提前缩可减少上传与耗时）。
 * ffmpeg 不可用或处理失败时回退原始文件，只要不超过图片上限。
 */
export async function prepareImage(
  filePath: string,
  mimeType: string | undefined,
  ffmpegPath?: string,
): Promise<PreparedImage> {
  const original = await readFile(filePath)
  if (original.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(`手写图片超过 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)}MB，请压缩后再上传`)
  }

  try {
    const ffmpeg = resolveFfmpegPath(ffmpegPath)
    const prepared = await withTempDir('xingyao-img-', async (dir) => {
      const out = path.join(dir, 'prepared.jpg')
      await runFfmpeg(ffmpeg, [
        '-i',
        filePath,
        '-vf',
        "scale='min(1568,iw)':-2",
        '-frames:v',
        '1',
        '-q:v',
        '3',
        out,
      ])
      return readFile(out)
    })
    return {
      buffer: prepared,
      mimeType: 'image/jpeg',
      bytes: prepared.byteLength,
      downscaled: true,
    }
  } catch {
    // 没有 ffmpeg 时仍可分析常见图片格式
    return {
      buffer: original,
      mimeType: guessMimeType(filePath, mimeType),
      bytes: original.byteLength,
      downscaled: false,
    }
  }
}

/**
 * 语音：转 mono / 16kHz / 16-bit PCM WAV；超过 120 秒截断。
 * DeepSeek ASR 只接受 WAV / Ogg Opus，且限制 8MiB、120 秒。
 */
export async function prepareAudio(
  filePath: string,
  ffmpegPath?: string,
): Promise<PreparedAudio> {
  const ffmpeg = resolveFfmpegPath(ffmpegPath)
  return withTempDir('xingyao-audio-', async (dir) => {
    const out = path.join(dir, 'prepared.wav')
    const stderr = await runFfmpeg(ffmpeg, [
      '-i',
      filePath,
      '-vn',
      '-t',
      String(ASR_MAX_DURATION_MS / 1000),
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      out,
    ])
    const durationMs = parseFfmpegDurationMs(stderr) ?? 0
    if (durationMs === 0) {
      throw new Error('无法读取音频时长，请确认文件包含有效音轨')
    }
    const buffer = await readFile(out)
    if (buffer.byteLength > ASR_MAX_BYTES) {
      throw new Error('转换后的音频仍超过 8MB，请缩短语音片段')
    }
    return {
      buffer,
      durationMs,
      trimmed: durationMs > ASR_MAX_DURATION_MS + 500,
    }
  })
}

/** 视频：按 5%–95% 均匀抽帧，避免首尾黑帧；单帧缩到 ≤1024px */
export async function extractVideoFrames(
  filePath: string,
  count = 8,
  ffmpegPath?: string,
): Promise<PreparedFrames> {
  const ffmpeg = resolveFfmpegPath(ffmpegPath)
  const frameCount = Math.min(Math.max(1, Math.trunc(count)), 12)
  const probe = await runFfmpeg(ffmpeg, ['-i', filePath], { allowFailure: true })
  const durationMs = parseFfmpegDurationMs(probe) ?? 0

  return withTempDir('xingyao-video-', async (dir) => {
    const times: number[] = []
    if (durationMs < 1000) {
      times.push(0)
    } else {
      for (let index = 0; index < frameCount; index += 1) {
        const ratio = frameCount === 1 ? 0.5 : 0.05 + (0.9 * index) / (frameCount - 1)
        times.push((durationMs / 1000) * ratio)
      }
    }

    const frames: Array<{ buffer: Buffer; mimeType: string }> = []
    for (const [index, seconds] of times.entries()) {
      const out = path.join(dir, `frame-${index}.jpg`)
      try {
        await runFfmpeg(ffmpeg, [
          '-ss',
          seconds.toFixed(3),
          '-i',
          filePath,
          '-frames:v',
          '1',
          '-vf',
          "scale='min(1024,iw)':-2",
          '-q:v',
          '4',
          out,
        ])
        const buffer = await readFile(out)
        if (buffer.byteLength > 0) frames.push({ buffer, mimeType: 'image/jpeg' })
      } catch {
        // 个别时间点失败（例如接近 EOF）时保留其余帧
      }
    }

    if (!frames.length) {
      throw new Error('未能从视频中抽取有效画面，请更换视频后重试')
    }
    return { frames, durationMs, frameCount: frames.length }
  })
}

export function createMediaTools(ffmpegPath?: string): MediaTools {
  return {
    prepareImage: (filePath, mimeType) => prepareImage(filePath, mimeType, ffmpegPath),
    prepareAudio: (filePath) => prepareAudio(filePath, ffmpegPath),
    extractVideoFrames: (filePath, count = 8) =>
      extractVideoFrames(filePath, count, ffmpegPath),
  }
}
