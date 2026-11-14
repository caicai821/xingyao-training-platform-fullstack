import type { AnalyzerProviderConfig, AppConfig } from '../config/env.js'
import { FUSION_DIMENSION_LABELS } from '../config/fusionConfig.js'
import { analyzerResultSchema } from '../schemas/index.js'
import { fnv1a } from '../services/fusion.js'
import {
  AppError,
  providerError,
  providerInvalidResponse,
  providerNotConfigured,
  providerTimeout,
} from '../utils/errors.js'
import { ANALYZER_DIMENSIONS } from './analyzerDimensions.js'
import { LlmAnalyzer } from './llmAnalyzers.js'
import { createMediaTools } from './mediaTools.js'
import type {
  AnalyzedDimension,
  AnalyzerKind,
  AnalyzerProvider,
  AnalyzerRequest,
  AnalyzerResultPayload,
  Analyzers,
} from './types.js'

function seedOf(req: AnalyzerRequest): number {
  // 纯内存、确定性：同一 (jobId, sampleId, kind) 永远得到同一结果，零出网
  return parseInt(fnv1a(`${req.jobId}|${req.sampleId}|${req.kind}`), 16)
}

function hashOf(seed: number, key: string): number {
  return parseInt(fnv1a(`${seed}|${key}`), 16)
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

class MockAnalyzer implements AnalyzerProvider {
  readonly mode = 'mock' as const

  constructor(private readonly kind: AnalyzerKind) {}

  async analyze(req: AnalyzerRequest): Promise<AnalyzerResultPayload> {
    const seed = seedOf(req)
    const dimensions: AnalyzedDimension[] = ANALYZER_DIMENSIONS[this.kind].map(
      (key, index) => {
        const hash = hashOf(seed, key)
        const score = round1(1 + (hash % 41) / 10) // 1.0 ~ 5.0
        const confidence = round2(0.4 + (hash % 50) / 100) // 0.40 ~ 0.89
        const indicators: Record<string, number | boolean | string> = {
          quality: round2(0.5 + (hash % 50) / 100),
          samples: 8 + (hash % 60),
          stable: hash % 5 !== 0,
          channel: this.kind,
          order: index,
        }
        return {
          key,
          score,
          confidence,
          indicators,
          evidenceText: `${this.kind} 分析：${FUSION_DIMENSION_LABELS[key]}观察得分 ${score}。`,
        }
      },
    )

    return {
      jobId: req.jobId,
      analyzerId: `mock-${this.kind}-v1`,
      analyzerVersion: 'v1',
      status: 'succeeded',
      dimensions,
      warnings: [],
      isDemo: true,
      mode: 'mock',
    }
  }
}

async function callAnalyzer(
  config: AnalyzerProviderConfig,
  kind: AnalyzerKind,
  req: AnalyzerRequest,
) {
  if (config.mode !== 'http' || !config.url || !config.token) {
    throw providerNotConfigured(`${kind} 分析服务`)
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  const base = config.url.replace(/\/$/, '')
  const service = `${kind} 分析服务`
  try {
    const response = await fetch(`${base}/v1/${kind}/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`,
        'Idempotency-Key': req.jobId,
      },
      body: JSON.stringify(req),
      signal: controller.signal,
    })
    if (!response.ok) {
      let detail = `服务返回 HTTP ${response.status}`
      try {
        const body = (await response.json()) as {
          error?: { message?: string }
          message?: string
        }
        const message = body?.error?.message ?? body?.message
        if (message) detail = `${detail}：${message}`
      } catch {
        // 服务未返回 JSON 时仅保留状态码
      }
      throw providerError(service, detail)
    }
    const raw = (await response.json()) as unknown
    const parsed = analyzerResultSchema.safeParse(raw)
    if (!parsed.success) throw providerInvalidResponse(service)
    return parsed.data
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw providerTimeout(service)
    }
    throw providerError(service, error instanceof Error ? error.message : '网络请求失败')
  } finally {
    clearTimeout(timer)
  }
}

class RealAnalyzer implements AnalyzerProvider {
  readonly mode = 'http' as const

  constructor(
    private readonly kind: AnalyzerKind,
    private readonly config: AnalyzerProviderConfig,
  ) {}

  async analyze(req: AnalyzerRequest): Promise<AnalyzerResultPayload> {
    const parsed = await callAnalyzer(this.config, this.kind, req)
    return {
      jobId: parsed.jobId,
      analyzerId: parsed.analyzerId,
      analyzerVersion: parsed.analyzerVersion,
      status: parsed.status,
      dimensions: parsed.dimensions as AnalyzedDimension[],
      warnings: parsed.warnings,
      error: parsed.error,
      isDemo: false,
      mode: 'http',
    }
  }
}

export function createAnalyzers(config: AppConfig): Analyzers {
  const media = createMediaTools(config.ffmpegPath)
  const build = (kind: AnalyzerKind, provider: AnalyzerProviderConfig): AnalyzerProvider => {
    if (provider.mode === 'llm') {
      return new LlmAnalyzer(kind, provider, config.speechAsr, media)
    }
    if (provider.mode === 'http') {
      return new RealAnalyzer(kind, provider)
    }
    return new MockAnalyzer(kind)
  }

  return {
    handwriting: build('handwriting', config.handwritingProvider),
    speech: build('speech', config.speechProvider),
    motion: build('motion', config.motionProvider),
    interaction: build('interaction', config.interactionProvider),
  }
}
