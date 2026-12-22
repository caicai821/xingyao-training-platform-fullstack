import type { MockDatabase } from '@/types'
import { FUSION_ALGORITHM_VERSION } from '@/lib/constants'
import { seedDatabase, seededAssessmentIds, seededProfileIds } from './seed'

const DB_KEY = 'qicheng_demo_db_v1'

let memoryDb: MockDatabase | null = null

/**
 * 旧版本浏览器里的演示库可能缺少新增的「证据 / 融合 / 反馈」集合。
 * 读取时统一补齐为空数组，保证后续读写不会因为缺字段而崩溃，也让旧数据可直接渲染。
 */
function normalizeDb(raw: unknown): MockDatabase {
  const source: Partial<MockDatabase> =
    raw && typeof raw === 'object' ? (raw as Partial<MockDatabase>) : {}
  return {
    learners: source.learners ?? [],
    assessments: (source.assessments ?? []).map((item) => seededAssessmentIds.has(item.id)
      ? { ...item, isDemo: true }
      : item),
    profiles: (source.profiles ?? []).map((item) =>
      seededProfileIds.has(item.id) && item.isDemo && item.fusionSnapshot?.algorithmVersion !== FUSION_ALGORITHM_VERSION ? {
        ...item,
        summary: '',
        dimensionInsights: {},
        strengths: [],
        developmentAreas: [],
        recommendations: [],
        observationSnapshot: '',
      } : item,
    ),
    goals: source.goals ?? [],
    scripts: source.scripts ?? [],
    tasks: source.tasks ?? [],
    assets: source.assets ?? [],
    activities: source.activities ?? [],
    observationSamples: source.observationSamples ?? [],
    abilityEvidences: source.abilityEvidences ?? [],
    interactionEvidences: source.interactionEvidences ?? [],
    fusions: source.fusions ?? [],
    fusionOverrides: source.fusionOverrides ?? [],
    profileFeedbacks: source.profileFeedbacks ?? [],
    profileRevisions: source.profileRevisions ?? [],
  }
}

export function loadDb(): MockDatabase {
  if (memoryDb) return memoryDb
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) {
      memoryDb = normalizeDb(JSON.parse(raw))
      return memoryDb
    }
  } catch {
    // Fall back to seeded demo data when local storage is unavailable or invalid.
  }
  memoryDb = normalizeDb(seedDatabase())
  persistDb()
  return memoryDb
}

export function persistDb() {
  if (!memoryDb) return
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(memoryDb))
  } catch {
    // Large image previews can exceed quota; the in-memory store still works for this session.
  }
}

export function writeDb(db: MockDatabase) {
  memoryDb = db
  persistDb()
}

export function resetDb(): MockDatabase {
  memoryDb = normalizeDb(seedDatabase())
  persistDb()
  return memoryDb
}

export function clearDbCache() {
  memoryDb = null
  try {
    localStorage.removeItem(DB_KEY)
  } catch {
    // Ignore storage failures in demo mode.
  }
}
