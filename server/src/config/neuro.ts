/**
 * 神经功能评估与训练方案（近红外 / 脑机接口）的共享领域定义。
 * 这里只描述“机构报告长什么样”和展示/标准化规则，不涉及任何临床评分映射；
 * 未来接入评分时，评分适配器只读取 NeuroFindingDraft，不反向依赖报告排版。
 */

export const NEURO_MODALITIES = ['fnirs', 'bci'] as const
export type NeuroModality = (typeof NEURO_MODALITIES)[number]

export const NEURO_RECORD_STATUSES = ['draft', 'active', 'void'] as const
export type NeuroRecordStatus = (typeof NEURO_RECORD_STATUSES)[number]

export const NEURO_GRADES = ['normal', 'mild', 'moderate', 'severe', 'unknown'] as const
export type NeuroGrade = (typeof NEURO_GRADES)[number]

export const NEURO_PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const
export type NeuroPriority = (typeof NEURO_PRIORITIES)[number]

export const NEURO_VALUE_TYPES = ['grade', 'number', 'text'] as const
export type NeuroValueType = (typeof NEURO_VALUE_TYPES)[number]

export const FNIRS_TEMPLATE_KEY = 'fnirs-eval-plan-v1'
export const BCI_TEMPLATE_KEY = 'bci-training-record-v1'
export const NEURO_TEMPLATE_VERSION = 1

export const NEURO_MODALITY_LABELS: Record<NeuroModality, string> = {
  fnirs: '近红外评估',
  bci: '脑机接口训练',
}

export const NEURO_MODALITY_SHORT_LABELS: Record<NeuroModality, string> = {
  fnirs: '近红外',
  bci: '脑机接口',
}

export const NEURO_RECORD_STATUS_LABELS: Record<NeuroRecordStatus, string> = {
  draft: '草稿',
  active: '已生效',
  void: '已作废',
}

export const NEURO_GRADE_LABELS: Record<NeuroGrade, string> = {
  normal: '正常',
  mild: '轻度缺陷',
  moderate: '中度缺陷',
  severe: '重度缺陷',
  unknown: '未评估',
}

/** 缺陷分级示意图使用的等级序号；normal 靠圆心，severe 靠外。 */
export const NEURO_GRADE_RANK: Record<NeuroGrade, number | null> = {
  normal: 0,
  mild: 1,
  moderate: 2,
  severe: 3,
  unknown: null,
}

export const NEURO_PRIORITY_LABELS: Record<NeuroPriority, string> = {
  P1: 'P1 最高',
  P2: 'P2 高',
  P3: 'P3 中',
  P4: 'P4 维持',
}

export interface NeuroFindingDefinitionSeed {
  key: string
  modality: NeuroModality
  label: string
  valueType: NeuroValueType
  groupLabel: string
  sortOrder: number
}

/**
 * 一期内置的指标目录。稳定键是未来评分规则引用指标的唯一边界；
 * 自定义评估项会落成 fnirs.custom.* / bci.custom.*，在建立映射前不参与评分。
 */
export const NEURO_FINDING_SEEDS: NeuroFindingDefinitionSeed[] = [
  { key: 'fnirs.binding.actionPerception', modality: 'fnirs', label: '动作-知觉绑定（MNS）', valueType: 'grade', groupLabel: 'ASD 绑定维度', sortOrder: 10 },
  { key: 'fnirs.binding.social', modality: 'fnirs', label: '社会绑定', valueType: 'grade', groupLabel: 'ASD 绑定维度', sortOrder: 20 },
  { key: 'fnirs.binding.visualFeature', modality: 'fnirs', label: '视觉特征绑定', valueType: 'grade', groupLabel: 'ASD 绑定维度', sortOrder: 30 },
  { key: 'fnirs.binding.audiovisual', modality: 'fnirs', label: '视听跨模态绑定', valueType: 'grade', groupLabel: 'ASD 绑定维度', sortOrder: 40 },
  { key: 'fnirs.binding.globalNetwork', modality: 'fnirs', label: '全局网络整合', valueType: 'grade', groupLabel: 'ASD 绑定维度', sortOrder: 50 },
  { key: 'fnirs.paradigm.nBack', modality: 'fnirs', label: 'n-back 工作记忆', valueType: 'grade', groupLabel: 'ADHD 评估范式', sortOrder: 110 },
  { key: 'fnirs.paradigm.stroop', modality: 'fnirs', label: 'Stroop 冲突', valueType: 'grade', groupLabel: 'ADHD 评估范式', sortOrder: 120 },
  { key: 'fnirs.paradigm.restingNetwork', modality: 'fnirs', label: '静息态网络整合', valueType: 'grade', groupLabel: 'ADHD 评估范式', sortOrder: 130 },
  { key: 'fnirs.paradigm.delayedReward', modality: 'fnirs', label: '延迟奖赏冲动', valueType: 'grade', groupLabel: 'ADHD 评估范式', sortOrder: 140 },
  { key: 'fnirs.paradigm.visualSearch', modality: 'fnirs', label: '视觉搜索空间注意', valueType: 'grade', groupLabel: 'ADHD 评估范式', sortOrder: 150 },
  { key: 'fnirs.paradigm.cpt', modality: 'fnirs', label: 'CPT 持续注意', valueType: 'grade', groupLabel: 'ADHD 评估范式', sortOrder: 160 },
  { key: 'fnirs.paradigm.goNoGo', modality: 'fnirs', label: 'Go/NoGo 反应抑制', valueType: 'grade', groupLabel: 'ADHD 评估范式', sortOrder: 170 },
]

export const NEURO_TEMPLATES: Record<
  NeuroModality,
  { key: string; version: number; defaultTitle: string; description: string }
> = {
  fnirs: {
    key: FNIRS_TEMPLATE_KEY,
    version: NEURO_TEMPLATE_VERSION,
    defaultTitle: '近红外神经功能评估与个性化训练方案',
    description: '根据机构出具的近红外评估与训练方案报告录入，包含评估摘要、训练模块、fNIRS-NFT、课程与复评计划。',
  },
  bci: {
    key: BCI_TEMPLATE_KEY,
    version: NEURO_TEMPLATE_VERSION,
    defaultTitle: '脑机接口训练记录',
    description: '根据机构出具的脑机接口训练报告或阶段记录录入；通用指标表可适配不同设备与范式。',
  },
}

/* --------------------------- 近红外报告内容 --------------------------- */

export interface NeuroScaleEntry {
  name: string
  value: string
  unit: string
  note: string
}

export interface NeuroEvaluationItem {
  /** 稳定指标键；自定义项在服务端生成 custom 键 */
  findingKey: string
  label: string
  grade: NeuroGrade
  group: string
  note: string
}

export interface NeuroTrainingModule {
  name: string
  paradigm: string
  grade: NeuroGrade
  priority: NeuroPriority
  included: boolean
  frequency: string
  startLevel: string
  targets: string[]
  abnormalities: string[]
  goals: {
    short: string
    mid: string
    long: string
  }
  startTask: string
  progression: string[]
  supportLevel: string
  peerStrategy: string
  durationNote: string
  note: string
}

export interface NeuroNftPlan {
  included: boolean
  note: string
  targets: Array<{ target: string; brainRegion: string; rationale: string }>
  sessionDuration: string
  frequency: string
  cycle: string
  feedbackForm: string
  monitoringIndicators: string[]
  reassessmentNote: string
}

export interface NeuroScheduleRow {
  timeSlot: string
  /** 固定 5 列：周一至周五 */
  days: string[]
}

export interface NeuroSchedule {
  rows: NeuroScheduleRow[]
  note: string
}

export interface NeuroFamilyGuidance {
  suggestions: string[]
  frequencyNote: string
}

export interface NeuroFollowUp {
  timepoint: string
  items: string[]
  note: string
}

export interface NeuroEfficacy {
  indicators: string[]
  criteria: Array<{ level: string; criteria: string }>
}

export interface NeuroNotes {
  disclaimer: string
  remark: string
  signerName: string
  signedDate: string
}

export interface FnirsReportContent {
  kind: 'fnirs'
  schemaVersion: 1
  snapshot: {
    childName: string
    age: string
    sex: string
    diagnosis: string
    severity: string
    subtype: string
    handedness: string
    medication: string
    comorbidityCount: string
    cooperation: string
    dataQuality: string
    scales: NeuroScaleEntry[]
    symptoms: string[]
  }
  evaluation: {
    items: NeuroEvaluationItem[]
    summary: string
  }
  modules: NeuroTrainingModule[]
  nftPlan: NeuroNftPlan
  schedule: NeuroSchedule
  family: NeuroFamilyGuidance
  followUps: NeuroFollowUp[]
  efficacy: NeuroEfficacy
  notes: NeuroNotes
}

/* -------------------------- 脑机接口记录内容 -------------------------- */

export interface BciMetricEntry {
  findingKey: string
  name: string
  valueType: 'number' | 'text'
  value: string
  unit: string
  note: string
}

export interface BciRecordContent {
  kind: 'bci'
  schemaVersion: 1
  snapshot: {
    childName: string
    cooperation: string
    dataQuality: string
  }
  training: {
    paradigm: string
    target: string
    duration: string
    frequency: string
    completion: string
    conclusion: string
  }
  metrics: BciMetricEntry[]
  notes: NeuroNotes & { adverseEvents: string }
}

export type NeuroRecordContent = FnirsReportContent | BciRecordContent

export const NEURO_SCHEDULE_DAYS = ['周一', '周二', '周三', '周四', '周五'] as const

export function createEmptyNeuroNotes(): NeuroNotes {
  return { disclaimer: '', remark: '', signerName: '', signedDate: '' }
}

export function createEmptyFnirsContent(): FnirsReportContent {
  return {
    kind: 'fnirs',
    schemaVersion: 1,
    snapshot: {
      childName: '',
      age: '',
      sex: '',
      diagnosis: '',
      severity: '',
      subtype: '',
      handedness: '',
      medication: '',
      comorbidityCount: '',
      cooperation: '',
      dataQuality: '',
      scales: [],
      symptoms: [],
    },
    evaluation: { items: [], summary: '' },
    modules: [],
    nftPlan: {
      included: false,
      note: '',
      targets: [],
      sessionDuration: '',
      frequency: '',
      cycle: '',
      feedbackForm: '',
      monitoringIndicators: [],
      reassessmentNote: '',
    },
    schedule: { rows: [], note: '' },
    family: { suggestions: [], frequencyNote: '' },
    followUps: [],
    efficacy: { indicators: [], criteria: [] },
    notes: createEmptyNeuroNotes(),
  }
}

export function createEmptyBciContent(): BciRecordContent {
  return {
    kind: 'bci',
    schemaVersion: 1,
    snapshot: { childName: '', cooperation: '', dataQuality: '' },
    training: { paradigm: '', target: '', duration: '', frequency: '', completion: '', conclusion: '' },
    metrics: [],
    notes: { ...createEmptyNeuroNotes(), adverseEvents: '' },
  }
}

export function createEmptyNeuroContent(modality: NeuroModality): NeuroRecordContent {
  return modality === 'fnirs' ? createEmptyFnirsContent() : createEmptyBciContent()
}

export function defaultNeuroTitle(modality: NeuroModality): string {
  return NEURO_TEMPLATES[modality].defaultTitle
}

/** 发布生效前至少要有可展示内容；草稿不校验这一条。 */
export function hasNeuroDisplayContent(modality: NeuroModality, content: NeuroRecordContent): boolean {
  if (modality === 'fnirs' && content.kind === 'fnirs') {
    return (
      content.evaluation.items.some((item) => item.label.trim())
      || Boolean(content.evaluation.summary.trim())
      || content.modules.some((item) => item.name.trim())
      || content.snapshot.scales.some((item) => item.name.trim())
    )
  }
  if (modality === 'bci' && content.kind === 'bci') {
    return (
      content.metrics.some((item) => item.name.trim())
      || Object.values(content.training).some((value) => value.trim())
      || Boolean(content.notes.remark.trim() || content.notes.adverseEvents.trim())
    )
  }
  return false
}

export function buildNeuroSummary(modality: NeuroModality, content: NeuroRecordContent): string {
  if (modality === 'fnirs' && content.kind === 'fnirs') {
    const parts: string[] = []
    const diagnosis = content.snapshot.diagnosis.trim()
    if (diagnosis) parts.push(diagnosis)
    if (content.snapshot.severity.trim() && !diagnosis.includes(content.snapshot.severity.trim())) {
      parts.push(content.snapshot.severity.trim())
    }
    if (!parts.length) parts.push('近红外神经功能评估')
    const includedModules = content.modules.filter((item) => item.included).length
    if (includedModules > 0) parts.push(`纳入 ${includedModules} 个训练模块`)
    else if (content.evaluation.items.length > 0) parts.push(`${content.evaluation.items.length} 项神经功能评估`)
    return parts.join(' · ').slice(0, 160)
  }
  if (modality === 'bci' && content.kind === 'bci') {
    const parts: string[] = []
    if (content.training.paradigm.trim()) parts.push(content.training.paradigm.trim())
    else if (content.training.target.trim()) parts.push(content.training.target.trim())
    else parts.push('脑机接口训练')
    if (content.training.duration.trim()) parts.push(content.training.duration.trim())
    if (content.training.completion.trim()) parts.push(content.training.completion.trim())
    if (parts.length === 1 && content.training.conclusion.trim()) parts.push(content.training.conclusion.trim())
    return parts.join(' · ').slice(0, 160)
  }
  return ''
}

export interface NeuroFindingDraft {
  findingKey: string
  label: string
  valueType: NeuroValueType
  grade?: NeuroGrade
  numericValue?: number
  textValue?: string
  unit: string
  rawText: string
  sortOrder: number
}

export function isNeuroCustomKey(key: string): boolean {
  return /(^|\.)custom\./.test(key)
}

/**
 * 规范化报告内容：补齐自定义发现项键，并校验数值型脑机接口指标。
 * 生成键的方式由调用方注入，前后端/测试可使用各自的无依赖实现。
 */
export function normalizeNeuroContentWithKeys(
  content: NeuroRecordContent,
  createKey: (modality: NeuroModality) => string,
): NeuroRecordContent {
  const next = structuredClone(content)
  if (next.kind === 'fnirs') {
    next.evaluation.items = next.evaluation.items.map((item) => ({
      ...item,
      findingKey: item.findingKey.trim() || createKey('fnirs'),
    }))
    return next
  }
  next.metrics = next.metrics.map((item) => {
    const findingKey = item.findingKey.trim() || createKey('bci')
    if (item.valueType === 'number' && item.value.trim() && !Number.isFinite(Number(item.value))) {
      throw new Error(`指标「${item.name}」的数值格式不正确，请输入数字或改为文本指标`)
    }
    return { ...item, findingKey }
  })
  return next
}

/**
 * 从报告内容抽取标准化发现项。只抽取评估/指标结果，不抽取训练目标、课表等方案内容。
 * 自定义指标的公开展示仍保留在 content 中，发现项键为 custom.*，等待未来建立评分映射。
 */
export function extractNeuroFindings(content: NeuroRecordContent): NeuroFindingDraft[] {
  if (content.kind === 'fnirs') {
    return content.evaluation.items
      .filter((item) => item.label.trim())
      .map((item, index) => ({
        findingKey: item.findingKey.trim(),
        label: item.label.trim(),
        valueType: 'grade' as const,
        grade: item.grade,
        unit: '',
        rawText: `${item.label.trim()}：${NEURO_GRADE_LABELS[item.grade]}`,
        sortOrder: index,
      }))
  }
  return content.metrics
    .filter((item) => item.name.trim())
    .map((item, index) => {
      const numeric = item.valueType === 'number' ? Number(item.value) : Number.NaN
      // Number('') 会得到 0，空结果不能当作数值 0 进入发现项
      const isNumber = item.valueType === 'number' && item.value.trim() !== '' && Number.isFinite(numeric)
      return {
        findingKey: item.findingKey.trim(),
        label: item.name.trim(),
        valueType: item.valueType,
        ...(isNumber ? { numericValue: numeric } : { textValue: item.value.trim() }),
        unit: item.unit.trim(),
        rawText: `${item.name.trim()}：${item.value.trim()}${item.unit.trim() ? ` ${item.unit.trim()}` : ''}`,
        sortOrder: index,
      }
    })
}
