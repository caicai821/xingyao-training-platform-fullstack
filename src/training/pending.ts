import { useAuth } from '@/context/AuthContext'
import { useAppData } from '@/context/AppDataContext'
import type { EvidenceService, InteractionInput } from '@/services/contracts'
import type { InteractionEvidence } from '@/types'

export const TRAINING_SYNC = 'xingyao:training-sync'
const inFlight = new Map<string, Promise<InteractionEvidence>>()

export function useTrainingScope() {
  const { user } = useAuth()
  const { settings } = useAppData()
  return settings.apiMode === 'live' && user
    ? 'xingyao.pending-training.v1:' + encodeURIComponent(settings.apiBaseUrl) + ':' + encodeURIComponent(user.id) + ':'
    : ''
}

// 每场独立保存，避免不同窗口覆盖整个队列。成功入档后不在设备上保留副本。
export function pendingSessions(scope: string): InteractionInput[] {
  if (!scope) return []
  const rows: InteractionInput[] = []
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(scope)) continue
      try {
        const input = JSON.parse(localStorage.getItem(key) ?? 'null')
        if (input?.metrics?.steps?.length && key === scope + input.idempotencyKey) rows.push(input)
      } catch { /* 一条损坏不影响其余会话 */ }
    }
  } catch { /* 浏览器禁用了本地存储 */ }
  return rows
}

export function queueSession(scope: string, input: InteractionInput) {
  if (!scope) return false
  try {
    localStorage.setItem(scope + input.idempotencyKey, JSON.stringify(input))
    return true
  } catch {
    return false
  }
}

export function sendSession(scope: string, service: EvidenceService, input: InteractionInput) {
  const key = scope + input.idempotencyKey
  const existing = inFlight.get(key)
  if (existing) return existing
  const request = service.submitInteraction(input).then(evidence => {
    if (scope) {
      try { localStorage.removeItem(key) } catch { /* 补传仍用同一会话编号 */ }
      window.dispatchEvent(new CustomEvent(TRAINING_SYNC, { detail: { key, evidence } }))
    }
    return evidence
  }).finally(() => inFlight.delete(key))
  inFlight.set(key, request)
  return request
}
