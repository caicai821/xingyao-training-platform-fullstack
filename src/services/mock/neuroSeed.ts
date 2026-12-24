import {
  createEmptyBciContent,
  createEmptyFnirsContent,
  extractNeuroFindings,
  NEURO_FINDING_SEEDS,
  NEURO_TEMPLATES,
  type NeuroRecordContent,
} from '../../../server/src/config/neuro'
import type { NeuroFinding, NeuroRecord } from '@/types'

function dateAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function isoDaysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(10, 30, 0, 0)
  return date.toISOString()
}

function findingsFor(
  recordId: string,
  content: NeuroRecordContent,
  mappedKeys: Set<string>,
): NeuroFinding[] {
  return extractNeuroFindings(content).map((draft, index) => ({
    id: `${recordId}_finding_${index + 1}`,
    findingKey: draft.findingKey,
    label: draft.label,
    valueType: draft.valueType,
    grade: draft.grade,
    numericValue: draft.numericValue,
    textValue: draft.textValue,
    unit: draft.unit,
    rawText: draft.rawText,
    sortOrder: draft.sortOrder,
    mapped: mappedKeys.has(draft.findingKey),
  }))
}

const MAPPED_KEYS = new Set(NEURO_FINDING_SEEDS.map((item) => item.key))

function fnirsSeed(): NeuroRecord {
  const content = createEmptyFnirsContent()
  content.snapshot = {
    ...content.snapshot,
    childName: '林小满',
    age: '7岁',
    sex: '男',
    diagnosis: '中度ASD',
    severity: '中度',
    handedness: '右利手',
    cooperation: '好',
    dataQuality: '优',
    scales: [
      { name: 'CARS', value: '31', unit: '分', note: '机构评估记录' },
      { name: 'ADOS 社交分', value: '19', unit: '', note: '机构评估记录' },
    ],
    symptoms: ['模仿困难', '情绪识别较弱', '重复性行为', '语言表达迟缓', '社交回避'],
  }
  content.evaluation.items = [
    { findingKey: 'fnirs.binding.actionPerception', label: '动作-知觉绑定（MNS）', grade: 'moderate', group: 'ASD 绑定维度', note: '' },
    { findingKey: 'fnirs.binding.social', label: '社会绑定', grade: 'moderate', group: 'ASD 绑定维度', note: '' },
    { findingKey: 'fnirs.binding.visualFeature', label: '视觉特征绑定', grade: 'mild', group: 'ASD 绑定维度', note: '' },
    { findingKey: 'fnirs.binding.audiovisual', label: '视听跨模态绑定', grade: 'mild', group: 'ASD 绑定维度', note: '' },
    { findingKey: 'fnirs.binding.globalNetwork', label: '全局网络整合', grade: 'mild', group: 'ASD 绑定维度', note: '' },
  ]
  content.evaluation.summary = '中度缺陷：动作-知觉绑定（MNS）、社会绑定；轻度缺陷：视觉特征绑定、视听跨模态绑定、全局网络整合。'
  content.modules = [
    {
      name: '动作-知觉绑定（MNS）',
      paradigm: '物体操作模仿',
      grade: 'moderate',
      priority: 'P2',
      included: true,
      frequency: '2次/周',
      startLevel: 'Level 2',
      targets: ['IFG(BA44)', 'IPL(BA40)'],
      abnormalities: ['IFG(BA44/45) 激活轻度减弱', 'BA6 运动前皮层激活中度减弱'],
      goals: {
        short: '4周内：在辅助下完成物体操作模仿任务，正确率达到60%以上，建立稳定的训练配合。',
        mid: '8周内：任务正确率提升至80%以上，可独立完成，并向动作观察训练进阶。',
        long: '16周内：完成至少2个级别的任务进阶，将模仿能力泛化到日常情境。',
      },
      startTask: 'L2 物体操作模仿——模仿使用杯子的动作',
      progression: ['L2 物体操作模仿', 'L3 动作观察训练', 'L4 序列动作模仿', 'L5 双人互动模仿'],
      supportLevel: '示范辅助 / 手势提示',
      peerStrategy: '简化 PEER（P-E-R）',
      durationNote: '每次 20–25 分钟',
      note: '',
    },
    {
      name: '社会绑定',
      paradigm: '视线方向跟随',
      grade: 'moderate',
      priority: 'P2',
      included: true,
      frequency: '2次/周',
      startLevel: 'Level 2',
      targets: ['mPFC(BA10)', 'TPJ(BA39)'],
      abnormalities: ['mPFC(BA10) 激活减弱'],
      goals: {
        short: '4周内：在辅助下完成视线方向跟随任务，正确率达到60%以上。',
        mid: '8周内：正确率提升至80%以上，并向情绪识别进阶。',
        long: '16周内：完成至少2个级别进阶，在自然互动中回应他人视线。',
      },
      startTask: 'L2 视线方向跟随——跟随他人视线看向目标物体',
      progression: ['L2 视线方向跟随', 'L3 情绪识别（6种）', 'L4 心理理论训练', 'L5 情绪回应与共情'],
      supportLevel: '示范辅助 / 手势提示',
      peerStrategy: '简化 PEER（P-E-R）',
      durationNote: '每次 20 分钟',
      note: '',
    },
    {
      name: '全局网络整合',
      paradigm: '双任务训练',
      grade: 'mild',
      priority: 'P2',
      included: true,
      frequency: '2次/周',
      startLevel: 'Level 3',
      targets: ['前额叶-顶叶网络'],
      abnormalities: ['全脑网络全局效率轻度降低', '长程连接减弱'],
      goals: {
        short: '4周内：在辅助下完成双任务训练，正确率达到60%以上。',
        mid: '8周内：双任务正确率提升至80%以上。',
        long: '16周内：向多步骤日常活动及自然环境泛化。',
      },
      startTask: 'L3 双任务训练——同时执行两个通道的任务',
      progression: ['L3 双任务训练', 'L4 多步骤日常活动', 'L5 自然环境多感官适应'],
      supportLevel: '口头提示 / 视觉流程卡',
      peerStrategy: '简化 PEER（P-E-R）',
      durationNote: '每次 20 分钟',
      note: '',
    },
  ]
  content.nftPlan = {
    included: true,
    note: '符合 fNIRS-NFT 纳入条件，推荐纳入神经反馈训练。',
    targets: [
      { target: '靶点1', brainRegion: 'IFG(BA44)', rationale: '动作-知觉绑定缺陷，对应镜像神经元系统' },
      { target: '靶点2', brainRegion: 'IPL(BA40)', rationale: '动作-知觉绑定缺陷，对应镜像神经元系统' },
    ],
    sessionDuration: '20分钟',
    frequency: '2次/周',
    cycle: '8周/周期',
    feedbackForm: '视觉反馈为主，配合声音奖励；初始阈值适度放宽，逐步收紧。',
    monitoringIndicators: ['靶点激活水平变化', '训练时长', '儿童配合度', '每4周阶段分析'],
    reassessmentNote: '第8周中期复评 fNIRS，第16周终点全面复评，根据变化调整靶点与参数。',
  }
  content.schedule = {
    rows: [
      { timeSlot: '上午', days: ['动作-知觉绑定（MNS）', '社会绑定', '全局网络整合', '视觉特征绑定', ''] },
      { timeSlot: '下午', days: ['动作-知觉绑定（MNS）', '社会绑定', '全局网络整合', '视听跨模态绑定', ''] },
    ],
    note: '课程表为推荐编排，实际执行可根据儿童当日状态灵活调整。',
  }
  content.family = {
    suggestions: ['玩“跟我做”模仿游戏，从简单手势过渡到连续动作', '使用情绪卡片练习识别与命名', '玩“找不同”游戏，比较两张相似图片'],
    frequencyNote: '建议每周至少5天，每天15–30分钟，在自然生活情境中练习。',
  }
  content.followUps = [
    { timepoint: '第8周 · 中期复评', items: ['行为量表复评', 'fNIRS 靶向复测', '绑定专项测试'], note: '' },
    { timepoint: '第16周 · 终点复评', items: ['全面行为评估', 'fNIRS 全维度复测', '日常功能泛化评估'], note: '' },
  ]
  content.efficacy = {
    indicators: ['fNIRS 靶点脑区激活水平变化', '各绑定维度行为测试正确率', 'CARS / ADOS 量表评分变化', '日常功能泛化表现'],
    criteria: [
      { level: '显著有效', criteria: 'fNIRS 指标改善 ≥30%，且行为量表提升 ≥2 个等级' },
      { level: '有效', criteria: 'fNIRS 改善 15%–30%，且行为提升 1–2 个等级' },
      { level: '部分有效', criteria: '行为指标有进步，但 fNIRS 变化不明显' },
      { level: '无效', criteria: '各项指标均无明显改善' },
    ],
  }
  content.notes = {
    disclaimer: '本方案基于 fNIRS 评估数据形成，旨在为临床决策提供参考，不替代专业人员的临床判断；须经技术负责人审核签字后执行。',
    remark: '训练中如出现明显情绪问题、抗拒行为或身体不适，应暂停训练并评估原因。',
    signerName: '周敏',
    signedDate: dateAgo(31),
  }
  const reportDate = dateAgo(30)
  const id = 'neuro_f1'
  return {
    id,
    learnerId: 'learner_1',
    modality: 'fnirs',
    templateKey: NEURO_TEMPLATES.fnirs.key,
    templateVersion: NEURO_TEMPLATES.fnirs.version,
    title: NEURO_TEMPLATES.fnirs.defaultTitle,
    institutionName: '星禾儿童康复中心',
    reportDate,
    summary: '中度ASD · 纳入 3 个训练模块',
    status: 'active',
    revision: 1,
    sourceFile: {
      id: 'neuro_file_f1',
      name: '林小满-近红外评估与训练方案.pdf',
      mimeType: 'application/pdf',
      size: 368_420,
    },
    content,
    findings: findingsFor(id, content, MAPPED_KEYS),
    createdBy: { id: 'mock-user', displayName: '康复治疗师' },
    activatedAt: isoDaysAgo(29),
    voidReason: '',
    createdAt: isoDaysAgo(30),
    updatedAt: isoDaysAgo(29),
  }
}

function bciSeed(): NeuroRecord {
  const content = createEmptyBciContent()
  content.snapshot = { childName: '周叙', cooperation: '良好', dataQuality: '可用' }
  content.training = {
    paradigm: '注意力神经反馈训练',
    target: '在持续注意任务中维持稳定专注，并在反馈提示下调整策略',
    duration: '20分钟',
    frequency: '3次/周',
    completion: '完成全部 6 轮训练',
    conclusion: '训练前半程需要口头提示，后半程在视觉反馈下能更稳定地完成轮次；建议继续保持每周 3 次训练，并在 4 周后复评。',
  }
  content.metrics = [
    { findingKey: 'bci.custom.completionRate', name: '训练完成率', valueType: 'number', value: '92', unit: '%', note: '完成轮次占计划轮次比例' },
    { findingKey: 'bci.custom.focusDuration', name: '平均持续注意时长', valueType: 'number', value: '8.5', unit: '分钟', note: '机构训练记录' },
    { findingKey: 'bci.custom.responseTime', name: '平均反应时', valueType: 'number', value: '486', unit: 'ms', note: '' },
    { findingKey: 'bci.custom.cooperationNote', name: '配合表现', valueType: 'text', value: '后半程更稳定', unit: '', note: '' },
  ]
  content.notes = {
    disclaimer: '本记录仅反映当次脑机接口训练过程，具体解读以机构专业人员意见为准。',
    remark: '训练前需确认坐姿与佩戴舒适，避免连续长时间训练。',
    signerName: '周敏',
    signedDate: dateAgo(9),
    adverseEvents: '',
  }
  const reportDate = dateAgo(8)
  const id = 'neuro_b1'
  return {
    id,
    learnerId: 'learner_2',
    modality: 'bci',
    templateKey: NEURO_TEMPLATES.bci.key,
    templateVersion: NEURO_TEMPLATES.bci.version,
    title: '脑机接口训练记录',
    institutionName: '星禾儿童康复中心',
    reportDate,
    summary: '注意力神经反馈训练 · 20分钟 · 完成全部 6 轮训练',
    status: 'active',
    revision: 1,
    sourceFile: {
      id: 'neuro_file_b1',
      name: '周叙-脑机接口训练记录.pdf',
      mimeType: 'application/pdf',
      size: 194_210,
    },
    content,
    findings: findingsFor(id, content, MAPPED_KEYS),
    createdBy: { id: 'mock-user', displayName: '康复治疗师' },
    activatedAt: isoDaysAgo(8),
    voidReason: '',
    createdAt: isoDaysAgo(8),
    updatedAt: isoDaysAgo(8),
  }
}

export function seedNeuroRecords(): NeuroRecord[] {
  return [fnirsSeed(), bciSeed()]
}
