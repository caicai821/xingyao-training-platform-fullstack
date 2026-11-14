import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  fuseScores,
  fusionConfigHash,
  round1,
  type FusionInputRow,
  type FuseOptions,
} from '../src/services/fusion.js'
import {
  FUSION_ALGORITHM_VERSION,
  FUSION_DIMENSION_KEYS,
  LEGACY_DIMENSION_KEYS,
  SCENE_ELEMENT_VOCAB,
  type FusionDimensionKey,
} from '../src/config/fusionConfig.js'

/**
 * 融合层纯函数 golden fixture。
 * 固定 now / tauDays / 证据行，验证 fuseScores 的确定性、缺证据、冲突收缩、
 * override 与旧 8 维口径；不依赖数据库或后端路由，可在集成环境未就绪时独立运行。
 */
const now = new Date('2026-06-01T00:00:00.000Z')
const options: FuseOptions = { now, tauDays: 90 }

const manual: Partial<Record<FusionDimensionKey, number>> = {
  communication: 3,
  social: 4,
  attention: 2,
  emotion: 3,
  adaptation: 4,
  dailyLiving: 2,
  cognition: 3,
  learning: 4,
}

const rows: FusionInputRow[] = [
  {
    source: 'handwriting',
    dimensionKey: 'communication',
    score: 4,
    confidence: 0.8,
    evidenceId: 'ev-hw-1',
    createdAt: '2026-05-30T00:00:00.000Z',
  },
  {
    source: 'speech',
    dimensionKey: 'communication',
    score: 2,
    confidence: 0.7,
    evidenceId: 'ev-sp-1',
    createdAt: '2026-05-29T00:00:00.000Z',
  },
  {
    source: 'motion',
    dimensionKey: 'motorCoordination',
    score: 3,
    confidence: 0.6,
    evidenceId: 'ev-mo-1',
  },
  {
    source: 'interaction',
    dimensionKey: 'peerPlay',
    score: 5,
    confidence: 0.9,
    evidenceId: 'ev-in-1',
  },
  {
    source: 'speech',
    dimensionKey: 'social',
    score: 4,
    confidence: 0.75,
    evidenceId: 'ev-sp-2',
  },
]

function dimension(result: ReturnType<typeof fuseScores>, key: FusionDimensionKey) {
  const found = result.dimensions.find((item) => item.key === key)
  if (!found) throw new Error(`missing dimension: ${key}`)
  return found
}

describe('fuseScores（确定性融合评分）', () => {
  it('同一固定输入多次运行得到完全一致的结果', () => {
    const first = fuseScores(manual, rows, options)
    const second = fuseScores(manual, rows, options)
    const third = fuseScores(manual, rows, options)

    expect(second).toEqual(first)
    expect(third).toEqual(first)
    expect(first.dimensions).toHaveLength(FUSION_DIMENSION_KEYS.length)
    expect(FUSION_DIMENSION_KEYS).toHaveLength(12)
    expect(first.algorithmVersion).toBe(FUSION_ALGORITHM_VERSION)
    expect(first.configHash).toBe(fusionConfigHash(90))
    // 配置指纹只由算法版本与 tauDays 决定，与证据内容无关
    expect(fuseScores({}, [], options).configHash).toBe(first.configHash)
    expect(fuseScores(manual, rows, { now, tauDays: 30 }).configHash).not.toBe(first.configHash)
  })

  it('完全缺证据的维度 insufficient=true、confidence=0 且退回中性分', () => {
    const result = fuseScores({}, [], { now })

    expect(result.evidenceCount).toBe(0)
    expect(result.insufficientCount).toBe(FUSION_DIMENSION_KEYS.length)
    expect(result.conflictCount).toBe(0)
    for (const item of result.dimensions) {
      expect(item.insufficient).toBe(true)
      expect(item.confidence).toBe(0)
      expect(item.coverage).toBe(0)
      expect(item.evidenceRefs).toEqual([])
    }
    expect(result.dimensions.every((item) => item.score === 3)).toBe(true)
    expect(result.overallScore).toBe(3)
  })

  it('多源高置信度冲突时标记 conflict，并向人工分收缩', () => {
    const conflictRows: FusionInputRow[] = [
      {
        source: 'speech',
        dimensionKey: 'communication',
        score: 1,
        confidence: 0.9,
        evidenceId: 'low',
      },
      {
        source: 'interaction',
        dimensionKey: 'communication',
        score: 5,
        confidence: 0.9,
        evidenceId: 'high',
      },
    ]
    const withoutManual = fuseScores({}, conflictRows, { now })
    const withManual = fuseScores({ communication: 3 }, conflictRows, { now })
    const raw = dimension(withoutManual, 'communication')
    const shrunk = dimension(withManual, 'communication')

    expect(shrunk.conflict).toBe(true)
    expect(shrunk.insufficient).toBe(false)
    // 人工分存在时：score = 0.6 * 证据加权分 + 0.4 * 人工分
    expect(Math.abs(shrunk.score - 3)).toBeLessThan(Math.abs(raw.score - 3))
    expect(shrunk.score).toBe(shrunk.baseScore)
    expect(raw.score).not.toBe(3)
  })

  it('override 生效：只改最终 score，保留 baseScore 与其它维度', () => {
    const base = fuseScores(manual, rows, options)
    const overridden = fuseScores(manual, rows, {
      ...options,
      overrides: { communication: 4.6 },
    })
    const before = dimension(base, 'communication')
    const after = dimension(overridden, 'communication')

    expect(after.score).toBe(round1(4.6))
    expect(after.override).toBe(4.6)
    expect(after.baseScore).toBe(before.score)
    expect(before.override).toBeUndefined()

    for (const key of FUSION_DIMENSION_KEYS.filter((item) => item !== 'communication')) {
      expect(dimension(overridden, key).score).toBe(dimension(base, key).score)
    }
    expect(overridden.overallScore).toBe(
      round1(
        overridden.dimensions.reduce((sum, item) => sum + item.score, 0) /
          overridden.dimensions.length,
      ),
    )
  })

  it('legacyOverallScore 与旧 8 维均值口径一致，overallScore 为 12 维均值', () => {
    const legacyManual: Partial<Record<FusionDimensionKey, number>> = {
      communication: 1,
      social: 2,
      attention: 3,
      emotion: 4,
      adaptation: 5,
      dailyLiving: 3,
      cognition: 2,
      learning: 4,
    }
    const result = fuseScores(legacyManual, [], { now })
    const legacyScores = result.dimensions
      .filter((item) => LEGACY_DIMENSION_KEYS.includes(item.key))
      .map((item) => item.score)

    expect(LEGACY_DIMENSION_KEYS).toHaveLength(8)
    expect(legacyScores).toHaveLength(8)
    expect(legacyScores).toEqual([
      legacyManual.communication,
      legacyManual.social,
      legacyManual.attention,
      legacyManual.emotion,
      legacyManual.adaptation,
      legacyManual.dailyLiving,
      legacyManual.cognition,
      legacyManual.learning,
    ])
    expect(result.legacyOverallScore).toBe(
      round1(legacyScores.reduce((sum, value) => sum + value, 0) / legacyScores.length),
    )
    expect(result.overallScore).toBe(
      round1(result.dimensions.reduce((sum, item) => sum + item.score, 0) / 12),
    )
    // 新增 4 维缺证据时标记 insufficient，但不进入旧 8 维口径
    const extra = result.dimensions.filter((item) => !LEGACY_DIMENSION_KEYS.includes(item.key))
    expect(extra).toHaveLength(4)
    expect(extra.every((item) => item.insufficient)).toBe(true)
  })
})

/**
 * 3D 场景注入词守护：backends.py 的 _zh_terms_to_en 会静默丢弃未登记中文，
 * 一旦 SCENE_ELEMENT_VOCAB 混入词表外的词，前端看似注入、实际不进提示词且无报错。
 */
describe('3D 场景注入词与 HunyuanWorld 适配器词表对齐', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const adapter = readFileSync(
    path.join(root, 'integrations/hunyuanworld-adapter/backends.py'),
    'utf8',
  )
  const frontConstants = readFileSync(path.join(root, 'src/lib/constants.ts'), 'utf8')

  function pythonKeys(dictName: string): Set<string> {
    const match = adapter.match(new RegExp(`${dictName} = \\{([\\s\\S]*?)\\n\\}`))
    if (!match) throw new Error(`未在 backends.py 找到 ${dictName}`)
    return new Set([...match[1].matchAll(/'([^']+)'\s*:/g)].map((item) => item[1]))
  }

  const dicts = {
    keyElements: pythonKeys('_TERM_EN'),
    visualStyle: pythonKeys('_STYLE_EN'),
    sensoryPrefs: pythonKeys('_SENSORY_EN'),
    avoidElements: pythonKeys('_AVOID_EN'),
  }

  it('后端词表的每个词都已登记在 backends.py', () => {
    for (const [kind, words] of Object.entries(SCENE_ELEMENT_VOCAB)) {
      const allowed = dicts[kind as keyof typeof dicts]
      for (const word of words) {
        if (!allowed.has(word)) {
          throw new Error(`${kind} 中的「${word}」未被 backends.py 登记，会被静默丢弃`)
        }
      }
      expect(words.length).toBeGreaterThan(0)
    }
  })

  it('前端 constants.ts 与后端 fusionConfig.ts 词表一致', () => {
    for (const [kind, words] of Object.entries(SCENE_ELEMENT_VOCAB)) {
      const match = frontConstants.match(
        new RegExp(`${kind}: \\[([^\\]]*)\\]`),
      )
      expect(match, `前端缺少 ${kind} 词表`).toBeTruthy()
      const front = [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].map((item) => item[1])
      expect(front).toEqual([...words])
    }
  })
})
