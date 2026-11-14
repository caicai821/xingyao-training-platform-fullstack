import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig, isAnalyzerConfigured } from '../src/config/env.js'
import { ANALYZER_DIMENSIONS } from '../src/providers/analyzerDimensions.js'
import { LlmAnalyzer } from '../src/providers/llmAnalyzers.js'
import type { MediaTools } from '../src/providers/mediaTools.js'
import type { AnalyzerKind } from '../src/providers/types.js'

const imageBuffer = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00])

function fakeMedia(kind: AnalyzerKind): MediaTools {
  return {
    prepareImage: async () => ({
      buffer: imageBuffer,
      mimeType: 'image/jpeg',
      bytes: imageBuffer.byteLength,
      downscaled: true,
    }),
    prepareAudio: async () => ({
      buffer: Buffer.from('RIFF'),
      durationMs: 12_000,
      trimmed: false,
    }),
    extractVideoFrames: async () => ({
      frames: [
        { buffer: imageBuffer, mimeType: 'image/jpeg' },
        { buffer: imageBuffer, mimeType: 'image/jpeg' },
      ],
      durationMs: 20_000,
      frameCount: 2,
    }),
  }
}

function dimensionPayload(kind: AnalyzerKind, overrides: Record<string, unknown> = {}) {
  return {
    dimensions: ANALYZER_DIMENSIONS[kind].map((key) => ({
      key,
      score: 3.4,
      confidence: 0.9,
      indicators: { observable: 0.7 },
      evidenceText: `${key} 的可观察表现`,
      ...overrides,
    })),
    warnings: ['样本较清晰'],
  }
}

function chatResponse(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )
}

const analyzerConfig = {
  mode: 'llm' as const,
  url: 'https://api.deepseek.com',
  token: 'test-key',
  model: 'deepseek-flash',
  thinking: 'disabled' as const,
  timeoutMs: 5_000,
}

const asrConfig = {
  url: 'https://api.deepseek.com',
  token: 'test-key',
  path: '/v1/tools/asr',
  timeoutMs: 5_000,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('LlmAnalyzer', () => {
  it('手写图片走视觉输入并输出保守置信度的维度', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        model: string
        thinking: { type: string }
        messages: Array<{ role: string; content: unknown }>
      }
      expect(body.model).toBe('deepseek-flash')
      expect(body.thinking).toEqual({ type: 'disabled' })
      const user = body.messages.find((message) => message.role === 'user')
      expect(JSON.stringify(user?.content)).toContain('data:image/jpeg;base64,')
      return chatResponse(JSON.stringify(dimensionPayload('handwriting')))
    })
    vi.stubGlobal('fetch', fetchMock)

    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-h1',
      kind: 'handwriting',
      sampleId: 'sample-1',
      learnerId: 'learner-1',
      ageGroup: '6-8 岁',
      mimeType: 'image/jpeg',
      filePath: 'C:/tmp/handwriting.jpg',
    })

    expect(result.status).toBe('succeeded')
    expect(result.mode).toBe('llm')
    expect(result.isDemo).toBe(false)
    expect(result.dimensions).toHaveLength(5)
    expect(result.dimensions[0]).toMatchObject({
      key: 'motorCoordination',
      score: 3.4,
      confidence: 0.8,
    })
    expect(result.dimensions[0].indicators.channel).toBe('handwriting')
    expect(result.meta).toMatchObject({ model: 'deepseek-flash', imageDownscaled: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('语音先转写再评分，并把转写写入 meta', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).endsWith('/v1/tools/asr')) {
        return new Response(
          JSON.stringify({ request_id: 'r1', text: '我想和小伙伴一起搭积木', duration_ms: 12_500 }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return chatResponse(JSON.stringify(dimensionPayload('speech')))
    })
    vi.stubGlobal('fetch', fetchMock)

    const analyzer = new LlmAnalyzer('speech', analyzerConfig, asrConfig, fakeMedia('speech'))
    const result = await analyzer.analyze({
      jobId: 'job-s1',
      kind: 'speech',
      sampleId: 'sample-2',
      learnerId: 'learner-1',
      filePath: 'C:/tmp/speech.m4a',
    })

    expect(result.status).toBe('succeeded')
    expect(result.dimensions).toHaveLength(6)
    expect(result.meta?.transcript).toBe('我想和小伙伴一起搭积木')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('JSON 不可解析时追加修复提示重试一次', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse('这里不是 JSON'))
      .mockResolvedValueOnce(chatResponse(JSON.stringify(dimensionPayload('handwriting'))))
    vi.stubGlobal('fetch', fetchMock)

    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-h2',
      kind: 'handwriting',
      sampleId: 'sample-3',
      learnerId: 'learner-1',
      filePath: 'C:/tmp/handwriting.jpg',
    })

    expect(result.status).toBe('succeeded')
    expect(result.meta?.attempts).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('缺少维度时重试并在仍缺失时明确失败', async () => {
    const incomplete = dimensionPayload('handwriting')
    incomplete.dimensions = incomplete.dimensions.slice(0, 3)
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse(JSON.stringify(incomplete)))
      .mockResolvedValueOnce(chatResponse(JSON.stringify(incomplete)))
    vi.stubGlobal('fetch', fetchMock)

    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-h3',
      kind: 'handwriting',
      sampleId: 'sample-4',
      learnerId: 'learner-1',
      filePath: 'C:/tmp/handwriting.jpg',
    })

    expect(result.status).toBe('failed')
    expect(result.error?.code).toBe('PROVIDER_INVALID_RESPONSE')
    expect(result.warnings[0]).toContain('仅供教学参考')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('未配置 API Key 时返回失败而不是伪造成功', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const analyzer = new LlmAnalyzer(
      'motion',
      { ...analyzerConfig, token: undefined },
      asrConfig,
      fakeMedia('motion'),
    )
    const result = await analyzer.analyze({
      jobId: 'job-m1',
      kind: 'motion',
      sampleId: 'sample-5',
      learnerId: 'learner-1',
      filePath: 'C:/tmp/motion.mp4',
    })

    expect(result.status).toBe('failed')
    expect(result.error?.code).toBe('PROVIDER_NOT_CONFIGURED')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('Analyzer 配置', () => {
  const base = {
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
    NODE_ENV: 'test',
  }

  it('llm 模式默认回退到 LLM_* 并按 Token 判定已配置', () => {
    const config = loadConfig({
      ...base,
      HANDWRITING_PROVIDER: 'llm',
      SPEECH_PROVIDER: 'llm',
      MOTION_PROVIDER: 'llm',
      LLM_BASE_URL: 'https://api.deepseek.com',
      LLM_API_KEY: 'test-key',
      LLM_MODEL: 'deepseek-flash',
      ASR_API_KEY: '',
    })
    expect(config.handwritingProvider).toMatchObject({
      mode: 'llm',
      url: 'https://api.deepseek.com',
      token: 'test-key',
      model: 'deepseek-flash',
      thinking: 'disabled',
    })
    expect(isAnalyzerConfigured(config.handwritingProvider)).toBe(true)
    expect(isAnalyzerConfigured(config.speechProvider, config.speechAsr)).toBe(true)
  })

  it('旧值 real 归一化为 http，缺少 URL/Token 时判定未配置', () => {
    const config = loadConfig({
      ...base,
      HANDWRITING_PROVIDER: 'real',
      HANDWRITING_PROVIDER_URL: '',
      HANDWRITING_PROVIDER_TOKEN: '',
      LLM_API_KEY: '',
    })
    expect(config.handwritingProvider.mode).toBe('http')
    expect(isAnalyzerConfigured(config.handwritingProvider)).toBe(false)
  })
})
