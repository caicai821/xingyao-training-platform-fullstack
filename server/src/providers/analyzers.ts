import type { AnalyzerProviderConfig, AppConfig } from '../config/env.js'
import { PROFILE_BASIS_VERSION, SAMPLE_SCORING_VERSION } from '../config/profileBasis.js'
import { analyzerResultSchema } from '../schemas/index.js'
import {
  AppError,
  providerError,
  providerInvalidResponse,
  providerNotConfigured,
  providerTimeout,
} from '../utils/errors.js'
import { dimensionLines, normalizeSampleDimension, SAMPLE_DESCRIPTION_INSTRUCTIONS, sampleScoringInstructions, SOURCE_OBSERVATION_LIMITS } from './analyzerPrompts.js'
import { LlmAnalyzer } from './llmAnalyzers.js'
import { createMediaTools } from './mediaTools.js'
import { MultimodalAnalyzer } from './multimodal.js'
import type {
  AnalyzedDimension,
  AnalyzerKind,
  AnalyzerProvider,
  AnalyzerRequest,
  AnalyzerResultPayload,
  Analyzers,
} from './types.js'

class MockAnalyzer implements AnalyzerProvider {
  readonly mode = 'mock' as const

  constructor(private readonly kind: AnalyzerKind) {}

  async analyze(req: AnalyzerRequest): Promise<AnalyzerResultPayload> {
    return {
      jobId: req.jobId,
      analyzerId: `mock-${this.kind}`,
      analyzerVersion: SAMPLE_SCORING_VERSION,
      status: 'failed',
      dimensions: [],
      error: { code: 'PROVIDER_NOT_CONFIGURED', message: '请先配置分析模型（自部署 Qwen 或外接 API）后重新分析样本。' },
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
      body: JSON.stringify({
        ...req,
        researchBasis: {
          version: PROFILE_BASIS_VERSION,
          dimensions: dimensionLines(kind),
          sourceLimits: SOURCE_OBSERVATION_LIMITS[kind],
          scoring: sampleScoringInstructions(kind),
          output: `indicators.observationCode 必须使用对应代码。每个评分包含 ratingBasis，其中包含 method、task 和 rationale。无法评分时提供 unableToScore。${SAMPLE_DESCRIPTION_INSTRUCTIONS}`,
        },
      }),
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
    const base = {
      jobId: req.jobId,
      analyzerId: `http-${this.kind}`,
      analyzerVersion: SAMPLE_SCORING_VERSION,
      isDemo: false,
      mode: this.mode,
    }
    try {
      const parsed = await callAnalyzer(this.config, this.kind, req)
      const dimensions: AnalyzedDimension[] = []
      if (parsed.status === 'succeeded') {
        for (const item of parsed.dimensions) {
          dimensions.push(normalizeSampleDimension(this.kind, dimensions, {
            ...item, observationCode: String(item.indicators.observationCode ?? ''),
          }, req.handwritingContext))
        }
      }
      const error = parsed.status === 'failed' || !dimensions.length
        ? parsed.error ?? {
            code: parsed.unableToScore ? 'SAMPLE_UNSCORABLE' : 'PROVIDER_INVALID_RESPONSE',
            message: parsed.unableToScore ?? '外接分析服务未返回有依据的样本评分。',
          }
        : undefined
      return {
        ...base,
        analyzerId: parsed.analyzerId,
        status: error ? 'failed' : 'succeeded',
        dimensions,
        warnings: parsed.warnings,
        error,
        ...(parsed.sampleObservation ? { meta: { sampleObservation: parsed.sampleObservation } } : {}),
      }
    } catch (error) {
      return {
        ...base,
        status: 'failed',
        dimensions: [],
        warnings: [],
        error: {
          code: error instanceof AppError ? error.code : 'PROVIDER_INVALID_RESPONSE',
          message: error instanceof Error ? error.message : '外接分析服务响应不符合评分要求',
        },
      }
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

  const subs = {
    handwriting: build('handwriting', config.handwritingProvider),
    speech: build('speech', config.speechProvider),
    motion: build('motion', config.motionProvider),
    interaction: build('interaction', config.interactionProvider),
  }

  return {
    ...subs,
    multimodal: new MultimodalAnalyzer(subs),
  }
}
