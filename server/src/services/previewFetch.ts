import type { AppConfig } from '../config/env.js'
import { AppError } from '../utils/errors.js'

/**
 * 预览图抓取守卫：代理路由与任务成功后的预取共用同一套来源白名单，
 * 并且手动跟随重定向、逐跳校验 origin，防止白名单源通过 302 把请求
 * 指向内网地址（SSRF）。
 */

/** 允许的预览图来源：已配置的生成服务 + 平台自身。 */
export function previewOriginAllowlist(config: AppConfig): Set<string> {
  const origins = new Set<string>()
  for (const raw of [config.sceneProvider.url, config.publicBaseUrl]) {
    if (!raw) continue
    try {
      const parsed = new URL(raw)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin)
      }
    } catch {
      // 配置项不是合法 URL 时忽略，不阻断服务启动
    }
  }
  return origins
}

export function isAllowedPreviewOrigin(allowlist: Set<string>, url: URL): boolean {
  return (
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    allowlist.has(url.origin)
  )
}

/**
 * 抓取预览图。重定向不自动跟随：每一跳都重新校验白名单，最多 3 跳；
 * 整个链路共享一个超时预算。非 3xx 响应原样返回，由调用方判断状态码。
 */
export async function fetchPreviewImage(
  allowlist: Set<string>,
  rawUrl: string,
  options: { timeoutMs?: number; maxRedirects?: number; accept?: string; signal?: AbortSignal } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 20_000
  const maxRedirects = options.maxRedirects ?? 3
  let current = new URL(rawUrl)
  const controller = new AbortController()
  const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      if (!isAllowedPreviewOrigin(allowlist, current)) {
        throw new AppError(
          403,
          'ORIGIN_NOT_ALLOWED',
          '该预览地址不在允许的来源范围内',
        )
      }
      const response = await fetch(current, {
        redirect: 'manual',
        signal,
        headers: { accept: options.accept ?? 'image/*' },
      })
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) {
          throw new AppError(
            502,
            'UPSTREAM_ERROR',
            '生成服务返回了缺少目标地址的重定向',
          )
        }
        current = new URL(location, current)
        continue
      }
      return response
    }
    throw new AppError(502, 'UPSTREAM_ERROR', '预览图重定向次数过多')
  } finally {
    clearTimeout(timer)
  }
}
