import type { AppConfig } from '../config/env.js'
import { AppError } from '../utils/errors.js'
import { fetchPreviewImage, isAllowedPreviewOrigin, previewOriginAllowlist } from './previewFetch.js'
import { cachePreviewStream, readPreviewCache, type CachedPreview } from './scenePreviewCache.js'
// 真实 World 1.0 场景的 glb 普遍 250~300MB（700 万顶点左右），256MB 上限会把正常结果挡在门外
const LIMIT = 512 * 1024 * 1024
export function createProjectionModelReader(config: AppConfig) {
  const origins = previewOriginAllowlist(config)
  const pending = new Map<string, Promise<CachedPreview>>()
  async function download(url: string, format: 'glb' | 'ply', contentType: string) {
    let response
    try {
      response = await fetchPreviewImage(origins, url, { accept: '*/*', signal: AbortSignal.timeout(120_000) })
    }
    catch (error) {
      if (error instanceof AppError)
        throw error
      throw new AppError(502, 'UPSTREAM_ERROR', '暂时无法从生成服务读取漫游模型')
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new AppError(502, 'UPSTREAM_ERROR', '生成服务未返回可下载的漫游模型')
    }
    if (Number(response.headers.get('content-length')) > LIMIT) {
      await response.body.cancel()
      throw new AppError(413, 'TOO_LARGE', '漫游模型超过 512 MB')
    }
    const expected = Buffer.from(format === 'glb' ? 'glTF' : 'ply')
    let prefix = Buffer.alloc(0)
    const verified = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, output) {
        if (prefix.length === expected.length) {
          output.enqueue(chunk)
          return
        }
        const remaining = expected.length - prefix.length
        prefix = Buffer.concat([prefix, Buffer.from(chunk.subarray(0, remaining))])
        if (prefix.length < expected.length)
          return
        if (!prefix.equals(expected))
          throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', '漫游模型格式无效')
        output.enqueue(prefix)
        if (chunk.length > remaining)
          output.enqueue(chunk.subarray(remaining))
      },
      flush() {
        if (prefix.length !== expected.length)
          throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', '漫游模型内容不完整')
      },
    }))
    try {
      return await cachePreviewStream(config, url, verified, contentType, LIMIT)
    }
    catch (error) {
      if (error instanceof AppError && error.code === 'TOO_LARGE') {
        throw new AppError(413, 'TOO_LARGE', '漫游模型超过 512 MB')
      }
      if (error instanceof AppError)
        throw error
      throw new AppError(502, 'UPSTREAM_ERROR', '漫游模型下载中断，请重试')
    }
  }
  return async (url: string, format: 'glb' | 'ply') => {
    if (!isAllowedPreviewOrigin(origins, new URL(url))) {
      throw new AppError(403, 'ORIGIN_NOT_ALLOWED', '该模型不在允许的来源范围内')
    }
    const contentType = format === 'glb' ? 'model/gltf-binary' : 'application/octet-stream'
    const cached = await readPreviewCache(config, url)
    if (cached?.contentType === contentType)
      return cached
    const existing = pending.get(url)
    if (existing)
      return existing
    const request = download(url, format, contentType).finally(() => pending.delete(url))
    pending.set(url, request)
    return request
  }
}
