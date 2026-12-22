import { describe, expect, it } from 'vitest'
import type { AnalyzerMode } from '../src/config/env.js'
import {
  mergeMultimodalDimensions,
  MultimodalAnalyzer,
} from '../src/providers/multimodal.js'
import type {
  AnalyzedDimension,
  AnalyzerProvider,
  AnalyzerRequest,
  AnalyzerResultPayload,
} from '../src/providers/types.js'

function dimension(
  key: AnalyzedDimension['key'],
  score: number,
  confidence: number,
): AnalyzedDimension {
  return {
    key,
    score,
    confidence,
    indicators: { seed: score },
    evidenceText: `${key} ${score}`,
  }
}

const handwriting = [
  dimension('motorCoordination', 4, 0.8),
  dimension('cognition', 3, 0.6),
  dimension('attention', 3.5, 0.7),
]
const speech = [
  dimension('communication', 4, 0.75),
  dimension('social', 3, 0.6),
  dimension('cognition', 3.4, 0.65),
]
const motion = [
  dimension('motorCoordination', 3, 0.7),
  dimension('sensoryPerception', 3.2, 0.6),
  dimension('attention', 4, 0.7),
]

function okPayload(
  kind: string,
  dimensions: AnalyzedDimension[],
  mode: AnalyzerMode = 'mock',
): AnalyzerResultPayload {
  return {
    jobId: `job:${kind}`,
    analyzerId: `mock-${kind}`,
    analyzerVersion: 'v1',
    status: 'succeeded',
    dimensions,
    warnings: [],
    isDemo: mode === 'mock',
    mode,
  }
}

function failedPayload(kind: string): AnalyzerResultPayload {
  return {
    jobId: `job:${kind}`,
    analyzerId: `mock-${kind}`,
    analyzerVersion: 'v1',
    status: 'failed',
    dimensions: [],
    warnings: [],
    error: { code: 'PROVIDER_ERROR', message: '模拟失败' },
    isDemo: true,
    mode: 'mock',
  }
}

function provider(
  kind: string,
  output: AnalyzerResultPayload,
): AnalyzerProvider {
  return {
    mode: 'mock',
    analyze: async () => output,
  }
}

const request: AnalyzerRequest = {
  jobId: 'analysis:s1:multimodal',
  kind: 'multimodal',
  sampleId: 's1',
  learnerId: 'l1',
  assets: [
    { kind: 'handwriting_image', mimeType: 'image/jpeg' },
    { kind: 'speech_audio', mimeType: 'audio/wav' },
    { kind: 'motion_video', mimeType: 'video/mp4' },
  ],
}

describe('跨模态联合分析', () => {
  it('同一输入合并结果确定、维度顺序稳定', () => {
    const input = [
      { source: 'handwriting' as const, label: '手写', dimensions: handwriting },
      { source: 'speech' as const, label: '语音', dimensions: speech },
      { source: 'motion' as const, label: '动作', dimensions: motion },
    ]
    const first = mergeMultimodalDimensions(input, 3)
    const second = mergeMultimodalDimensions(input, 3)
    expect(second).toEqual(first)
    expect(first.map((item) => item.key)).toEqual([
      'communication',
      'cognition',
      'social',
      'attention',
      'motorCoordination',
      'sensoryPerception',
    ])
    const motor = first.find((item) => item.key === 'motorCoordination')!
    expect(motor.indicators.modalityCount).toBe(1)
    expect(motor.indicators.agreement).toBeUndefined()
    expect(motor.score).toBe(3)
  })

  it('只有一个模态支撑的维度不计算一致度', () => {
    const merged = mergeMultimodalDimensions(
      [{ source: 'speech', label: '语音', dimensions: speech }],
      2,
    )
    const communication = merged.find((item) => item.key === 'communication')!
    expect(communication.indicators.modalityCount).toBe(1)
    expect(communication.indicators.agreement).toBeUndefined()
    expect(communication.confidence).toBeLessThanOrEqual(0.8)
    expect(communication.indicators.coverage).toBe(0.5)
  })

  it('联合描述引用各模态的观察文本与一致度', () => {
    const merged = mergeMultimodalDimensions(
      [
        { source: 'handwriting', label: '手写', dimensions: handwriting },
        { source: 'speech', label: '语音', dimensions: speech },
        { source: 'motion', label: '动作', dimensions: motion },
      ],
      3,
    )
    const cognition = merged.find((item) => item.key === 'cognition')!
    expect(cognition.evidenceText).toContain('评分理由｜手写 3/5')
    expect(cognition.evidenceText).toContain('语音 3.4/5')
    expect(cognition.evidenceText).toContain('cognition 3')
    expect(cognition.evidenceText).toContain('cognition 3.4')
    expect(cognition.indicators.agreement).toBe(0.9)

    const motor = merged.find((item) => item.key === 'motorCoordination')!
    expect(motor.evidenceText).toContain('样本描述｜动作：')
    expect(motor.evidenceText).not.toContain('motorCoordination 4')
    expect(motor.evidenceText).toContain('motorCoordination 3')

    const communication = merged.find((item) => item.key === 'communication')!
    expect(communication.evidenceText).toContain('样本描述｜语音：')
    expect(communication.evidenceText).toContain('communication 4')
  })
})

describe('MultimodalAnalyzer 组合分析器', () => {
  it('部分模态失败时仍产出联合结果并写入告警', async () => {
    const analyzer = new MultimodalAnalyzer({
      handwriting: provider('handwriting', failedPayload('handwriting')),
      speech: provider('speech', okPayload('speech', speech)),
      motion: provider('motion', okPayload('motion', motion)),
    })
    const result = await analyzer.analyze(request)
    expect(result.status).toBe('succeeded')
    expect(result.dimensions.length).toBeGreaterThan(0)
    expect(result.dimensions.every((item) => item.key !== 'cognition' || item.score > 0)).toBe(true)
    expect(result.warnings.some((item) => item.includes('手写'))).toBe(true)
    expect(result.mode).toBe('mock')
    const analyses = result.meta?.analyses as Array<{ kind: string; status: string }>
    expect(analyses).toHaveLength(3)
    expect(analyses.find((item) => item.kind === 'handwriting')?.status).toBe('failed')
  })

  it('全部模态失败时返回失败结果', async () => {
    const analyzer = new MultimodalAnalyzer({
      handwriting: provider('handwriting', failedPayload('handwriting')),
      speech: provider('speech', failedPayload('speech')),
      motion: provider('motion', failedPayload('motion')),
    })
    const result = await analyzer.analyze(request)
    expect(result.status).toBe('failed')
    expect(result.error?.code).toBe('MULTIMODAL_ANALYZERS_FAILED')
    expect(result.dimensions).toHaveLength(0)
  })

  it('把子分析的模型名带到联合证据，供来源标签展示', async () => {
    const withModel = (kind: string, dimensions: AnalyzedDimension[]) => ({
      ...okPayload(kind, dimensions),
      meta: { model: 'deepseek-flash' },
    })
    const analyzer = new MultimodalAnalyzer({
      handwriting: provider('handwriting', withModel('handwriting', handwriting)),
      speech: provider('speech', withModel('speech', speech)),
      motion: provider('motion', withModel('motion', motion)),
    })
    const result = await analyzer.analyze(request)
    expect(result.status).toBe('succeeded')
    expect(result.dimensions.length).toBeGreaterThan(0)
    expect(
      result.dimensions.every((item) => item.indicators.model === 'deepseek-flash'),
    ).toBe(true)
  })
})
