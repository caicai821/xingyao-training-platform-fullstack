import { DEFAULT_LLM_MODEL, type AnalyzerProviderConfig, type AsrConfig } from '../config/env.js'
import { SAMPLE_SCORING_VERSION, type HandwritingContext } from '../config/profileBasis.js'
import {
  buildAnalyzerMessages,
  llmAnalyzerContentSchema,
  normalizeSampleDimension,
} from './analyzerPrompts.js'
import { chatJson, transcribeAudio, type ChatMessage, type LlmChatConfig } from './llmClient.js'
import { createMediaTools, type MediaTools } from './mediaTools.js'
import type {
  AnalyzedDimension,
  AnalyzerKind,
  AnalyzerProvider,
  AnalyzerRequest,
  AnalyzerResultPayload,
} from './types.js'

function truncate(text: string, limit: number): string {
  return text.length > limit ? text.slice(0, limit) : text
}

/** 非手写维度不使用 attainment；模型偶发附带无效值时忽略该字段，避免整次评分失败。 */
function withoutAttainment(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const content = raw as Record<string, unknown>
  if (!Array.isArray(content.dimensions)) return raw
  return {
    ...content,
    dimensions: content.dimensions.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return item
      const entry = item as Record<string, unknown>
      const basis = entry.ratingBasis
      if (!basis || typeof basis !== 'object' || Array.isArray(basis)) return item
      if (!('attainment' in (basis as Record<string, unknown>))) return item
      const { attainment: _attainment, ...rest } = basis as Record<string, unknown>
      return { ...entry, ratingBasis: rest }
    }),
  }
}

function classifyError(message: string): string {
  if (message.includes('未配置') || message.includes('尚未配置')) {
    return 'PROVIDER_NOT_CONFIGURED'
  }
  if (message.includes('超时')) return 'PROVIDER_TIMEOUT'
  if (
    message.includes('JSON') ||
    message.includes('维度') ||
    message.includes('格式') ||
    message.includes('空内容') ||
    message.includes('结构')
  ) {
    return 'PROVIDER_INVALID_RESPONSE'
  }
  return 'PROVIDER_ERROR'
}

interface PreparedAnalysis {
  messages: ChatMessage[]
  warnings: string[]
  meta: Record<string, unknown>
}

interface NormalizedContent {
  sampleObservation?: string
  unableToScore?: string
  dimensions: AnalyzedDimension[]
  warnings: string[]
}

/**
 * 直连 OpenAI 兼容大模型的多模态 Analyzer。
 * 手写 / 动作走视觉输入；语音先 ASR 转写再走文本评分。
 */
export class LlmAnalyzer implements AnalyzerProvider {
  readonly mode = 'llm' as const

  constructor(
    private readonly kind: AnalyzerKind,
    private readonly config: AnalyzerProviderConfig,
    private readonly asr: AsrConfig,
    private readonly media: MediaTools = createMediaTools(),
  ) {}

  async analyze(req: AnalyzerRequest): Promise<AnalyzerResultPayload> {
    const startedAt = Date.now()
    const model = this.config.model ?? DEFAULT_LLM_MODEL
    const base = {
      jobId: req.jobId,
      analyzerId: `llm-${this.kind}-${model}`.slice(0, 120),
      analyzerVersion: SAMPLE_SCORING_VERSION,
      isDemo: false,
      mode: 'llm' as const,
    }

    try {
      if (this.kind === 'interaction') {
        throw new Error('场景交互样本不支持该分析服务')
      }
      if (this.kind === 'multimodal') {
        throw new Error('多模态联合样本不能直接使用单模态分析服务')
      }
      if (!this.config.url || !this.config.token) {
        throw new Error(
          '分析服务尚未配置或缺少访问密钥，请先完成配置',
        )
      }
      if (!req.filePath) {
        throw new Error('样本文件不存在或已被清理，请重新上传后分析')
      }

      const prepared = await this.prepare(req)
      const chatConfig: LlmChatConfig = {
        baseUrl: this.config.url,
        apiKey: this.config.token,
        model,
        thinking: this.config.thinking ?? 'disabled',
        chatTemplateKwargs: this.config.chatTemplateKwargs,
        timeoutMs: this.config.timeoutMs,
      }

      let chat = await chatJson(chatConfig, prepared.messages)
      let content: NormalizedContent
      try {
        content = this.normalize(chat.data, req.handwritingContext)
      } catch (error) {
        const reason = error instanceof Error ? error.message : '结构不符合要求'
        const repairMessages: ChatMessage[] = [
          ...prepared.messages,
          { role: 'assistant', content: JSON.stringify(chat.data) },
          {
            role: 'user',
            content: `上一次输出的 JSON 不符合要求：${reason}。请严格按系统规则重写，只输出一个 JSON 对象：{"dimensions":[{"key":"维度key","observationCode":"观察代码","score":3.5,"confidence":0.6,"evidenceText":"至少8字的具体证据","ratingBasis":{"method":"observedOutcome","task":"具体任务","rationale":"具体理由"}}],"sampleObservation":"一两句发现","warnings":[]}。每个评分维度必须同时包含 key、observationCode、score、confidence、evidenceText、ratingBasis（method、task、rationale；手写 observedOutcome 还需 attainment）；只保留有直接观察依据的维度，每项至多一次。若全部维度都无法评分，返回 {"dimensions":[],"unableToScore":"具体原因","warnings":[]}。`,
          },
        ]
        chat = await chatJson(chatConfig, repairMessages)
        content = this.normalize(chat.data, req.handwritingContext)
      }

      const warnings = [...prepared.warnings, ...content.warnings]
        .map((warning) => warning.trim())
        .filter(Boolean)
      return {
        ...base,
        status: content.unableToScore ? 'failed' : 'succeeded',
        dimensions: content.dimensions,
        ...(content.unableToScore
          ? { error: { code: 'SAMPLE_UNSCORABLE', message: content.unableToScore } }
          : {}),
        warnings: [...new Set(warnings)].slice(0, 10),
        meta: {
          ...prepared.meta,
          ...(content.sampleObservation ? { sampleObservation: content.sampleObservation } : {}),
          model: chat.model,
          latencyMs: Date.now() - startedAt,
          attempts: chat.attempts,
          ...(chat.requestId ? { requestId: chat.requestId } : {}),
        },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '分析失败'
      return {
        ...base,
        status: 'failed',
        dimensions: [],
        warnings: [],
        error: { code: classifyError(message), message: truncate(message, 400) },
        meta: {
          model,
          latencyMs: Date.now() - startedAt,
        },
      }
    }
  }

  private async prepare(req: AnalyzerRequest): Promise<PreparedAnalysis> {
    const ageGroup = req.ageGroup

    if (this.kind === 'handwriting') {
      const image = await this.media.prepareImage(req.filePath!, req.mimeType)
      const dataUrl = `data:${image.mimeType};base64,${image.buffer.toString('base64')}`
      return {
        messages: buildAnalyzerMessages('handwriting', { ageGroup, imageDataUrl: dataUrl, context: req.handwritingContext }),
        warnings: [],
        meta: { imageBytes: image.bytes, imageDownscaled: image.downscaled },
      }
    }

    if (this.kind === 'speech') {
      const audio = await this.media.prepareAudio(req.filePath!)
      const asr = await transcribeAudio(this.asr, audio.buffer, 'sample.wav')
      const warnings: string[] = []
      if (audio.trimmed) {
        warnings.push('本次评分使用音频的前 120 秒。')
      }
      return {
        messages: buildAnalyzerMessages('speech', {
          ageGroup,
          transcript: asr.text,
          durationMs: asr.durationMs ?? audio.durationMs,
        }),
        warnings,
        meta: {
          transcript: truncate(asr.text, 2000),
          transcriptChars: asr.text.length,
          audioDurationMs: asr.durationMs ?? audio.durationMs,
          asrLatencyMs: asr.latencyMs,
          ...(asr.requestId ? { asrRequestId: asr.requestId } : {}),
        },
      }
    }

    const video = await this.media.extractVideoFrames(req.filePath!, 8)
    const frameDataUrls = video.frames.map(
      (frame) => `data:${frame.mimeType};base64,${frame.buffer.toString('base64')}`,
    )
    return {
      messages: buildAnalyzerMessages('motion', {
        ageGroup,
        frameDataUrls,
        durationMs: video.durationMs,
      }),
      warnings: [],
      meta: {
        frameCount: video.frameCount,
        videoDurationMs: video.durationMs,
      },
    }
  }

  private normalize(raw: unknown, handwritingContext?: HandwritingContext): NormalizedContent {
    const candidate = this.kind === 'handwriting' ? raw : withoutAttainment(raw)
    const parsed = llmAnalyzerContentSchema.safeParse(candidate)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(
        `分析结果格式不符合要求：${issue?.path.join('.') ?? 'unknown'} ${issue?.message ?? ''}`,
      )
    }

    const { dimensions: scores, unableToScore, warnings, sampleObservation } = parsed.data
    if (!scores.length && !unableToScore) {
      throw new Error('分析结果必须提供有依据的维度评分，无法评分时须给出具体原因')
    }
    // 模型有时在有部分可评分维度时也用 unableToScore 说明其余维度无法评分的原因：
    // 保留已评分维度，把该说明并入 warnings，而不是让整次分析失败。
    const notes = [...warnings]
    if (unableToScore && scores.length) notes.push(`未评分维度：${unableToScore}`)
    const dimensions: AnalyzedDimension[] = []
    for (const item of scores) {
      if (this.kind === 'handwriting' && item.ratingBasis.method === 'observedOutcome' && !item.ratingBasis.attainment) {
        throw new Error(`手写维度 ${item.key} 缺少 ratingBasis.attainment，请按可核对的要求评定达成情况`)
      }
      const dimension = normalizeSampleDimension(this.kind, dimensions, item, handwritingContext)
      dimension.indicators.model = this.config.model ?? ''
      dimensions.push(dimension)
    }
    return {
      dimensions,
      unableToScore: scores.length ? undefined : unableToScore,
      warnings: notes,
      sampleObservation,
    }
  }
}
