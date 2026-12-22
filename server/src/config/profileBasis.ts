/** 前后端共用的构念、可记录行为与来源。说明见 docs/ability-profile-research-basis.md。 */
export const PROFILE_BASIS_VERSION = 'research-v1'
export const SAMPLE_SCORING_VERSION = 'sample-rating-v1'

/** WHO ICF 2026-01 是截至 2026-12-02 的最新正式发布版。 */
const ICF = 'https://icd.who.int/browse/2026-01/icf/zh'

export const PROFILE_BASIS = {
  communication: {
    name: '功能性语言与沟通', shortName: '语言沟通',
    reference: 'WHO ICF 2026：d310–d360',
    sources: [{ label: 'WHO ICF 2026 d310–d360', url: `${ICF}#1828012543` }],
    description: '在具体情境中理解他人的信息，或通过口语、书面、手势、手语或辅助沟通表达信息、参与对话。',
    observations: {
      message: '明确表达请求、选择或信息',
      conversation: '对有记录的沟通信息作出相关回应',
      writtenMessage: '根据可辨认的自主书面信息核对表达的意思和必要内容（WHO ICF d345）',
    },
    boundary: '应有明确的信息、表达内容或对话轮次。转写文本无法评估音色、发音和音量。',
  },
  social: {
    name: '人际互动', shortName: '社交互动',
    reference: 'WHO ICF 2026：d710、d720',
    sources: [
      { label: 'WHO ICF 2026 d710', url: `${ICF}#1936511680` },
      { label: 'd720', url: `${ICF}#1565443803` },
    ],
    description: '与他人交往时发起、回应或维持双向互动，包括根据对方的回应调整自己的行为。',
    observations: { reciprocity: '记录互动对象、发起行为与对方可见的回应或配合' },
    boundary: '单人独白、眼神接触与虚拟角色点击不足以说明人际互动。',
  },
  attention: {
    name: '注意定向与任务聚焦', shortName: '注意力',
    reference: 'WHO ICF 2026：b140、d160；Rueda 等（2004）',
    sources: [
      { label: 'WHO ICF 2026 b140', url: `${ICF}#1709276036` },
      { label: 'd160', url: `${ICF}#194413877` },
      { label: 'Rueda 等（2004）', url: 'https://pubmed.ncbi.nlm.nih.gov/15093142/' },
    ],
    description: '在具体任务中将注意指向与目标有关的信息、保持聚焦，或在受到干扰后重新关注目标。',
    observations: { orienting: '记录任务目标或干扰，以及可见的定向、脱离或回到目标的行为' },
    boundary: '单帧视线、静态手写、完成速度与停留时长不足以说明注意表现。',
  },
  emotion: {
    name: '情绪理解与表达', shortName: '情绪理解与表达',
    reference: 'Pons、Harris 与 de Rosnay（2004）；Denham（1986）',
    sources: [
      { label: 'Pons、Harris 与 de Rosnay（2004）', url: 'https://doi.org/10.1080/17405620344000022' },
      { label: 'Denham（1986）', url: 'https://doi.org/10.2307/1130651' },
    ],
    description: '在具体情境中根据线索识别情绪、说明情绪可能产生的原因，或向他人表达自己的感受。',
    observations: { emotionResponse: '记录学员对情境中情绪的识别、解释或明确自我表达' },
    boundary: '表情、音量、哭泣、退出或沉默本身不足以判定内在情绪或情绪调节。',
  },
  adaptation: {
    name: '日常活动过渡与环境变化', shortName: '环境适应',
    reference: 'WHO ICF 2026：d2304',
    sources: [{ label: 'WHO ICF 2026 d2304', url: `${ICF}#1205445822` }],
    description: '当日程、场地或活动发生变化时，如何从原有活动过渡到新的活动，以及过渡时用到的支持。',
    observations: { transition: '记录实际变化、学员过渡行为及已提供的支持' },
    boundary: '须有明确变化事件。普通步骤切换及陌生场景的单帧不足以评分。',
  },
  dailyLiving: {
    name: '日常自理活动', shortName: '生活技能',
    reference: 'WHO ICF 2026：d510、d520、d540、d550',
    sources: [
      { label: 'WHO ICF 2026 d510', url: `${ICF}#1882548282` },
      { label: 'd520', url: `${ICF}#262798167` },
      { label: 'd540', url: `${ICF}#1860600370` },
      { label: 'd550', url: `${ICF}#1328675264` },
    ],
    description: '在实际洗漱、穿衣或进食等日常自理活动中的表现，包括能完成哪些步骤、需要哪些支持。',
    observations: { selfCare: '记录具体自理活动、执行步骤与所需支持' },
    boundary: '复述流程、模拟点击与无关任务的完成顺序不足以说明实际自理表现。',
  },
  cognition: {
    name: '概念应用与问题解决', shortName: '概念与解题',
    reference: 'WHO ICF 2026：d137、d175',
    sources: [
      { label: 'WHO ICF 2026 d137', url: `${ICF}#2039726067` },
      { label: 'd175', url: `${ICF}#126518990` },
    ],
    description: '在具体任务中运用大小、形状、数量等概念进行分类或匹配，或为具体问题选择并尝试解决办法。',
    observations: { problemSolving: '记录题目要求、所选策略或答案，以及可核对的结果' },
    boundary: '语言理解归语言沟通，规则切换归执行功能。字迹或反应速度不足以推断智力。',
  },
  learning: {
    name: '学习活动参与', shortName: '学习参与',
    reference: 'Fredricks、Blumenfeld 与 Paris（2004）；Symonds 等（2025）',
    sources: [
      { label: 'Fredricks、Blumenfeld 与 Paris（2004）', url: 'https://doi.org/10.3102/00346543074001059' },
      { label: 'Symonds 等（2025）', url: 'https://discovery.ucl.ac.uk/id/eprint/10206445/' },
    ],
    description: '学员在具体学习活动中的可观察参与行为，例如开始活动、尝试任务、持续参与或完成部分或全部任务。',
    observations: { participation: '记录明确的学习活动及可核对的参与、尝试或完成行为，包括依据目标、范例或成品结构可核对的书写完成情况' },
    boundary: '仅采用行为参与。静态成品只可评价可核对的作答和完成情况。单次偏好、完成速度和材料种类不足以判断动机、兴趣或固定学习风格。',
  },
  motorCoordination: {
    name: '动作协调与平衡', shortName: '运动协调',
    reference: 'Henderson 与 Barnett（2023，Movement ABC-3）',
    sources: [{ label: 'Henderson 与 Barnett（2023，Movement ABC-3）', url: 'https://www.pearsonassessments.com/en-us/Store/Professional-Assessments/Motor-Sensory/Movement-Assessment-Battery-for-Children%2C-Third-Edition/p/P100051002' }],
    description: '在手部精细操作、瞄准投掷或接物，以及站立或移动时保持平衡等任务中的动作协调表现。',
    observations: { movement: '记录可见的手部操作、投接或平衡任务及动作结果' },
    boundary: '须可见动作过程。静态成品仅可记录痕迹，不能反推握笔、运笔、肌力或整体协调。',
  },
  sensoryPerception: {
    name: '感觉刺激反应', shortName: '感觉反应',
    reference: 'Dunn（1997）；Sensory Profile 2（2014）',
    sources: [
      { label: 'Dunn（1997）', url: 'https://eric.ed.gov/?id=EJ546008' },
      { label: 'Sensory Profile 2（2014）', url: 'https://www.pearsonassessments.com/en-us/Store/Professional-Assessments/Motor-Sensory/Sensory-Profile-2/p/100000822' },
    ],
    description: '学员在具体情境中接触可辨认的声音、光线、触碰或身体移动等刺激时，表现出的可观察反应。',
    observations: { stimulusResponse: '记录明确的刺激、前后行为与环境或支持条件' },
    boundary: '刺激不可辨识时跳过。捂耳或重复动作不足以确定感觉阈值、感觉类型或障碍。',
  },
  executiveFunction: {
    name: '执行功能任务表现', shortName: '执行功能',
    reference: 'Diamond（2013、2020）；Lehto 等（2003）',
    sources: [
      { label: 'Diamond（2013）', url: 'https://doi.org/10.1146/annurev-psych-113011-143750' },
      { label: 'Diamond（2020）', url: 'https://pubmed.ncbi.nlm.nih.gov/32958176/' },
      { label: 'Lehto 等（2003）', url: 'https://doi.org/10.1348/026151003321164627' },
    ],
    description: '在有明确规则的任务中，记住或更新当前要求、按要求暂缓原本容易作出的反应，或在规则改变后切换做法的表现。',
    observations: { executiveTask: '记录明确的抑制、规则更新或切换要求与实际反应' },
    boundary: '普通顺序、用时、错误总数和提示次数不足以单独判断执行功能。',
  },
  peerPlay: {
    name: '同伴共同游戏', shortName: '同伴游戏',
    reference: 'Fantuzzo 等（1995，PIPPS）；Leung（2014）',
    sources: [
      { label: 'Fantuzzo 等（1995，PIPPS）', url: 'https://doi.org/10.1016/0885-2006(95)90028-4' },
      { label: 'Leung（2014）', url: 'https://doi.org/10.1080/03004430.2013.773990' },
    ],
    description: '与同伴一起游戏时的互动表现，例如加入共同活动、轮流、共享材料或协商玩法。',
    observations: { jointPlay: '记录在场同伴、共同游戏及可见的加入、轮流或协商' },
    boundary: '单人活动、成人提示、虚拟角色和无明确伙伴的片段不足以说明同伴游戏。',
  },
} satisfies Record<string, {
  name: string
  shortName: string
  reference: string
  sources: readonly { label: string; url: string }[]
  description: string
  observations: Record<string, string>
  boundary: string
}>

export type ProfileBasisKey = keyof typeof PROFILE_BASIS

export const PROFILE_BASIS_KEYS = Object.keys(PROFILE_BASIS) as ProfileBasisKey[]

export const HANDWRITING_SUPPORT = {
  notCompleted: { label: '提供支持后仍未完成' },
  partial: { label: '持续支持下部分完成' },
  prompted: { label: '在明确支持下完成' },
  briefPrompt: { label: '在少量支持下完成' },
  independent: { label: '独立完成' },
} as const

export interface HandwritingContext {
  task: string
  support?: keyof typeof HANDWRITING_SUPPORT
}

export const PROFILE_SCORING_RULE = '1＝有明确尝试机会且提供支持后仍未完成目标行为，2＝在持续支持下完成部分，3＝在明确支持下完成，4＝少量支持下完成，5＝在清楚记录的机会中独立完成。无法核对目标、机会、行为或支持情况时省略该维度。'

export const SAMPLE_SCORING_ANCHORS = {
  observedOutcome: [
    '可见明确尝试，目标要求均未达到',
    '达到少量要求，主要目标仍未达到',
    '达到部分要求，仍有明显遗漏或偏差',
    '达到大部分要求，仅有少量遗漏或偏差',
    '达到全部可核对的要求',
  ],
  recordedSupport: Object.values(HANDWRITING_SUPPORT).map(({ label }) => label),
} as const

export function profileObservationText(key: ProfileBasisKey, fact: string): string {
  return `本次观察：${fact.trim()}　观察依据：${PROFILE_BASIS[key].reference}。`
}

export function isProfileObservation(key: ProfileBasisKey, code: unknown): boolean {
  return typeof code === 'string' && Object.hasOwn(PROFILE_BASIS[key].observations, code)
}

export const INTERACTION_OBSERVATION_DIMENSIONS = {
  明确表达或回应: 'communication',
  双向人际互动: 'social',
  目标定向或干扰后回到任务: 'attention',
  情绪识别或明确表达: 'emotion',
  实际日程或环境变化: 'adaptation',
  实际自理步骤: 'dailyLiving',
  概念应用或问题解决: 'cognition',
  学习活动参与: 'learning',
  可见动作过程: 'motorCoordination',
  明确感觉刺激及反应: 'sensoryPerception',
  明确执行功能任务: 'executiveFunction',
  在场同伴共同游戏: 'peerPlay',
} as const satisfies Record<string, ProfileBasisKey>

export function interactionProfileDimension(key: string, code: unknown): ProfileBasisKey | undefined {
  if (!Object.hasOwn(INTERACTION_OBSERVATION_DIMENSIONS, key)) return undefined
  const dimension = INTERACTION_OBSERVATION_DIMENSIONS[key as keyof typeof INTERACTION_OBSERVATION_DIMENSIONS]
  return isProfileObservation(dimension, code) ? dimension : undefined
}

export function isRecordedScore(value: unknown): value is number {
  return typeof value === 'number' && value >= 1 && value <= 5
}

export function questionnaireRating(percent: number): number {
  return Math.max(1, Math.min(5, Math.round(5 - (percent / 100) * 4)))
}

export function isCurrentProfileEvidence(row: {
  source: string
  score: number
  confidence: number
  generatedBy: string
  features: unknown
  sampleId?: string | null
  summary?: string
}): boolean {
  if (!isRecordedScore(row.score) || !(row.confidence > 0 && row.confidence <= 1)) return false
  if (!row.features || typeof row.features !== 'object' || Array.isArray(row.features)) return false
  const features = row.features as Record<string, unknown>
  if (row.source === 'questionnaire') {
    const { resultId, mode, percent } = features
    return (row.generatedBy === 'api' || row.generatedBy === 'mock') &&
      typeof resultId === 'string' && Boolean(resultId.trim()) &&
      (mode === 'quick' || mode === 'full') &&
      typeof percent === 'number' && percent >= 0 && percent <= 100 &&
      row.score === questionnaireRating(percent)
  }
  return features.profileBasisVersion === PROFILE_BASIS_VERSION &&
    Boolean(row.summary?.trim()) &&
    ((row.generatedBy === 'api' && Boolean(row.sampleId)) ||
      (row.source === 'interaction' && (row.generatedBy === 'api' || row.generatedBy === 'device')))
}
