import type { PsychTestMode, PsychTestResult } from '@/lib/psychTest'

/**
 * 问卷结果默认保存在本机，便于答题后立即回看；
 * 答题提交时会同步为「测试题参考」问卷证据，自动参与十二维画像融合；
 * 需要进入学员正式参考记录时，再由结果页显式保存到 assessments。
 */
const STORAGE_KEY = 'xingyao.psych-tests.v1'
const MAX_RESULTS = 40

/**
 * 共用设备隐私：问卷结果按登录账号隔离存储。
 * 演示模式（未登录）使用 local 命名空间；旧版裸键数据无法归属到具体账号，
 * 不做迁移、不再读取（非破坏性，仍留在磁盘上）。
 */
let accountScope = 'local'

export function setPsychTestAccount(accountId: string | null): void {
  accountScope = accountId ?? 'local'
}

function storageKey(): string {
  return `${STORAGE_KEY}:${accountScope}`
}

function readAll(): PsychTestResult[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(storageKey())
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is PsychTestResult => {
      if (!item || typeof item !== 'object') return false
      const candidate = item as PsychTestResult
      return (
        typeof candidate.id === 'string' &&
        typeof candidate.learnerId === 'string' &&
        (candidate.mode === 'quick' || candidate.mode === 'full') &&
        typeof candidate.totalPercent === 'number' &&
        Array.isArray(candidate.answers) &&
        Array.isArray(candidate.domains) &&
        Boolean(candidate.summary) &&
        typeof candidate.summary === 'object'
      )
    })
  } catch {
    return []
  }
}

function writeAll(results: PsychTestResult[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey(), JSON.stringify(results.slice(0, MAX_RESULTS)))
  } catch {
    // 存储空间不足或被禁用时，答题结果仍保留在当前页面内。
  }
}

export function savePsychTestResult(result: PsychTestResult): void {
  const rest = readAll().filter((item) => item.id !== result.id)
  writeAll([result, ...rest])
}

export function listPsychTestResults(learnerId?: string): PsychTestResult[] {
  const all = readAll()
  return (learnerId ? all.filter((item) => item.learnerId === learnerId) : all).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )
}

export function latestPsychTestResult(
  learnerId?: string,
  mode?: PsychTestMode,
): PsychTestResult | undefined {
  return listPsychTestResults(learnerId).find((item) => (mode ? item.mode === mode : true))
}

export function psychTestResultById(id: string): PsychTestResult | undefined {
  return readAll().find((item) => item.id === id)
}
