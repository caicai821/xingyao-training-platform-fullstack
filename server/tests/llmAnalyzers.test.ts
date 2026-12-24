import { PROFILE_BASIS, PROFILE_BASIS_VERSION } from '../src/config/profileBasis.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig, isAnalyzerConfigured } from '../src/config/env.js'
import { ANALYZER_DIMENSIONS } from '../src/providers/analyzerDimensions.js'
import { llmDimensionSchema, normalizeSampleDimension } from '../src/providers/analyzerPrompts.js'
import { createAnalyzers } from '../src/providers/analyzers.js'
import { analyzerScoreSchema } from '../src/schemas/index.js'
import { LlmAnalyzer } from '../src/providers/llmAnalyzers.js'
import { sampleEvidenceSections } from '../src/config/sampleEvidenceText.js'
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
    dimensions: (kind === 'handwriting' ? ['cognition'] as const : ANALYZER_DIMENSIONS[kind].slice(0, 1)).map((key) => ({
      key,
      observationCode: Object.keys(PROFILE_BASIS[key].observations)[0],
      score: 3,
      confidence: 0.9,
      evidenceText: '右侧两行共四处空格，填对了前两处，后两处留空。',
      ratingBasis: {
        method: 'observedOutcome',
        ...(kind === 'handwriting' ? { attainment: 'essentialGap' } : {}),
        task: '按左列范例完成四处图形分类。',
        rationale: '四处只完成两处，剩余两处空白，达到部分要求但有明显遗漏。',
      },
      ...overrides,
    })),
    warnings: [],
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
  it('旧版样本文字保留事实和理由，省略研究出处、评分标准标题与重复分数', () => {
    expect(sampleEvidenceSections([
      '任务与评分标准｜完成四道题。',
      '本次样本证据｜四题中两题已填写。',
      '评分依据｜3/5，达到部分要求，仍有明显遗漏或偏差。只完成一半，另外两题留空。',
      '维度参考｜WHO ICF d137、d175',
    ].join('\n'))).toEqual({
      description: '四题中两题已填写。',
      reason: '只完成一半，另外两题留空。',
    })
  })
  it('手写图片保留模型的可见结果小数分', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as {
        model: string
        thinking: { type: string }
        messages: Array<{ role: string; content: unknown }>
      }
      expect(body.messages[0].content).toContain(PROFILE_BASIS.cognition.reference)
      expect(body.messages[0].content).toContain('表现介于相邻锚点之间')
      expect(body.messages[0].content).toContain('页外内容、未提供的要求和未知的提示情况不计为扣分依据')
      expect(body.model).toBe('deepseek-flash')
      expect(body.thinking).toEqual({ type: 'disabled' })
      const user = body.messages.find((message) => message.role === 'user')
      expect(JSON.stringify(user?.content)).toContain('data:image/jpeg;base64,')
      return chatResponse(JSON.stringify(dimensionPayload('handwriting', {
        score: 3.8,
        evidenceText: '五组图形正确圈选四组，最后一组仅圈出两个正确目标中的一个。',
        ratingBasis: {
          method: 'observedOutcome',
          attainment: 'essentialGap',
          task: '按题面范例完成五组形状分类。',
          rationale: '已达成大部分要求，但最后一组仍缺必要目标，接近第四档。',
        },
      })))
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
      handwritingContext: { task: '按大小分类', support: 'briefPrompt' },
      filePath: 'C:/tmp/handwriting.jpg',
    })

    expect(result.status).toBe('succeeded')
    expect(result.mode).toBe('llm')
    expect(result.isDemo).toBe(false)
    expect(result.dimensions).toHaveLength(1)
    expect(result.dimensions[0]).toMatchObject({
      key: 'cognition',
      score: 3.8,
      confidence: 0.8,
    })
    expect(result.dimensions[0].indicators.channel).toBe('handwriting')
    expect(result.dimensions[0].indicators.profileBasisVersion).toBe(PROFILE_BASIS_VERSION)
    expect(result.dimensions[0].evidenceText).not.toContain(PROFILE_BASIS.cognition.reference)
    expect(result.dimensions[0].evidenceText).toContain('评分理由｜')
    expect(result.dimensions[0].evidenceText).toContain('接近第四档')
    expect(result.warnings).toEqual([])
    expect(result.meta).toMatchObject({ model: 'deepseek-flash', imageDownscaled: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('手写叙事只有轻微衔接问题时，校验会要求模型纠正 4.0 分', async () => {
    const [communication] = dimensionPayload('handwriting', {
      key: 'communication',
      observationCode: 'writtenMessage',
      score: 4,
      evidenceText: '短文写明放学后寻找钥匙的起因，交代了寻找经过及结尾。',
      ratingBasis: {
        method: 'observedOutcome',
        attainment: 'minorDeviation',
        task: '把寻找钥匙的经过写成一段叙述。',
        rationale: '起因、经过和结果齐全，从教室切换到操场时衔接略突兀，读者仍能理解事情经过。',
      },
    }).dimensions
    const [learning] = dimensionPayload('handwriting', {
      key: 'learning',
      observationCode: 'participation',
      score: 5,
      evidenceText: '练习写出了标题和正文，末句交代找到钥匙后的结果。',
      ratingBasis: {
        method: 'observedOutcome',
        attainment: 'complete',
        task: '写完一篇有标题和结尾的短文。',
        rationale: '已写到故事结尾，标题、正文和结局均可在页面中核对。',
      },
    }).dimensions
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(chatResponse(JSON.stringify({
        dimensions: [communication, { ...learning, score: 4 }],
      })))
      .mockResolvedValueOnce(chatResponse(JSON.stringify({
        dimensions: [{ ...communication, score: 4.7 }, learning],
      })))
    vi.stubGlobal('fetch', fetchMock)

    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-calibrate', kind: 'handwriting', sampleId: 's-calibrate',
      learnerId: 'learner-1', filePath: 'C:/tmp/story.jpg',
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const retry = JSON.parse(String(fetchMock.mock.calls[1][1].body))
    expect(retry.messages.at(-1).content).toContain('4.5–4.9 分')
    expect(result).toMatchObject({
      status: 'succeeded',
      warnings: [],
      dimensions: [
        { key: 'communication', score: 4.7, indicators: { ratingAttainment: 'minorDeviation' },
          evidenceText: expect.stringContaining('从教室切换到操场时衔接略突兀') },
        { key: 'learning', score: 5, indicators: { ratingAttainment: 'complete' } },
      ],
    })
  })

  it('逐档校验小数精度，并保留与手写支持记录相符的小数原分', () => {
    for (let tenths = 10; tenths <= 50; tenths++) {
      expect(analyzerScoreSchema.parse(tenths / 10)).toBe(tenths / 10)
    }
    for (const invalid of [0.9, 5.1, 3.85, '3.8', Infinity]) {
      expect(analyzerScoreSchema.safeParse(invalid).success).toBe(false)
    }
    const [dimension] = dimensionPayload('handwriting', {
      score: 3.8,
      evidenceText: '已完成全部圈选，第五组在少量提示后再次核对。',
      ratingBasis: {
        method: 'recordedSupport',
        task: '按范例完成五组图形分类。',
        rationale: '大部分作答只需少量支持，最后一组需再次提醒，因此略低于第四档。',
      },
    }).dimensions
    const item = llmDimensionSchema.parse(dimension)
    const context = { task: '按范例完成五组图形分类', support: 'briefPrompt' } as const
    expect(normalizeSampleDimension('handwriting', [], item, context).score).toBe(3.8)
    expect(() => normalizeSampleDimension('handwriting', [], { ...item, score: 2.9 }, context))
      .toThrow('已记录的支持档位不符')
  })

  it('HTTP 外接模型也原样保留 2.9 分与评分理由', async () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      NODE_ENV: 'test',
      HANDWRITING_PROVIDER: 'http',
      HANDWRITING_PROVIDER_URL: 'https://analyzer.example.test',
      HANDWRITING_PROVIDER_TOKEN: 'test-key',
    })
    const [item] = dimensionPayload('handwriting', {
      score: 2.9,
      evidenceText: '四组中两组分类方向正确，其中一组只圈出部分目标，另外两组未作答。',
      ratingBasis: {
        method: 'observedOutcome',
        task: '按范例完成四处图形分类。',
        rationale: '两处正确接近第三档，其中一处分类标记不完整，略低于该档。',
      },
    }).dimensions
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      jobId: 'job-http',
      analyzerId: 'external-handwriting',
      analyzerVersion: '1',
      status: 'succeeded',
      dimensions: [{ ...item, indicators: { observationCode: item.observationCode } }],
    })))

    const result = await createAnalyzers(config).handwriting.analyze({
      jobId: 'job-http', kind: 'handwriting', sampleId: 'sample-http', learnerId: 'learner-http',
    })
    expect(result).toMatchObject({
      status: 'succeeded',
      dimensions: [{ score: 2.9, evidenceText: expect.stringContaining('略低于该档') }],
    })
  })

  it('语音先转写再评分，并把转写写入 meta', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).endsWith('/v1/tools/asr')) {
        return new Response(
          JSON.stringify({ request_id: 'r1', text: '我想和小伙伴一起搭积木', duration_ms: 12_500 }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return chatResponse(JSON.stringify({ ...dimensionPayload('speech'), dimensions: dimensionPayload('speech').dimensions.slice(0, 1) }))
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
    expect(result.dimensions).toHaveLength(1)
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

  it('手写练习未补录支持也可按可见作答形成评分和依据', async () => {
    const raw = {
      ...dimensionPayload('handwriting', { key: 'learning', observationCode: 'participation' }),
      sampleObservation: '可见两列图形和圈选标记。',
    }
    const fetchMock = vi.fn().mockResolvedValue(chatResponse(JSON.stringify(raw)))
    vi.stubGlobal('fetch', fetchMock)
    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-h3',
      kind: 'handwriting',
      sampleId: 'sample-4',
      learnerId: 'learner-1',
      filePath: 'C:/tmp/handwriting.jpg',
    })
    expect(result.status).toBe('succeeded')
    expect(result.dimensions[0]).toMatchObject({ key: 'learning', score: 3 })
    expect(result.dimensions[0].evidenceText).toContain('样本描述｜')
    expect(result.meta?.sampleObservation).toBe('可见两列图形和圈选标记。')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('只有分数没有依据时要求模型重写，第二次仍缺少依据则失败', async () => {
    const raw = dimensionPayload('handwriting', { ratingBasis: undefined })
    const fetchMock = vi.fn().mockImplementation(async () => chatResponse(JSON.stringify(raw)))
    vi.stubGlobal('fetch', fetchMock)
    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-h5', kind: 'handwriting', sampleId: 's5', learnerId: 'learner-1', filePath: 'C:/tmp/image.jpg',
    })
    expect(result.status).toBe('failed')
    expect(result.error?.code).toBe('PROVIDER_INVALID_RESPONSE')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('部分维度可评分且同时带 unableToScore 时保留评分并把说明并入 warnings', async () => {
    const raw = {
      ...dimensionPayload('handwriting'),
      unableToScore: '转写未标注说话人，人际互动无法核对；没有情绪表达记录。',
    }
    const fetchMock = vi.fn().mockResolvedValue(chatResponse(JSON.stringify(raw)))
    vi.stubGlobal('fetch', fetchMock)
    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-partial', kind: 'handwriting', sampleId: 's7', learnerId: 'learner-1', filePath: 'C:/tmp/page.jpg',
    })
    expect(result.status).toBe('succeeded')
    expect(result.dimensions).toHaveLength(1)
    expect(result.warnings).toEqual(['未评分维度：转写未标注说话人，人际互动无法核对；没有情绪表达记录。'])
  })

  it('非手写维度附带无效 attainment 时忽略该字段而不是判为失败', async () => {
    const raw = dimensionPayload('motion')
    raw.dimensions[0].ratingBasis = {
      ...raw.dimensions[0].ratingBasis,
      attainment: '达到大部分要求',
    } as typeof raw.dimensions[0]['ratingBasis']
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(chatResponse(JSON.stringify(raw))))
    const analyzer = new LlmAnalyzer('motion', analyzerConfig, asrConfig, fakeMedia('motion'))
    const result = await analyzer.analyze({
      jobId: 'job-motion', kind: 'motion', sampleId: 's8', learnerId: 'learner-1', filePath: 'C:/tmp/video.mp4',
    })
    expect(result.status).toBe('succeeded')
    expect(result.dimensions).toHaveLength(1)
  })

  it('无法辨认作答时带回模型给出的具体原因', async () => {
    const reason = '题面被反光遮挡，无法核对作答，请换角度重拍。'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(chatResponse(JSON.stringify({
      dimensions: [], unableToScore: reason,
    }))))
    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-h6', kind: 'handwriting', sampleId: 's6', learnerId: 'learner-1', filePath: 'C:/tmp/image.jpg',
    })
    expect(result).toMatchObject({
      status: 'failed', dimensions: [], error: { code: 'SAMPLE_UNSCORABLE', message: reason },
    })
  })

  it('观察代码与维度不符时重试，仍不符则失败', async () => {
    const invalid = dimensionPayload('handwriting', { observationCode: 'movement' })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(chatResponse(JSON.stringify(invalid)))
      .mockResolvedValueOnce(chatResponse(JSON.stringify(invalid)))
    vi.stubGlobal('fetch', fetchMock)
    const analyzer = new LlmAnalyzer('handwriting', analyzerConfig, asrConfig, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-h4',
      handwritingContext: { task: '按大小分类', support: 'independent' },
      kind: 'handwriting',
      sampleId: 'sample-4',
      learnerId: 'learner-1',
      filePath: 'C:/tmp/handwriting.jpg',
    })
    expect(result.status).toBe('failed')
    expect(result.error?.code).toBe('PROVIDER_INVALID_RESPONSE')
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
      LLM_THINKING: 'disabled',
      LLM_CHAT_TEMPLATE_KWARGS: '',
      ASR_API_KEY: '',
    })
    expect(config.handwritingProvider).toMatchObject({
      mode: 'llm',
      url: 'https://api.deepseek.com',
      token: 'test-key',
      model: 'deepseek-flash',
      thinking: 'disabled',
    })
    expect(config.handwritingProvider.chatTemplateKwargs).toBeUndefined()
    expect(isAnalyzerConfigured(config.handwritingProvider)).toBe(true)
    expect(isAnalyzerConfigured(config.speechProvider, config.speechAsr)).toBe(true)
  })

  it('自部署 Qwen 的 chat_template_kwargs 会透传到分析器和请求体', async () => {
    const config = loadConfig({
      ...base,
      HANDWRITING_PROVIDER: 'llm',
      LLM_BASE_URL: 'http://127.0.0.1:18080/v1',
      LLM_API_KEY: 'test-key',
      LLM_MODEL: 'qwen4-35b-a3b',
      LLM_THINKING: 'auto',
      LLM_CHAT_TEMPLATE_KWARGS: '{"enable_thinking":false,"reasoning_effort":"off"}',
      ASR_API_KEY: '',
    })
    expect(config.handwritingProvider).toMatchObject({
      mode: 'llm',
      url: 'http://127.0.0.1:18080/v1',
      model: 'qwen4-35b-a3b',
      thinking: 'auto',
      chatTemplateKwargs: { enable_thinking: false, reasoning_effort: 'off' },
    })

    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      expect(body.chat_template_kwargs).toEqual({ enable_thinking: false, reasoning_effort: 'off' })
      expect(body.thinking).toBeUndefined()
      return chatResponse(JSON.stringify(dimensionPayload('handwriting')))
    })
    vi.stubGlobal('fetch', fetchMock)

    const analyzer = new LlmAnalyzer('handwriting', config.handwritingProvider, config.speechAsr, fakeMedia('handwriting'))
    const result = await analyzer.analyze({
      jobId: 'job-qwen', kind: 'handwriting', sampleId: 'sample-qwen',
      learnerId: 'learner-1', filePath: 'C:/tmp/handwriting.jpg',
    })
    expect(result.status).toBe('succeeded')
    expect(result.meta).toMatchObject({ model: 'qwen4-35b-a3b' })
  })

  it('LLM_CHAT_TEMPLATE_KWARGS 不是 JSON 对象时给出明确错误', () => {
    expect(() => loadConfig({ ...base, LLM_CHAT_TEMPLATE_KWARGS: 'not-json' }))
      .toThrow('LLM_CHAT_TEMPLATE_KWARGS')
    expect(() => loadConfig({ ...base, LLM_CHAT_TEMPLATE_KWARGS: '[1,2]' }))
      .toThrow('LLM_CHAT_TEMPLATE_KWARGS')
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
