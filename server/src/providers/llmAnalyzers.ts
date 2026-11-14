import type { AnalyzerProviderConfig, AsrConfig } from '../config/env.js'
import { ANALYZER_DIMENSIONS } from './analyzerDimensions.js'
import {
  buildAnalyzerMessages,
  llmAnalyzerContentSchema,
  type LlmDimension,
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

const STANDARD_WARNING =
  '结果由大模型根据单次样本推断，仅供教学参考，不作为医学诊断。'

const KIND_WARNINGS: Partial<Record<AnalyzerKind, string>> = {
  handwriting:
    '手写图片仅反映本次书写的可观察表现，不能代表整体认知或学习能力。',
  speech: '语音分析仅基于自动转写文本与音频时长，未分析音色、语调等声学特征。',
}

function truncate(text: string, limit: number): string {
  return text.length > limit ? text.slice(0, limit) : text
}

function classifyError(message: string): string {
  if (message.includes('未配置') || message.includes('尚未配置')) {
    return 'PROVIDER_NOT_CONFIGURED'
  }
  if (message.includes('超时')) return 'PROVIDER_TIMEOUT'
  if (
    message.includes('JSON') ||
    message.includes('维度') ||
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
    const model = this.config.model ?? 'deepseek-flash'
    const base = {
      jobId: req.jobId,
      analyzerId: `llm-${this.kind}-${model}`.slice(0, 120),
      analyzerVersion: 'v1',
      isDemo: false,
      mode: 'llm' as const,
    }

    try {
      if (this.kind === 'interaction') {
        throw new Error('场景交互样本不支持大模型识别，请保持 INTERACTION_PROVIDER=mock')
      }
      if (!this.config.url || !this.config.token) {
        throw new Error(
          '未配置大模型服务或 API Key（LLM_API_KEY / *_PROVIDER_TOKEN），请先在 server/.env 完成配置',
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
        timeoutMs: this.config.timeoutMs,
      }

      let chat = await chatJson(chatConfig, prepared.messages)
      let content: NormalizedContent
      try {
        content = this.normalize(chat.data)
      } catch (error) {
        const reason = error instanceof Error ? error.message : '结构不符合要求'
        const repairMessages: ChatMessage[] = [
          ...prepared.messages,
          { role: 'assistant', content: JSON.stringify(chat.data) },
          {
            role: 'user',
            content: `上一次输出的 JSON 不符合要求：${reason}。请重新输出完整 JSON，dimensions 必须覆盖 ${ANALYZER_DIMENSIONS[
              this.kind
            ].join(', ')}，每项恰好一次，不要输出解释。`,
          },
        ]
        chat = await chatJson(chatConfig, repairMessages)
        content = this.normalize(chat.data)
      }

      return {
        ...base,
        status: 'succeeded',
        dimensions: content.dimensions,
        warnings: this.mergeWarnings(prepared.warnings, content.warnings),
        meta: {
          ...prepared.meta,
          model: chat.model,
          latencyMs: Date.now() - startedAt,
          attempts: chat.attempts,
          ...(chat.requestId ? { requestId: chat.requestId } : {}),
        },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '大模型分析失败'
      return {
        ...base,
        status: 'failed',
        dimensions: [],
        warnings: [STANDARD_WARNING],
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
        messages: buildAnalyzerMessages('handwriting', { ageGroup, imageDataUrl: dataUrl }),
        warnings: [],
        meta: { imageBytes: image.bytes, imageDownscaled: image.downscaled },
      }
    }

    if (this.kind === 'speech') {
      const audio = await this.media.prepareAudio(req.filePath!)
      const asr = await transcribeAudio(this.asr, audio.buffer, 'sample.wav')
      const warnings: string[] = []
      if (audio.trimmed) {
        warnings.push('语音超过 120 秒，仅分析前 120 秒。')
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
      warnings: [
        `已抽取 ${video.frameCount} 帧画面，快速动作或画面外行为可能未被捕捉。`,
      ],
      meta: {
        frameCount: video.frameCount,
        videoDurationMs: video.durationMs,
      },
    }
  }

  /** 校验并归一化模型输出：维度必须与预期集合一一对应，置信度压到保守区间。 */
  private normalize(raw: unknown): NormalizedContent {
    const parsed = llmAnalyzerContentSchema.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(
        `大模型返回结构不符合要求：${issue?.path.join('.') ?? 'unknown'} ${issue?.message ?? ''}`,
      )
    }

    const expected = ANALYZER_DIMENSIONS[this.kind]
    const expectedKeys = new Set<string>(expected)
    const seen = new Set<string>()
    const byKey = new Map<string, LlmDimension>()
    for (const dimension of parsed.data.dimensions) {
      if (!expectedKeys.has(dimension.key)) {
        throw new Error(`大模型返回了未定义的维度：${dimension.key}`)
      }
      if (seen.has(dimension.key)) {
        throw new Error(`大模型重复返回了维度：${dimension.key}`)
      }
      seen.add(dimension.key)
      byKey.set(dimension.key, dimension)
    }
    const missing = expected.filter((key) => !seen.has(key))
    if (missing.length) {
      throw new Error(`大模型返回缺少维度：${missing.join(', ')}`)
    }

    const dimensions: AnalyzedDimension[] = expected.map((key) => {
      const dimension = byKey.get(key)!
      return {
        key,
        score: Math.round(Math.min(5, Math.max(1, dimension.score)) * 10) / 10,
        confidence:
          Math.round(Math.min(0.8, Math.max(0, dimension.confidence)) * 100) / 100,
        indicators: {
          ...dimension.indicators,
          channel: this.kind,
          model: this.config.model ?? '',
        },
        evidenceText: truncate(dimension.evidenceText.trim(), 1000),
      }
    })

    return { dimensions, warnings: parsed.data.warnings }
  }

  private mergeWarnings(extra: string[], modelWarnings: string[]): string[] {
    const merged = [
      STANDARD_WARNING,
      ...(KIND_WARNINGS[this.kind] ? [KIND_WARNINGS[this.kind]!] : []),
      ...extra,
      ...modelWarnings,
    ]
      .map((warning) => truncate(warning.trim(), 300))
      .filter(Boolean)
    return [...new Set(merged)].slice(0, 10)
  }
}
