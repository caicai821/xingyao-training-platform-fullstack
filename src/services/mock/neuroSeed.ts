import {
  createEmptyBciContent,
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
  return [bciSeed()]
}
