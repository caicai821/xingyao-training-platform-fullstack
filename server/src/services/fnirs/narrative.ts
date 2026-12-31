import { z } from 'zod'
import { DEFAULT_LLM_MODEL, type AnalyzerProviderConfig } from '../../config/env.js'
import {
  chatJson,
  type ChatJsonResult,
  type ChatMessage,
  type LlmChatConfig,
} from '../../providers/llmClient.js'

export type PairNarrative = {
  source: 'qwen' | 'rule'
  model: string | null
  overview: string | null
  signal: string | null
  task: string | null
  advice: string | null
}

type Curve = (number | null)[]
type Reading = { value: number | null; reason: string | null; curve: Curve }
type MetricItem = 'REST' | 'STAR' | 'MEMORY'
type Wave = {
  wave: number
  usable: boolean
  cv: number | null
  low: number
  high: number
  missing: number
  jumps: number
}
type ChannelData = {
  channel: number
  source: number
  detector: number
  level: string
  included: boolean
  excluded: boolean
  reasons: string[]
  validRatio: number
  waves: Wave[]
  metrics: { item: MetricItem; count: number; components: Reading[] }[]
}
type Trial = {
  key: string
  task: 'STAR' | 'MEMORY'
  expected: 'PRESS' | 'WAIT'
  outcome: '命中' | '漏按' | '误按' | '正确等待'
  reactionMs: number | null
}
export type PairRecord = {
  age: number
  mode: 'REST' | 'TASK' | 'UNKNOWN'
  eyes: string
  posture: string
  scope: string
  rule: string
  version: string
  advice: boolean
  trials?: Trial[]
  channels: ChannelData[]
  segments: { segment: number; seconds: number; channels: number; good: number }[]
}
type Pair = [PairRecord, PairRecord]

const items = { REST: '静息', STAR: '寻找星星', MEMORY: '图形记忆' }
const components = ['氧合血红蛋白 HbO', '脱氧血红蛋白 HbR', '总血红蛋白 HbT']
const finite = (v: unknown): v is number => Number.isFinite(v)
const fmt = (v?: number | null, digits = 4) => {
  if (!finite(v)) return '—'
  if (v && (Math.abs(v) < 0.5 * 10 ** -digits || Math.abs(v) > 999)) return v.toExponential(1)
  return v.toFixed(digits)
}
const signed = (v: number | null) => (finite(v) && v > 0 ? '+' : '') + fmt(v)
const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = values.slice().sort((a, b) => a - b)
  const k = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[k] : (sorted[k - 1] + sorted[k]) / 2
}
const level = (q?: ChannelData) =>
  q?.excluded
    ? 4
    : q?.level === 'GOOD' && q.included
      ? 0
      : q?.level === 'REVIEW'
        ? 1
        : q?.level === 'BAD'
          ? 2
          : 3
const path = (q: ChannelData) => `S${q.source}-D${q.detector}`
const ch = (id: number) => 'CH' + String(id).padStart(2, '0')
const postureText = (v: string) => (v === 'SITTING' ? '坐位' : v === 'SUPINE' ? '仰卧' : '—')
const eyesText = (v: string) => (v === 'CLOSED' ? '闭眼' : v === 'OPEN' ? '睁眼' : '—')
const modeText = (v: string) => (v === 'REST' ? '静息态' : v === 'TASK' ? '任务态' : '信号复核')

type PairRow = { id: number; a?: ChannelData; b?: ChannelData }
function pairChannels(records: Pair): PairRow[] {
  const ids = [...new Set(records.flatMap((r) => r.channels.map((q) => q.channel)))].sort((a, b) => a - b)
  return ids.map((id) => {
    const [a, b] = records.map((r) => r.channels.find((q) => q.channel === id))
    return { id, a, b }
  })
}

type MetricGroup = {
  item: MetricItem
  index: number
  count: number
  before: number | null
  after: number | null
  delta: number | null
  up: number
  down: number
  unchanged: number
}
function metricGroups(rows: PairRow[], tasks: MetricItem[], comparable: boolean) {
  return tasks.flatMap((item) =>
    [0, 1, 2].map((index): MetricGroup => {
      const values = rows.map(({ a, b }) => {
        const read = (q?: ChannelData) => q?.metrics.find((m) => m.item === item)?.components[index]
        const x = read(a),
          y = read(b)
        const samePath = a && b && path(a) === path(b)
        const change =
          comparable && samePath && level(a) === 0 && level(b) === 0 && finite(x?.value) && finite(y?.value)
            ? y.value - x.value
            : null
        return { x, y, change }
      })
      const valid = values.filter((q) => q.change !== null).map((q) => q.change).filter(finite)
      return {
        item,
        index,
        count: valid.length,
        before: median(values.map((q) => q.x?.value).filter(finite)),
        after: median(values.map((q) => q.y?.value).filter(finite)),
        delta: median(valid),
        up: valid.filter((v) => v > 0).length,
        down: valid.filter((v) => v < 0).length,
        unchanged: valid.filter((v) => v === 0).length,
      }
    }),
  )
}

type TaskStats = {
  misses: number
  errors: number
  correct: number
  time: number | null
}
type TaskPair = {
  task: 'STAR' | 'MEMORY'
  total: number
  before: TaskStats
  after: TaskStats
  finding: string
  meaning: string
  practice: string
}
// 与前端任务配对规则一致：只比较两次都独立完成、规则相同的题，速度取两次都命中的题。
function taskPairs(records: Pair, comparable: boolean): TaskPair[] {
  if (records[0].mode !== 'TASK' || records[1].mode !== 'TASK' || !comparable) return []
  return (['STAR', 'MEMORY'] as const).flatMap((task) => {
    const [a, b] = records.map((r) => (r.trials ?? []).filter((t) => t.task === task))
    const pairs = a.flatMap((x) => {
      const y = b.find((t) => t.key === x.key && t.expected === x.expected)
      return y ? [[x, y]] : []
    })
    if (!pairs.length) return []
    const timed = pairs.filter((p) => p.every((t) => t.outcome === '命中' && finite(t.reactionMs)))
    const press = pairs.filter((p) => p[0].expected === 'PRESS').length
    const wait = pairs.length - press
    const [before, after] = [0, 1].map((i) => {
      const misses = pairs.filter((p) => p[i].outcome === '漏按').length
      const errors = pairs.filter((p) => p[i].outcome === '误按').length
      const time = median(timed.map((p) => p[i].reactionMs).filter(finite))
      return {
        misses,
        errors,
        correct: pairs.length - misses - errors,
        time: time === null ? null : Math.round(time),
      }
    })
    const miss = after.misses - before.misses,
      error = after.errors - before.errors
    const change = (x: number, word: string) =>
      x === 0 ? word + '次数相同' : (x > 0 ? '多' : '少') + word + Math.abs(x) + '次'
    const details = [press ? change(miss, '漏按') : '', wait ? change(error, '误按') : ''].filter(Boolean)
    const speed = before.time === null || after.time === null ? null : after.time - before.time
    const timing =
      speed === null
        ? ''
        : speed === 0
          ? '，反应时间相同'
          : '，反应' + (speed < 0 ? '快' : '慢') + '了' + Math.abs(speed) + '毫秒'
    const score =
      after.correct === before.correct
        ? '两次都做对 ' + after.correct + ' 题'
        : '做对的题从 ' + before.correct + ' 道变为 ' + after.correct + ' 道'
    const finding = items[task] + '时，' + score + timing + '。' + details.join('、') + '。'
    let meaning = ''
    if (error > 0)
      meaning =
        task === 'STAR'
          ? '这次看到圆形时，有更多次没等住就按了。'
          : '这次看到相邻的不同图形时，按键次数增加了。'
    else if (miss > 0)
      meaning = task === 'STAR' ? '这次有更多星星没被按到。' : '这次更容易漏掉连续出现的相同图形。'
    else if (error < 0 || miss < 0)
      meaning = task === 'STAR' ? '这次按规则做对的题更多。' : '这次判断相邻图形是否相同，做对的题更多。'
    else meaning = after.correct === pairs.length ? '两次可比的题都做对了。' : '两次出错的次数相同。'
    if (speed !== null && speed < 0 && after.correct === before.correct && error > 0)
      meaning += '速度快了，准确率没变。'
    if (speed !== null && speed < 0 && after.correct < before.correct)
      meaning += '虽然按得更快，做对的题反而少了。'
    const practice =
      task === 'STAR'
        ? error > 0 || (error === 0 && miss <= 0 && after.errors > 0)
          ? '把星星和圆形卡片混在一起。每翻一张，先说出形状，只有看到星星才拍手。记下看到圆形时拍了几次。'
          : '每次翻一张卡片，请孩子看到星星就拍手。先慢慢翻，记下出现了几颗星星、漏掉几颗。'
        : error > 0 || (error === 0 && miss <= 0 && after.errors > 0)
          ? '并排放两张图卡，让孩子说出相同还是不同。只有相同才拍手，记下不同时误拍了几次。'
          : '翻一张卡片让孩子说出图形，盖住后再翻下一张。和上一张相同才拍手，记下漏掉了几对。'
    return [{ task, total: pairs.length, before, after, finding, meaning, practice }]
  })
}

function qualityAction(q?: ChannelData) {
  if (!q) return ''
  if (q.waves.some((w) => w.low || w.high)) return '复测前检查探头位置、贴合和遮光'
  const reason = q.reasons[0]
  if (reason?.includes('采样')) return '复测前检查设备连接和数据传输'
  if (reason?.includes('静息')) return '复测时先完成静息基线采集'
  if (q.excluded) return '核对排除原因和通道位置'
  return '复测前检查探头与头皮的贴合情况'
}

function pairRange(before: number | null, after: number | null) {
  if (finite(before) && finite(after)) return `前次 ${fmt(before)} → 后次 ${fmt(after)} µmol/L`
  if (finite(before)) return `前次 ${fmt(before)} µmol/L，后次未做此项`
  if (finite(after)) return `前次未做此项，后次 ${fmt(after)} µmol/L`
  return '两次均无有效数据'
}

function incomparableReason(records: Pair) {
  const [a, b] = records
  return a.mode === 'UNKNOWN' || b.mode === 'UNKNOWN'
    ? '测评模式未经确认'
    : a.mode !== b.mode
      ? '一次为静息、一次为任务，指标含义不同'
      : '测评条件、年龄组或分析版本不同'
}

function retestTip(records: Pair, groups: MetricGroup[], comparable: boolean, rows: PairRow[]) {
  const [, b] = records
  const concerns = rows
    .filter((row) => level(row.b) !== 0)
    .sort((x, y) => Number(level(y.b) === 2) - Number(level(x.b) === 2))
  if (concerns.length) {
    const action = qualityAction(concerns[0].b)
    return (action ? action + '，' : '') + '再按相同条件复测。'
  }
  if (!comparable) return '下次复测请保持与本次相同的测评模式、年龄组、姿势和睁眼状态，便于再次对比。'
  const hbo = groups.find((g) => g.index === 0 && g.count)
  if (!hbo) return '请先核对采集时段、事件标记和通道质量，再按相同条件复测。'
  if (hbo.item === 'REST') return `复测时保持${postureText(b.posture)}和${eyesText(b.eyes)}，记录说话、转头等情况。`
  return `复测时保持相同的刺激节奏，核对“${items[hbo.item === 'MEMORY' ? 'MEMORY' : 'STAR']}”各轮是否有提示或中断。`
}

function buildFacts(records: Pair) {
  const [a, b] = records
  const comparable = Boolean(
    a.scope &&
      a.mode !== 'UNKNOWN' &&
      a.scope === b.scope &&
      a.mode === b.mode &&
      a.rule === b.rule &&
      a.version === b.version,
  )
  const rows = pairChannels(records)
  const tasks = [...new Set(records.flatMap((r) => r.channels.flatMap((q) => q.metrics.map((m) => m.item))))]
  const groups = metricGroups(rows, tasks, comparable)
  const paired = taskPairs(records, comparable)
  const activeItems = tasks.filter((item) =>
    groups.some((g) => g.item === item && (g.count || finite(g.before) || finite(g.after))),
  )
  const good = records.map((r) => r.channels.filter((q) => level(q) === 0).length)
  const beforeConcerns = rows.filter((row) => level(row.a) !== 0).length
  const afterConcerns = rows
    .filter((row) => level(row.b) !== 0)
    .sort((x, y) => Number(level(y.b) === 2) - Number(level(x.b) === 2))
  const concernNames = afterConcerns.slice(0, 3).map((row) => ch(row.id))
  const rest = a.mode === 'REST' && b.mode === 'REST'
  const adviceEnabled = a.advice && b.advice

  const overviewLines: string[] = []
  for (const item of activeItems) {
    const g = groups.find((v) => v.item === item && v.index === 0 && (v.count || finite(v.before) || finite(v.after)))
    if (!g) continue
    const label = item === 'REST' ? '静息波动' : items[item] + '任务'
    if (comparable && g.count) {
      overviewLines.push(
        `${label}：氧合血红蛋白中位数由 ${fmt(g.before)} 变为 ${fmt(g.after)} µmol/L（${signed(g.delta)}）；${g.up} 个通道升高、${g.down} 个降低。`,
      )
    } else if (finite(g.before) || finite(g.after)) {
      overviewLines.push(`${label}：${pairRange(g.before, g.after)}，条件不一致，未计算差值。`)
    }
  }
  const taskSummaries = paired.map((t) => {
    const time = (x: number | null) => (x == null ? '—' : x + ' 毫秒')
    return `${items[t.task]}：做对 ${t.before.correct}/${t.total} → ${t.after.correct}/${t.total}，反应时间 ${time(t.before.time)} → ${time(t.after.time)}。`
  })
  overviewLines.push(...taskSummaries)
  const qualityLine = `前次、后次分别有 ${good[0]}、${good[1]} 个通道质量良好${afterConcerns.length ? `；后次有 ${afterConcerns.length} 个通道需复核` : ''}。`
  overviewLines.push(qualityLine)

  const signalLines = activeItems.flatMap((item) =>
    groups
      .filter((g) => g.item === item)
      .flatMap((g) => {
        const label = components[g.index]
        const itemLabel = g.item === 'REST' ? '静息波动' : items[g.item] + '响应'
        if (comparable && g.count) {
          const extra = g.unchanged > 0 ? `、${g.unchanged} 个不变` : ''
          return [
            `${itemLabel} · ${label}：前次 ${fmt(g.before)} → 后次 ${fmt(g.after)} µmol/L，差值 ${signed(g.delta)}；${g.count} 个可比位置中 ${g.up} 个升高、${g.down} 个降低${extra}。`,
          ]
        }
        if (finite(g.before) || finite(g.after))
          return [`${itemLabel} · ${label}：${pairRange(g.before, g.after)}；未计算差值。`]
        return [`${itemLabel} · ${label}：两次没有足够的有效指标。`]
      }),
  )
  const taskLines = paired.flatMap((t) => [t.finding, t.meaning])

  const adviceLines: string[] = []
  if (adviceEnabled) {
    if (paired.length) {
      for (const t of paired) adviceLines.push(t.practice)
      adviceLines.push(
        '每次先玩一轮，翻 10 张，孩子累了就停。下次用同样的规则和速度，看出错是否减少。连续几次都能独立做对，再稍微加快。',
      )
    } else {
      adviceLines.push(
        '先和孩子玩一轮找星星。准备 5 张星星和 5 张圆形，打乱后逐张翻开。看到星星拍手，看到圆形就等。记录漏了几颗星、看到圆形时误拍了几次。',
      )
      adviceLines.push(
        '如果常漏掉星星，就放慢翻牌速度。如果看到圆形也拍手，先让孩子说出形状再决定拍不拍。只改一个条件，下一轮再看同类错误有没有减少。',
      )
      adviceLines.push(
        rest
          ? '下次测评尽量安排在相近时段，记下孩子是否困倦、是否转头。想了解注意和记忆表现，可再做有实际作答记录的找星星和图形记忆任务。'
          : '下次用同样的任务和节奏，记录孩子独立完成的题，把提示后完成的题单独标出来。',
      )
    }
    const tip = retestTip(records, groups, comparable, rows)
    if (tip) adviceLines.push(tip)
  }

  const taskFact = paired.map((t) => ({
    task: items[t.task],
    total: t.total,
    beforeCorrect: t.before.correct,
    afterCorrect: t.after.correct,
    beforeMiss: t.before.misses,
    afterMiss: t.after.misses,
    beforeError: t.before.errors,
    afterError: t.after.errors,
    beforeTime: t.before.time === null ? '—' : `${t.before.time} 毫秒`,
    afterTime: t.after.time === null ? '—' : `${t.after.time} 毫秒`,
    ruleFinding: t.finding,
    ruleMeaning: t.meaning,
  }))

  return {
    facts: {
      comparable,
      comparisonNote: comparable
        ? '两次测评条件一致，可直接比较。'
        : `${incomparableReason(records)}，仅并列展示，未计算差值。`,
      visits: [a, b].map((r, i) => ({
        label: i === 0 ? '前次' : '后次',
        mode: modeText(r.mode),
        age: `${r.age} 岁`,
        posture: postureText(r.posture),
        eyes: eyesText(r.eyes),
        goodChannels: good[i],
        reviewChannels: r.channels.filter((q) => level(q) !== 0).length,
        totalChannels: r.channels.length,
      })),
      metrics: groups
        .filter((g) => g.count || finite(g.before) || finite(g.after))
        .map((g) => ({
          item: g.item === 'REST' ? '静息波动' : items[g.item] + '响应',
          component: components[g.index],
          before: fmt(g.before),
          after: fmt(g.after),
          ...(comparable
            ? {
                delta: signed(g.delta),
                comparableChannels: g.count,
                upChannels: g.up,
                downChannels: g.down,
                unchangedChannels: g.unchanged,
              }
            : {}),
        })),
      tasks: taskFact,
      quality: {
        beforeReviewChannels: beforeConcerns,
        afterReviewChannels: afterConcerns.length,
        afterPriorityChannels: concernNames,
        multiSegment: records.some((r) => r.segments.length > 1),
      },
      adviceEnabled,
    },
    ruleCopy: {
      overview: overviewLines,
      signal: signalLines,
      task: taskLines,
      advice: adviceLines,
    },
    hasTask: paired.length > 0,
    hasAdvice: adviceLines.length > 0,
  }
}

const narrativeSchema = z.object({
  overview: z.string().optional(),
  signal: z.string().optional(),
  task: z.string().optional(),
  advice: z.string().optional(),
})

type FieldKey = 'overview' | 'signal' | 'task' | 'advice'
const LIMITS: Record<FieldKey, number> = { overview: 180, signal: 180, task: 140, advice: 160 }
// 这些词属于诊断、疗效或超出近红外证据的表达，出现即整段回退到规则文案。
const BANNED = [
  '诊断',
  '确诊',
  '治疗',
  '治愈',
  '用药',
  '药物',
  '处方',
  '缺氧',
  '多动',
  '孤独症',
  '自闭',
  '抑郁',
  '焦虑',
  '脑区',
  '激活',
  '提升',
  '改善',
  '康复',
  '疗效',
  '好转',
  '恶化',
  '证明',
  '健康变好',
  '能力退步',
]
const numericToken = /(?<![A-Za-z0-9.])-?\d+(?:\.\d+)?/g
// 只删除阻止质疑、不推进论述的防御性句子；剩下的断言仍会经过 BANNED 校验。
const DEFENSIVE_SENTENCE =
  /(?:仅供参考|不构成|不作为|不能替代|不能单独|不代表|不用于|不提供.{0,8}(?:诊断|治疗|建议)|无法替代|请(?:咨询|结合|遵循).{0,12}(?:医生|专业|医师|机构)|需(?:要)?(?:结合|咨询).{0,12}(?:医生|专业|医师|机构)|免责|温馨提示|特此说明|需要注意|需要说明|需要指出|需要强调|客观来说|不可否认|请知悉|谨记|本报告(?:仅|不|所载)|本结果(?:仅|不)|以上(?:仅|不|内容)|限于.{0,10}(?:条件|数据|范围)|可能受.{0,14}影响.{0,8}(?:不能|不代表))/

function allowedNumbers(facts: unknown) {
  const allowed = new Set(JSON.stringify(facts).match(numericToken) ?? [])
  for (const value of [...allowed]) if (value.startsWith('-')) allowed.add(value.slice(1))
  return allowed
}

function stripDefensive(value: string) {
  const sentences = value.match(/[^。！？!?]+[。！？!?]?/g) ?? [value]
  return sentences
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !DEFENSIVE_SENTENCE.test(sentence))
    .join('')
}

function validateText(value: unknown, key: FieldKey, allowed: Set<string>) {
  if (typeof value !== 'string') return null
  const cleaned = stripDefensive(value)
  const text = cleaned.replace(/\s+/g, ' ').trim()
  if (text.length < 6 || text.length > LIMITS[key]) return null
  if (/[<>`*#]/.test(text)) return null
  if (BANNED.some((word) => text.includes(word))) return null
  const numbers = text.match(numericToken) ?? []
  if (numbers.some((n) => !allowed.has(n))) return null
  return text
}

const SYSTEM_PROMPT = `你是星耀童行近红外测评报告的家长沟通助手。你只负责把给定事实和规则文案改写成家长容易理解的简短中文说明，不负责计算、诊断或判断健康。
必须遵守：
1. 只能使用“事实”和“规则文案”中已有的信息，不得新增事实、数字、通道号、建议或结论。
2. 输出中的数字只能原样引用事实里出现过的数字，不得换算、取整、补充或推算。
3. 禁止诊断、治疗、用药、预后等医疗判断；禁止说缺氧、多动、孤独症、抑郁、焦虑、脑区激活、提升或改善注意力/智力、健康变好或变差、能力提升或退步。
4. 禁止任何防御性表达、免责声明、铺垫或为避免被质疑而写的句子，例如“仅供参考”“不构成诊断依据”“不能替代专业意见”“需结合医生或专业人员意见”“还请进一步观察”等。每句话都必须推进事实解读或给出明确建议；如果某句话只是防止被质疑而不是推进论述，直接删除，不要输出。
5. 不输出 Markdown、列表、标题、HTML 或表情符号。
6. 只返回 JSON 对象，字段固定为 overview、signal、task、advice：
   - overview：1-2 句综合解读，不超过 120 字。
   - signal：1-2 句血氧信号对比解读，不超过 120 字。
   - task：1-2 句做题表现解读，不超过 100 字；没有任务对比时返回空字符串。
   - advice：1-2 句建议摘要，不超过 110 字；只整合规则文案中的建议，不新增活动；无建议时返回空字符串。`

function buildMessages(facts: unknown, ruleCopy: unknown): ChatMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: `以下为结构化事实和规则文案，请据此返回 JSON：\n${JSON.stringify({ facts, ruleCopy })}`,
    },
  ]
}

export type NarrativeChat = (
  config: LlmChatConfig,
  messages: ChatMessage[],
) => Promise<Pick<ChatJsonResult, 'data'>>

export async function writePairNarrative(input: {
  records: PairRecord[]
  provider: AnalyzerProviderConfig
  enabled?: boolean
  chat?: NarrativeChat
}): Promise<{ narrative: PairNarrative; error?: string }> {
  const fallback: PairNarrative = {
    source: 'rule',
    model: null,
    overview: null,
    signal: null,
    task: null,
    advice: null,
  }
  const { records, provider } = input
  if (input.enabled === false || !provider.url || !provider.token || records.length !== 2) {
    return { narrative: fallback }
  }
  const built = buildFacts(records as Pair)
  const model = provider.model?.trim() || DEFAULT_LLM_MODEL
  const chatConfig: LlmChatConfig = {
    baseUrl: provider.url,
    apiKey: provider.token,
    model,
    thinking: provider.thinking ?? 'disabled',
    chatTemplateKwargs: provider.chatTemplateKwargs,
    timeoutMs: Math.min(provider.timeoutMs || 45_000, 45_000),
  }
  try {
    const chat = input.chat ?? chatJson
    const result = await chat(chatConfig, buildMessages(built.facts, built.ruleCopy))
    const parsed = narrativeSchema.safeParse(result.data)
    if (!parsed.success) return { narrative: fallback, error: '模型返回结构无效' }
    const allowed = allowedNumbers({ facts: built.facts, ruleCopy: built.ruleCopy })
    const overview = validateText(parsed.data.overview, 'overview', allowed)
    const signal = validateText(parsed.data.signal, 'signal', allowed)
    const task = built.hasTask ? validateText(parsed.data.task, 'task', allowed) : null
    const advice = built.hasAdvice ? validateText(parsed.data.advice, 'advice', allowed) : null
    if (!overview && !signal && !task && !advice) {
      return { narrative: fallback, error: '模型文案未通过事实与安全校验，已回退规则文案' }
    }
    return {
      narrative: { source: 'qwen', model, overview, signal, task, advice },
    }
  } catch (error) {
    return {
      narrative: fallback,
      error: error instanceof Error ? error.message : '模型解读生成失败，已回退规则文案',
    }
  }
}
