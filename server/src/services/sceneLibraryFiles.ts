import { randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { access, copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createGunzip } from 'node:zlib'
import type { AppConfig } from '../config/env.js'
import { conflict } from '../utils/errors.js'

const thumbnailTypes = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' } as const
type ThumbnailExtension = keyof typeof thumbnailTypes

function assetDirectory(uploadDir: string, assetId: string) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(assetId)) throw conflict('场景资源标识无效')
  return path.join(uploadDir, 'scene-library', assetId)
}

async function readableFile(file: string) {
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size === 0) return undefined
    await access(file, constants.R_OK)
    return { path: file, size: info.size }
  } catch {
    return undefined
  }
}

export async function validSpz(file: string): Promise<boolean> {
  if (!await readableFile(file)) return false
  const input = createReadStream(file)
  const gzip = createGunzip()
  input.on('error', (error) => gzip.destroy(error))
  input.pipe(gzip)
  const header = Buffer.alloc(16)
  let bytes = 0
  let expected = 0
  let hasExtensions = false
  try {
    for await (const chunk of gzip) {
      const data = chunk as Buffer
      if (bytes < header.length) data.copy(header, bytes, 0, header.length - bytes)
      bytes += data.length
      if (bytes < header.length) continue
      if (!expected) {
        const version = header.readUInt32LE(4)
        const points = header.readUInt32LE(8)
        const degree = header[12]
        if (header.toString('ascii', 0, 4) !== 'NGSP' || ![1, 2, 3].includes(version) ||
          points === 0 || degree > 4) return false
        // SPZ v1–v3，位置、旋转、透明度、颜色、缩放和球谐系数。
        const bytesPerPoint = (version === 1 ? 6 : 9) + (version === 3 ? 4 : 3) +
          1 + 3 + 3 + ((degree + 1) ** 2 - 1) * 3
        expected = header.length + points * bytesPerPoint
        hasExtensions = (header[14] & 2) !== 0
      }
      if (!hasExtensions && bytes > expected) return false
    }
    return expected > 0 && (hasExtensions ? bytes > expected : bytes === expected)
  } catch {
    return false
  } finally {
    input.destroy()
    gzip.destroy()
  }
}

async function thumbnailExtension(file: string): Promise<ThumbnailExtension | undefined> {
  const handle = await open(file, 'r')
  try {
    const header = Buffer.alloc(12)
    await handle.read(header, 0, header.length, 0)
    if (header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return '.jpg'
    if (header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png'
    if (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') return '.webp'
    return undefined
  } finally {
    await handle.close()
  }
}

export async function stageSceneLibraryFiles(uploadDir: string, assetId: string, spzPath: string, thumbnailPath?: string) {
  if (!await validSpz(spzPath)) throw conflict('场景文件无法读取或不是受支持的 SPZ 文件')
  const extension = thumbnailPath ? await thumbnailExtension(thumbnailPath) : undefined
  if (thumbnailPath && !extension) throw conflict('缩略图须为 JPG、PNG 或 WebP')
  const root = assetDirectory(uploadDir, assetId)
  const key = randomUUID()
  const staging = path.join(root, key)
  await mkdir(root, { recursive: true })
  await mkdir(staging)
  const pointer = path.join(root, `staged-${key}.tmp`)
  try {
    await copyFile(spzPath, path.join(staging, 'scene.spz'), constants.COPYFILE_EXCL)
    if (thumbnailPath && extension) {
      await copyFile(thumbnailPath, path.join(staging, `thumbnail${extension}`), constants.COPYFILE_EXCL)
    }
    await writeFile(pointer, key, { flag: 'wx' })
    await rename(pointer, path.join(root, 'staged'))
  } catch (error) {
    await rm(pointer, { force: true }).catch(() => undefined)
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

async function stagedDirectory(root: string) {
  try {
    const key = await readFile(path.join(root, 'staged'), 'utf8')
    return /^[a-f0-9-]{36}$/.test(key) ? path.join(root, key) : undefined
  } catch {
    return undefined
  }
}

async function thumbnailFile(directory: string) {
  for (const extension of Object.keys(thumbnailTypes) as ThumbnailExtension[]) {
    const file = await readableFile(path.join(directory, `thumbnail${extension}`))
    if (file) return { ...file, extension, contentType: thumbnailTypes[extension] }
  }
  return undefined
}

export async function prepareSceneLibraryVersion(
  config: AppConfig,
  assetId: string,
  version: number,
  sceneFileUrl: string | null,
) {
  const root = assetDirectory(config.uploadDir, assetId)
  const staged = await stagedDirectory(root)
  const localPath = /^\/scenes\/[a-zA-Z0-9_-]+\/scene\.spz$/.test(sceneFileUrl ?? '') ? sceneFileUrl : null
  const staticRoot = config.webDistDir ?? path.resolve('..', 'public')
  const source = staged
    ? path.join(staged, 'scene.spz')
    : localPath ? path.join(staticRoot, localPath) : undefined
  if (!source || !await validSpz(source)) {
    throw conflict('找不到可上架的 SPZ 文件，请先登记场景文件')
  }
  const resourceKey = randomUUID()
  const versionRoot = path.join(root, String(version))
  const directory = path.join(versionRoot, resourceKey)
  await mkdir(versionRoot, { recursive: true })
  await mkdir(directory)
  try {
    await copyFile(source, path.join(directory, 'scene.spz'), constants.COPYFILE_EXCL)
    const thumbnail = staged ? await thumbnailFile(staged) : undefined
    if (thumbnail) {
      await copyFile(thumbnail.path, path.join(directory, `thumbnail${thumbnail.extension}`), constants.COPYFILE_EXCL)
    }
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
  return resourceKey
}

export async function readSceneLibraryFile(
  uploadDir: string,
  asset: { id: string; libraryVersion: number; libraryResourceKey: string | null },
  resource: 'scene.spz' | 'thumbnail',
) {
  if (!asset.libraryResourceKey || !/^[a-f0-9-]{36}$/.test(asset.libraryResourceKey)) return
  const root = assetDirectory(uploadDir, asset.id)
  const directory = path.join(root, String(asset.libraryVersion), asset.libraryResourceKey)
  if (resource === 'thumbnail') return thumbnailFile(directory)
  const file = await readableFile(path.join(directory, 'scene.spz'))
  return file && { ...file, contentType: 'application/octet-stream' }
}
