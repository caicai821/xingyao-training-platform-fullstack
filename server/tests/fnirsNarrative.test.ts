import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { writePairNarrative, type PairRecord, type NarrativeChat } from '../src/services/fnirs/narrative.js'
import { renderPair } from '../../src/pages/fnirs/pairOverview.js'
import type { AnalyzerProviderConfig } from '../src/config/env.js'

const provider: AnalyzerProviderConfig = {
  mode: 'llm',
  url: 'http://127.0.0.1:18080/v1',
  token: 'local-test-token',
  model: 'qwen4-35b-a3b',
  thinking: 'disabled',
  timeoutMs: 120000,
}

function record(overrides: Partial<PairRecord> = {}): PairRecord {
  return {
    age: 8,
    mode: 'REST',
    eyes: 'OPEN',
    posture: 'SITTING',
    scope: '8-OPEN-SITTING',
    rule: 'lab-review-1',
    version: 'v1',
    advice: true,
    trials: [],
    channels: [
      {
        channel: 1,
        source: 1,
        detector: 1,
        level: 'GOOD',
        included: true,
        excluded: false,
        reasons: [],
        validRatio: 0.95,
        waves: [730, 808, 850].map((wave) => ({
          wave,
          usable: true,
          cv: 0.03,
          low: 0,
          high: 0,
          missing: 0,
          jumps: 0,
        })),
        metrics: [
          {
            item: 'REST',
            count: 3300,
            components: [0.09, 0.1, 0.19].map((value) => ({
              value,
              reason: null,
              curve: [],
            })),
          },
        ],
      },
    ],
    segments: [{ segment: 1, seconds: 370, channels: 1, good: 1 }],
    ...overrides,
  }
}

function records() {
  const before = record()
  const after = record({
    channels: [
      {
        ...before.channels[0],
        metrics: [
          {
            item: 'REST',
            count: 3300,
            components: [0.095, 0.105, 0.2].map((value) => ({
              value,
              reason: null,
              curve: [],
            })),
          },
        ],
      },
    ],
  })
  return [before, after] as [PairRecord, PairRecord]
}

const validReply = {
  overview: '两次测评条件一致，氧合血红蛋白中位数从 0.0900 变为 0.0950 µmol/L。',
  signal: '两次测评的血红蛋白指标变化幅度较小，具体数值见上方表格。',
  task: '',
  advice: '建议按报告中相同的规则和节奏安排家庭练习。',
}

describe('近红外报告智能解读', () => {
  it('只把脱敏汇总事实交给模型，并保留规则文案兜底', async () => {
    let seen = ''
    const chat: NarrativeChat = async (_config, messages) => {
      seen = messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n')
      return { data: validReply }
    }
    const { narrative, error } = await writePairNarrative({
      records: records(),
      provider,
      chat,
    })
    expect(error).toBeUndefined()
    expect(narrative).toMatchObject({
      source: 'qwen',
      model: 'qwen4-35b-a3b',
      overview: validReply.overview,
      signal: validReply.signal,
      task: null,
      advice: validReply.advice,
    })
    expect(seen).toContain('0.0900')
    expect(seen).toContain('0.0950')
    expect(seen).not.toContain('林知夏')
    expect(seen).not.toContain('subjectId')
    expect(seen).toContain('近红外测评报告的家长沟通助手')
  })

  it('模型编造数字、出现医疗判断或没有配置密钥时回退规则文案', async () => {
    const bad: NarrativeChat = async () => ({
      data: {
        overview: '孩子存在缺氧，建议治疗。',
        signal: '氧合血红蛋白从 0.0900 变为 0.9999 µmol/L。',
        task: '做了很多题。',
        advice: '',
      },
    })
    const rejected = await writePairNarrative({ records: records(), provider, chat: bad })
    expect(rejected.narrative).toMatchObject({
      source: 'rule',
      model: null,
      overview: null,
      signal: null,
      task: null,
      advice: null,
    })
    expect(rejected.error).toBeTruthy()

    let called = 0
    const spy: NarrativeChat = async () => {
      called++
      return { data: validReply }
    }
    const noToken = await writePairNarrative({
      records: records(),
      provider: { ...provider, token: undefined },
      chat: spy,
    })
    expect(noToken.narrative.source).toBe('rule')
    const disabled = await writePairNarrative({
      records: records(),
      provider,
      enabled: false,
      chat: spy,
    })
    expect(disabled.narrative.source).toBe('rule')
    expect(called).toBe(0)
  })

  it('部分字段不通过时只丢弃不合格字段', async () => {
    const chat: NarrativeChat = async () => ({
      data: {
        ...validReply,
        signal: '孩子脑区激活明显提升。',
      },
    })
    const { narrative } = await writePairNarrative({ records: records(), provider, chat })
    expect(narrative.source).toBe('qwen')
    expect(narrative.overview).toBe(validReply.overview)
    expect(narrative.signal).toBeNull()
    expect(narrative.advice).toBe(validReply.advice)
  })

  it('删除只用于防御质疑的句子，保留推进论述的句子', async () => {
    const advancing = '两次测评条件一致，氧合血红蛋白中位数从 0.0900 变为 0.0950 µmol/L。'
    const chat: NarrativeChat = async () => ({
      data: {
        ...validReply,
        overview: `${advancing}本报告仅供参考，不构成诊断依据，需结合专业人员意见。`,
        signal: '血红蛋白指标变化较小。数值升降不能单独说明孩子缺氧，也不代表能力退步。',
      },
    })
    const { narrative } = await writePairNarrative({ records: records(), provider, chat })
    expect(narrative.source).toBe('qwen')
    expect(narrative.overview).toBe(advancing)
    expect(narrative.signal).toBe('血红蛋白指标变化较小。')
  })

  it('通过 OpenAI 兼容接口调用模型并解析 JSON', async () => {
    const server = createServer((req, res) => {
      req.resume()
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          id: 'test-request',
          choices: [{ message: { content: JSON.stringify(validReply) } }],
        }),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    try {
      const { narrative } = await writePairNarrative({
        records: records(),
        provider: { ...provider, url: `http://127.0.0.1:${port}/v1` },
      })
      expect(narrative.source).toBe('qwen')
      expect(narrative.overview).toBe(validReply.overview)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('条件不一致时在事实里明确提示未计算差值', async () => {
    let seen = ''
    const chat: NarrativeChat = async (_config, messages) => {
      seen = messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n')
      return { data: validReply }
    }
    const [before, after] = records()
    await writePairNarrative({
      records: [before, { ...after, version: 'v2' }],
      provider,
      chat,
    })
    expect(seen).toContain('未计算差值')
  })

  it('报告渲染会转义且不输出固定免责声明，合并空白页后保持页数稳定', () => {
    const [a, b] = records()
    const base = (r: PairRecord) => ({
      ...r,
      time: '2026-12-18T09:30:00.000Z',
      source: 'UPLOAD',
      baseline: 60,
      axis: { light: [], rest: [], task: [] },
      channels: r.channels.map((q) => ({
        ...q,
        waves: q.waves.map((w) => ({ ...w, curve: [] })),
        metrics: q.metrics.map((m) => ({
          ...m,
          components: m.components.map((c) => ({ ...c, curve: [] })),
        })),
      })),
    })
    const html = renderPair({
      name: '林知夏',
      code: 'XY-2026-018',
      records: [base(a), base(b)] as never,
      template: '<body><!--PAGES--></body>',
      narrative: {
        source: 'qwen',
        model: 'qwen4-35b-a3b',
        overview: '<b>综合解读</b>与报告数值一致。',
        signal: '理解信号时需结合日常表现。',
        task: '',
        advice: '保持相同条件复测。',
      },
    })
    expect(html.match(/<section>/g)).toHaveLength(3)
    expect(html).toContain('&lt;b&gt;综合解读&lt;/b&gt;与报告数值一致。')
    expect(html).not.toContain('<b>综合解读</b>与报告数值一致。')
    expect(html).not.toContain('数值升降不能单独说明孩子缺氧、健康变好或能力退步。')
    expect(html).not.toContain('阅读提示')
    expect(html).not.toContain('仅用于演示报告读法')
    expect(html).toContain('综合解读')
    expect(html).toContain('建议摘要')
  })
})
