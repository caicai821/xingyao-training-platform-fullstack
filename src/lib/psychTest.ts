import { isRecordedScore, questionnaireRating } from '../../server/src/config/profileBasis'
import { ABILITY_DIMENSIONS, LEGACY_DIMENSION_KEYS } from '@/lib/constants'
import type { AbilityDimensionKey, AbilityScores } from '@/types'

/**
 * 心理与能力参考问卷。
 *
 * 条目结构参考 SDQ、PSC-17、SNAP-IV 等公开儿童行为筛查量表的常见维度，
 * 由本项目按平台八维能力画像自行编写，不是标准化量表，也不用于医学诊断。
 * 每个条目按近两周的出现频率计 0-3 分；正向表述条目反向计分，
 * 使所有维度统一为「分数越高，越需要支持」。
 */

export type PsychTestMode = 'quick' | 'full'
export type PsychLevel = 'low' | 'mild' | 'notable' | 'high'
export type PsychTone = 'success' | 'brand' | 'warning' | 'danger'

export interface PsychOption {
  key: string
  label: string
  hint: string
  score: number
}

export const PSYCH_OPTIONS: PsychOption[] = [
  { key: 'never', label: '从不', hint: '近两周没有出现', score: 0 },
  { key: 'rarely', label: '偶尔', hint: '1-2 次或个别情境', score: 1 },
  { key: 'often', label: '经常', hint: '每周多次出现', score: 2 },
  { key: 'always', label: '几乎总是', hint: '多数情境持续出现', score: 3 },
]

export const PSYCH_MAX_OPTION_SCORE = 3

export const PSYCH_LEVEL_META: Record<
  PsychLevel,
  { label: string; tone: PsychTone; description: string }
> = {
  low: {
    label: '表现稳定',
    tone: 'success',
    description: '该领域近期表现平稳，保持现有支持方式即可。',
  },
  mild: {
    label: '轻度关注',
    tone: 'brand',
    description: '该领域在少数情境需要更多提示，建议持续观察。',
  },
  notable: {
    label: '需要关注',
    tone: 'warning',
    description: '该领域已较稳定地影响日常参与，建议列入训练重点。',
  },
  high: {
    label: '重点关注',
    tone: 'danger',
    description: '该领域近期表现突出，建议优先安排支持并做进一步评估。',
  },
}

export interface PsychQuestion {
  id: string
  domain: AbilityDimensionKey
  /** 该维度内第几题，从 1 开始 */
  index: number
  text: string
  /** 正向表述条目，计分时反向换算 */
  reverse: boolean
  /** 是否纳入 20 题快速版 */
  short: boolean
}

interface RawQuestion {
  text: string
  reverse?: boolean
  short?: boolean
}

const QUESTION_BANK: Record<AbilityDimensionKey, RawQuestion[]> = {
  communication: [
    { text: '能主动用词语或短句说出自己的需要。', reverse: true, short: true },
    { text: '听不懂日常指令，需要反复提示。', short: true },
    { text: '说话时词不达意，别人难以理解。' },
    { text: '能回答“谁、在哪里、做什么”这类简单问题。', reverse: true },
    { text: '很少主动发起对话或向别人提问。', short: true },
    { text: '能复述刚听过的小故事或事件经过。', reverse: true },
    { text: '与人交流时很少看对方，或只用动作回应。' },
    { text: '能把心里想的事按顺序讲清楚。', reverse: true },
    { text: '在集体活动中难以听懂规则和安排。' },
    { text: '发音不清或句子过短，影响别人理解。' },
  ],
  social: [
    { text: '见到熟悉的大人会主动打招呼。', reverse: true, short: true },
    { text: '和同伴游戏时不愿意轮流或等待。', short: true },
    { text: '能自然加入同伴正在进行的活动。', reverse: true },
    { text: '与同伴发生冲突时会推搡、喊叫或抢夺。' },
    { text: '能察觉到别人不高兴并调整自己的行为。', reverse: true, short: true },
    { text: '更愿意独自玩，很少主动找同伴。' },
    { text: '在小组活动中能听从共同规则。', reverse: true },
    { text: '不太理解轮流说话、开玩笑等社交信号。' },
    { text: '愿意把自己的东西分给别人。', reverse: true },
    { text: '与大人互动时过于黏人或刻意回避。' },
  ],
  attention: [
    { text: '做一件事时容易被周围声音或动静吸引走。', short: true },
    { text: '能安静坐住完成 5-10 分钟的任务。', reverse: true, short: true },
    { text: '经常动来动去、离开座位或摆弄物品。' },
    { text: '需要多次提醒才能开始任务。', short: true },
    { text: '做事有头无尾，常常做到一半就换别的。' },
    { text: '能按顺序完成包含 2-3 个步骤的任务。', reverse: true },
    { text: '听人说话时显得心不在焉。' },
    { text: '在等待轮到自己时很难坐住。' },
    { text: '经常丢三落四，找不到自己的物品。' },
    { text: '完成任务后能自己检查一遍。', reverse: true },
  ],
  emotion: [
    { text: '能用“开心、难过、生气、害怕”等词语说出感受。', reverse: true, short: true },
    { text: '遇到不顺心的事会长时间哭闹或发脾气。', short: true },
    { text: '情绪变化很快，让人难以预料。' },
    { text: '紧张或害怕时能寻求大人的安慰。', reverse: true, short: true },
    { text: '能说出别人为什么会难过或生气。', reverse: true },
    { text: '被拒绝或失败后很难平静下来。' },
    { text: '经常表现出紧张、担心或害怕。' },
    { text: '生气时会打人、摔东西或伤害自己。' },
    { text: '开心时能和别人分享自己的快乐。', reverse: true },
    { text: '情绪平复需要很久，影响接下来的活动。' },
  ],
  adaptation: [
    { text: '活动安排改变时会明显不安或抗拒。', short: true },
    { text: '到陌生地方需要很长时间才能放松。', short: true },
    { text: '能接受新的食物、衣物或物品。', reverse: true },
    { text: '人多、嘈杂的环境会让他难以忍受。' },
    { text: '与主要照顾者分开时反应强烈。' },
    { text: '从一项活动过渡到下一项时能顺利配合。', reverse: true },
    { text: '最近的睡眠或食欲有明显变化。' },
    { text: '对光线、声音、触碰等感觉特别敏感。' },
    { text: '愿意尝试没做过的新活动。', reverse: true },
    { text: '环境变化后需要很久才能回到日常状态。' },
  ],
  dailyLiving: [
    { text: '能自己完成穿衣、穿鞋等基本动作。', reverse: true, short: true },
    { text: '吃饭、洗漱需要反复催促。', short: true },
    { text: '能按顺序整理自己的书包和物品。', reverse: true },
    { text: '如厕、洗手等日常环节需要提醒。' },
    { text: '能独立完成简单的家务或值日任务。', reverse: true },
    { text: '对危险情境缺少警觉，例如跑向马路或碰热水。' },
    { text: '能管理自己的时间，按时完成日常安排。', reverse: true },
    { text: '外出时容易走散，或需要全程看护。' },
    { text: '会自己收拾玩过的玩具或使用过的物品。', reverse: true },
    { text: '日常作息不规律，影响白天的状态。' },
  ],
  cognition: [
    { text: '能理解并执行两步以上的指令。', reverse: true, short: true },
    { text: '分不清颜色、形状、大小等基础概念。', short: true },
    { text: '能按一个规则给物品分类或配对。', reverse: true },
    { text: '听完故事后能回答简单的问题。', reverse: true },
    { text: '遇到简单问题时会尝试想办法解决。', reverse: true },
    { text: '容易忘记刚教过的内容，需要反复练习。' },
    { text: '不理解“先做什么、再做什么”的顺序关系。' },
    { text: '能发现两样东西的相同和不同。', reverse: true },
    { text: '做事时能提前想好步骤。', reverse: true },
    { text: '学过的内容换一个场景就不会用。' },
  ],
  learning: [
    { text: '遇到喜欢的活动能持续投入较长时间。', reverse: true, short: true },
    { text: '遇到困难容易放弃，需要不断鼓励。', short: true },
    { text: '愿意尝试新的玩法或学习内容。', reverse: true },
    { text: '学习时必须依赖固定的一种方式，换方式就难以参与。' },
    { text: '被提醒后能自己调整学习方法。', reverse: true },
    { text: '对学习内容提不起兴趣，需要奖品或屏幕才愿意参与。' },
    { text: '会主动提问或对新鲜事物表现出好奇。', reverse: true },
    { text: '能模仿大人或同伴的动作和做法。', reverse: true },
    { text: '练习几次后能掌握新技能。', reverse: true },
    { text: '学习时需要大人全程陪同，难以独立完成。' },
  ],
}

export const PSYCH_QUESTIONS: PsychQuestion[] = ABILITY_DIMENSIONS.flatMap((dimension) =>
  (QUESTION_BANK[dimension.key] ?? []).map((item, index) => ({
    id: `${dimension.key}-${String(index + 1).padStart(2, '0')}`,
    domain: dimension.key,
    index: index + 1,
    text: item.text,
    reverse: item.reverse ?? false,
    short: item.short ?? false,
  })),
)

export const PSYCH_MODE_META: Record<
  PsychTestMode,
  { label: string; shortLabel: string; description: string; minutes: string; testerHint: string }
> = {
  quick: {
    label: '20 题 · 快速筛查',
    shortLabel: '20 题快速版',
    description: '每个能力领域抽取 2-3 个代表性条目，适合快速了解整体情况。',
    minutes: '约 3 分钟',
    testerHint: '开发自测推荐',
  },
  full: {
    label: '80 题 · 完整评估',
    shortLabel: '80 题完整版',
    description: '八个能力领域各 10 题，覆盖更细，适合建立完整参考记录。',
    minutes: '约 12 分钟',
    testerHint: '正式记录推荐',
  },
}

export function questionsForMode(mode: PsychTestMode): PsychQuestion[] {
  return mode === 'quick' ? PSYCH_QUESTIONS.filter((question) => question.short) : PSYCH_QUESTIONS
}

export function domainMeta(key: AbilityDimensionKey) {
  return ABILITY_DIMENSIONS.find((dimension) => dimension.key === key)!
}

export function optionScore(question: PsychQuestion, optionIndex: number): number {
  const base = PSYCH_OPTIONS[optionIndex]?.score ?? 0
  return question.reverse ? PSYCH_MAX_OPTION_SCORE - base : base
}

export function psychLevel(percent: number): PsychLevel {
  if (percent < 30) return 'low'
  if (percent < 50) return 'mild'
  if (percent < 70) return 'notable'
  return 'high'
}

export interface PsychAnswer {
  questionId: string
  optionIndex: number
  score: number
}

export interface PsychDomainScore {
  key: AbilityDimensionKey
  name: string
  shortName: string
  description: string
  raw: number
  max: number
  percent: number
  level: PsychLevel
  /** 换算为现有参考评分的 1-5 分（5 为表现稳定） */
  rating: number
}

export interface PsychSummary {
  headline: string
  overall: string
  focus: {
    key: AbilityDimensionKey
    title: string
    level: PsychLevel
    percent: number
    text: string
  }[]
  strengths: string
  actions: string[]
  combination: string | null
  disclaimer: string
  /** 出现伤害自己/他人或危险警觉相关作答时的安全提示 */
  safetyNote?: string
}

export interface PsychTestResult {
  id: string
  learnerId: string
  learnerName: string
  mode: PsychTestMode
  answers: PsychAnswer[]
  totalRaw: number
  totalMax: number
  totalPercent: number
  level: PsychLevel
  domains: PsychDomainScore[]
  summary: PsychSummary
  createdAt: string
  /** 已保存到学员参考评分时，记录对应 assessment id */
  savedAssessmentId?: string
}

const DOMAIN_ADVICE: Record<AbilityDimensionKey, string> = {
  communication:
    '把指令缩短为一步一句，先示范再请孩子复述；每天安排 5 分钟看图说话或生活情境对话。',
  social:
    '从两人轮流游戏开始，用计时器把“等待”变成看得见的步骤；每次合作后具体说出做得好的地方。',
  attention:
    '把任务拆成 5-8 分钟的小段，一次只给一个指令；学习区减少无关物品，完成后立即反馈。',
  emotion:
    '先帮孩子给情绪命名，再一起找“降温”的办法，例如深呼吸或去安静角；避免在情绪高峰讲道理。',
  adaptation:
    '变化前用图片或口头预告，保留一件熟悉的物品作为过渡；新环境先短时间停留，再逐步延长。',
  dailyLiving:
    '把穿衣、洗漱等流程做成步骤卡，固定在相同顺序；能独立完成的步骤及时撤掉提示。',
  cognition:
    '用实物和图片教概念，把“先……再……”拆成两步；同一内容换场景多练几次。',
  learning:
    '从孩子已经感兴趣的主题切入，把新任务和喜欢的活动配对；用具体表扬代替笼统的“真棒”。',
}

const LEVEL_OVERALL: Record<PsychLevel, string> = {
  low: '整体表现平稳，日常多数情境不需要额外支持。',
  mild: '整体处于轻度关注区间，少数情境需要更多提示和练习。',
  notable: '整体关注指数偏高，建议把训练重点放在下面列出的环节，并保持家园一致的观察记录。',
  high: '整体关注指数较高，多个环节近期都需要支持。建议先与班级老师对齐观察，再考虑进一步的专业评估。',
}

const LEVEL_HEADLINE: Record<PsychLevel, string> = {
  low: '整体表现平稳',
  mild: '轻度关注，个别环节需要支持',
  notable: '有明确的重点关注环节',
  high: '建议尽快安排进一步评估',
}

const DISCLAIMER =
  '本问卷条目按平台八维能力画像编写，参考常用儿童行为筛查量表的维度结构，不是标准化诊断量表；分数不能替代专业评估。如表现持续影响课堂、睡眠或同伴关系，建议咨询儿童保健或儿童心理专业人员。'

function combinationNote(percentOf: (key: AbilityDimensionKey) => number): string | null {
  if (percentOf('attention') >= 50 && percentOf('emotion') >= 50) {
    return '注意力与情绪相互牵动：先保证睡眠和活动节奏，把高难度任务放在孩子状态较好的时段，再逐步延长任务时间。'
  }
  if (percentOf('emotion') >= 50 && percentOf('social') >= 50) {
    return '情绪困扰可能正在影响同伴交往：优先创造小范围、可预测的社交机会，并教孩子用一句话表达“我需要帮忙”。'
  }
  if (percentOf('adaptation') >= 50 && percentOf('dailyLiving') >= 50) {
    return '环境变化与日常流程相互影响：尽量保持作息稳定，变动前提前预告，并把关键步骤做成可视化流程。'
  }
  if (percentOf('communication') >= 50 && percentOf('cognition') >= 50) {
    return '语言理解与认知指令可能相互叠加：一次只给一个信息，配合手势或图片，确认孩子听懂后再继续。'
  }
  if (percentOf('learning') >= 50) {
    return '学习参与度偏低时，先降低任务门槛，用短时高频的成功体验重建参与感，再逐步增加要求。'
  }
  return null
}

export function scorePsychTest(input: {
  learnerId: string
  learnerName: string
  mode: PsychTestMode
  /** questionId → optionIndex */
  answers: Record<string, number>
  createdAt?: string
}): PsychTestResult {
  const questions = questionsForMode(input.mode)
  const missing = questions.filter((question) => {
    const optionIndex = input.answers[question.id]
    return !Number.isInteger(optionIndex) || !PSYCH_OPTIONS[optionIndex]
  })
  if (missing.length > 0) {
    throw new Error(`还有 ${missing.length} 道题未作答，请完成全部题目后再提交。`)
  }

  const answers: PsychAnswer[] = questions.map((question) => ({
    questionId: question.id,
    optionIndex: input.answers[question.id],
    score: optionScore(question, input.answers[question.id]),
  }))

  const domains: PsychDomainScore[] = ABILITY_DIMENSIONS.map((meta) => {
    const domainQuestions = questions.filter((question) => question.domain === meta.key)
    const domainAnswers = answers.filter((answer) =>
      domainQuestions.some((question) => question.id === answer.questionId),
    )
    const max = domainQuestions.length * PSYCH_MAX_OPTION_SCORE
    const raw = domainAnswers.reduce((sum, answer) => sum + answer.score, 0)
    const percent = max > 0 ? Math.round((raw / max) * 100) : 0
    return {
      key: meta.key,
      name: meta.name,
      shortName: meta.shortName,
      description: meta.description,
      raw,
      max,
      percent,
      level: psychLevel(percent),
      rating: questionnaireRating(percent),
    }
  })

  const totalMax = questions.length * PSYCH_MAX_OPTION_SCORE
  const totalRaw = domains.reduce((sum, domain) => sum + domain.raw, 0)
  const totalPercent = totalMax > 0 ? Math.round((totalRaw / totalMax) * 100) : 0
  const level = psychLevel(totalPercent)

  const ordered = [...domains].sort((a, b) => b.percent - a.percent)
  const focusDomains = ordered.slice(0, 2)
  const weakest = ordered[ordered.length - 1]
  const percentOf = (key: AbilityDimensionKey) =>
    domains.find((domain) => domain.key === key)?.percent ?? 0

  const focus = focusDomains.map((domain) => ({
    key: domain.key,
    title: domain.name,
    level: domain.level,
    percent: domain.percent,
    text: `${PSYCH_LEVEL_META[domain.level].description}${DOMAIN_ADVICE[domain.key]}`,
  }))

  const strengths =
    weakest.percent < 40
      ? `相对优势：${weakest.name}（关注指数 ${weakest.percent}/100），可以从这里建立配合与训练动机。`
      : weakest.percent < 60
        ? `相对平稳：${weakest.name}（关注指数 ${weakest.percent}/100），可以从这里建立配合与训练动机。`
        : '本次没有明显低于其他领域的优势项，建议从孩子最愿意参与的活动开始建立配合。'

  const actions = [
    `本周先选 1 个重点领域（建议从“${focusDomains[0].shortName}”开始），设 2 条可观察的小目标。`,
    '训练前后各记录一次具体情境，4 周后用同一版本复测并对比变化。',
    '把本次结果同步给班级老师和主要照护者，尽量使用一致的提示方式。',
  ]
  if (level === 'high') {
    actions.push('若相关表现已持续超过 3 个月，建议预约儿童保健科或儿童心理专业人员做进一步评估。')
  }

  const combination = combinationNote(percentOf)
  const modeMeta = PSYCH_MODE_META[input.mode]
  const safetyConcern = answers.some(
    (answer) =>
      (answer.questionId === 'emotion-08' || answer.questionId === 'dailyLiving-06') &&
      answer.score >= 2,
  )
  const safetyNote = safetyConcern
    ? '问卷中有涉及伤害自己或他人、或危险警觉不足的作答。请先确保孩子和周围人的安全，并尽快联系儿童保健科或儿童心理专业人员做进一步评估。'
    : undefined

  return {
    id: `psych-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    learnerId: input.learnerId,
    learnerName: input.learnerName,
    mode: input.mode,
    answers,
    totalRaw,
    totalMax,
    totalPercent,
    level,
    domains,
    summary: {
      headline: LEVEL_HEADLINE[level],
      overall: `本次问卷（${modeMeta.shortLabel}）共 ${questions.length} 题，总得分 ${totalRaw}/${totalMax}，关注指数 ${totalPercent}/100。${LEVEL_OVERALL[level]}`,
      focus,
      strengths,
      actions,
      combination,
      disclaimer: DISCLAIMER,
      safetyNote,
    },
    createdAt: input.createdAt ?? new Date().toISOString(),
  }
}

/** 把问卷关注指数换算成现有参考评分（1-5，5 为表现稳定） */
export function ratingsFromResult(
  result: PsychTestResult,
): Record<AbilityDimensionKey, number> {
  const ratings = {} as Record<AbilityDimensionKey, number>
  for (const domain of result.domains) ratings[domain.key] = domain.rating
  return ratings
}

/** 转为 assessments.save 需要的八维评分结构；问卷未测到的维度不会出现。 */
export function scoresFromResult(result: PsychTestResult): AbilityScores {
  const ratings = ratingsFromResult(result)
  const scores = {} as AbilityScores
  for (const key of LEGACY_DIMENSION_KEYS) {
    const score = ratings[key]
    if (!isRecordedScore(score)) throw new Error('问卷缺少维度评分，请重新作答。')
    scores[key] = {
      score,
      description: '',
      strengths: '',
      concerns: '',
      observation: '',
    }
  }
  return scores
}

export function resultNote(result: PsychTestResult): string {
  const modeMeta = PSYCH_MODE_META[result.mode]
  const focus = [...result.domains]
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 2)
    .map((domain) => domain.shortName)
    .join('、')
  return `心理与能力参考问卷（${modeMeta.shortLabel}）｜关注指数 ${result.totalPercent}/100｜总得分 ${result.totalRaw}/${result.totalMax}｜重点关注：${focus}`
}
