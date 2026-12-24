import { z } from 'zod'

const adapterHealth = z.object({
  status: z.literal('ok'),
  backend: z.enum(['world', 'http', 'mock']).optional(),
})
const missingJob = z.object({ error: z.object({ code: z.literal('JOB_NOT_FOUND') }) })

export type SceneProbeStatus = 'online' | 'offline' | 'unauthorized' | 'unverified'

export interface SceneProbeResult {
  status: SceneProbeStatus
  backend?: 'world' | 'http' | 'mock'
}

export async function probeSceneConnection(
  url: string,
  token: string,
): Promise<SceneProbeResult> {
  let endpoint: URL
  try {
    endpoint = new URL(url)
  } catch {
    return { status: 'unverified' }
  }
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    return { status: 'unverified' }
  }

  endpoint.search = ''
  endpoint.hash = ''
  const basePath = endpoint.pathname.replace(/\/+$/, '')
  const healthUrl = new URL(endpoint)
  healthUrl.pathname = basePath.replace(/\/(?:api\/)?v1$/, '') + '/healthz'
  const signal = AbortSignal.timeout(5000)
  const health = await fetch(healthUrl, { signal, redirect: 'error' }).catch(() => undefined)
  if (!health) return { status: 'offline' }
  const verified = adapterHealth.safeParse(await health.json().catch(() => null))
  if (!health.ok || !verified.success) return { status: 'unverified' }

  // 查询约定的空作业验证令牌。该请求不会创建作业。
  endpoint.pathname = basePath + '/jobs/qicheng-connection-check'
  const result = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
    redirect: 'error',
  }).catch(() => undefined)
  if (!result) return { status: 'unverified' }
  if (result.status === 401 || result.status === 403) return { status: 'unauthorized' }
  if ((result.ok || result.status === 404) && missingJob.safeParse(await result.json().catch(() => null)).success) {
    return { status: 'online', backend: verified.data.backend }
  }
  return { status: 'unverified' }
}
