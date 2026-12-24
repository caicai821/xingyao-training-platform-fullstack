import {
  buildNeuroSummary,
  defaultNeuroTitle,
  extractNeuroFindings,
  hasNeuroDisplayContent,
  NEURO_FINDING_SEEDS,
  NEURO_TEMPLATES,
  normalizeNeuroContentWithKeys,
  type NeuroModality,
  type NeuroRecordContent,
} from '../../../server/src/config/neuro'
import type {
  NeuroFinding,
  NeuroFindingDefinition,
  NeuroRecord,
  NeuroRecordInput,
  NeuroRecordUpdateInput,
  NeuroReportFile,
} from '@/types'
import { delay, uid } from '@/lib/utils'
import type { NeuroService } from '../contracts'
import { getSettings } from '../settingsStore'
import { loadDb, writeDb } from './store'

const clone = <T>(value: T): T => structuredClone(value)
const nowISO = () => new Date().toISOString()
const REPORT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const REPORT_MAX_SIZE = 50 * 1024 * 1024
const REPORT_FILE_PREFIX = 'neuro-file'
const MAPPED_KEYS = new Set(NEURO_FINDING_SEEDS.map((item) => item.key))

/** 本次浏览器会话内上传的报告原件（种子记录只保留文件信息，不提供可下载内容）。 */
const uploadedFiles = new Map<string, NeuroReportFile>()

const mockWait = () => delay(Math.max(120, getSettings().simulateDelay * 0.3))

function buildFindings(recordId: string, content: NeuroRecordContent): NeuroFinding[] {
  return extractNeuroFindings(content).map((draft, index) => ({
    id: `${recordId}_f_${uid('n')}_${index}`,
    findingKey: draft.findingKey,
    label: draft.label,
    valueType: draft.valueType,
    grade: draft.grade,
    numericValue: draft.numericValue,
    textValue: draft.textValue,
    unit: draft.unit,
    rawText: draft.rawText,
    sortOrder: draft.sortOrder,
    mapped: MAPPED_KEYS.has(draft.findingKey),
  }))
}

function findingKeyFallback(modality: NeuroModality): string {
  return `${modality}.custom.${uid('k').replace(/[^a-z0-9]/gi, '').slice(-8)}`
}

function normalizeContent(content: NeuroRecordContent): NeuroRecordContent {
  return normalizeNeuroContentWithKeys(content, findingKeyFallback)
}

function assertDisplayContent(modality: NeuroModality, content: NeuroRecordContent) {
  if (!hasNeuroDisplayContent(modality, content)) {
    throw new Error('报告至少需要填写一项评估结果、训练模块或脑机接口指标后再发布生效')
  }
}

function findSourceFile(record: NeuroRecord | undefined, fileId: string | null | undefined): NeuroReportFile | undefined {
  if (!fileId) return undefined
  return uploadedFiles.get(fileId) ?? record?.sourceFile
}

const neuroService: NeuroService = {
  async listAll(modality) {
    await mockWait()
    return clone(
      loadDb().neuroRecords
        .filter((item) => item.status !== 'void' && (!modality || item.modality === modality))
        .sort((a, b) => b.reportDate.localeCompare(a.reportDate) || b.createdAt.localeCompare(a.createdAt)),
    )
  },

  async listByLearner(learnerId, modality) {
    await mockWait()
    return clone(
      loadDb().neuroRecords
        .filter((item) => item.learnerId === learnerId && item.status !== 'void' && (!modality || item.modality === modality))
        .sort((a, b) => b.reportDate.localeCompare(a.reportDate) || b.createdAt.localeCompare(a.createdAt)),
    )
  },

  async get(id) {
    await mockWait()
    const record = loadDb().neuroRecords.find((item) => item.id === id)
    return record ? clone(record) : null
  },

  async listFindingDefinitions() {
    return NEURO_FINDING_SEEDS.map<NeuroFindingDefinition>((item) => ({ ...item }))
  },

  async uploadReport(file, guardianConsent, onProgress) {
    await mockWait()
    if (!guardianConsent) throw new Error('上传儿童神经评估报告前必须取得监护人同意')
    if (!REPORT_TYPES.includes(file.type)) {
      throw new Error('仅支持 PDF、JPG、PNG 或 WebP 格式的报告原件')
    }
    if (file.size > REPORT_MAX_SIZE) throw new Error('报告原件大小不能超过 50 MB')
    onProgress?.(40)
    await mockWait()
    onProgress?.(100)
    const id = `${REPORT_FILE_PREFIX}-${uid('n')}`
    const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : undefined
    const uploaded: NeuroReportFile = {
      id,
      name: file.name,
      mimeType: file.type,
      size: file.size,
      url,
    }
    uploadedFiles.set(id, uploaded)
    return clone(uploaded)
  },

  async createDraft(learnerId, input: NeuroRecordInput) {
    await mockWait()
    const db = loadDb()
    if (!db.learners.some((item) => item.id === learnerId)) throw new Error('未找到对应学员档案')
    if (input.content.kind !== input.modality) throw new Error('报告内容模板与所选模块不一致')
    const content = normalizeContent(input.content)
    const sourceFile = findSourceFile(undefined, input.sourceFileId)
    if (input.sourceFileId && !sourceFile) throw new Error('请先上传对应报告的原件文件')
    const template = NEURO_TEMPLATES[input.modality]
    const id = uid('neuro')
    const now = nowISO()
    const record: NeuroRecord = {
      id,
      learnerId,
      modality: input.modality,
      templateKey: template.key,
      templateVersion: template.version,
      title: input.title?.trim() || defaultNeuroTitle(input.modality),
      institutionName: input.institutionName?.trim() ?? '',
      reportDate: input.reportDate,
      summary: buildNeuroSummary(input.modality, content),
      status: 'draft',
      revision: 0,
      sourceFile,
      content,
      findings: buildFindings(id, content),
      createdBy: { id: 'mock-user', displayName: '当前账号' },
      voidReason: '',
      createdAt: now,
      updatedAt: now,
    }
    db.neuroRecords.unshift(record)
    writeDb(db)
    return clone(record)
  },

  async update(id, input: NeuroRecordUpdateInput) {
    await mockWait()
    const db = loadDb()
    const record = db.neuroRecords.find((item) => item.id === id)
    if (!record) throw new Error('未找到对应的神经评估记录')
    if (record.status === 'void') throw new Error('已作废的报告不能修改')
    if (input.content && input.content.kind !== record.modality) {
      throw new Error('报告内容模板与所选模块不一致')
    }
    const content = normalizeContent(input.content ?? record.content)
    const sourceFileId = input.sourceFileId !== undefined ? input.sourceFileId : record.sourceFile?.id
    const sourceFile = findSourceFile(record, sourceFileId)
    if (input.sourceFileId && input.sourceFileId !== record.sourceFile?.id && !uploadedFiles.has(input.sourceFileId)) {
      throw new Error('请先上传对应报告的原件文件')
    }
    if (record.status === 'active') {
      if (!sourceFile) throw new Error('请先上传报告原件，再发布生效')
      assertDisplayContent(record.modality, content)
    }
    record.content = content
    record.findings = buildFindings(record.id, content)
    record.summary = buildNeuroSummary(record.modality, content)
    if (input.title !== undefined) record.title = input.title.trim() || defaultNeuroTitle(record.modality)
    if (input.institutionName !== undefined) record.institutionName = input.institutionName.trim()
    if (input.reportDate !== undefined) record.reportDate = input.reportDate
    if (sourceFileId === null) delete record.sourceFile
    else if (sourceFile) record.sourceFile = sourceFile
    record.updatedAt = nowISO()
    if (record.status === 'active') record.revision += 1
    writeDb(db)
    return clone(record)
  },

  async activate(id) {
    await mockWait()
    const db = loadDb()
    const record = db.neuroRecords.find((item) => item.id === id)
    if (!record) throw new Error('未找到对应的神经评估记录')
    if (record.status === 'void') throw new Error('已作废的报告不能重新生效')
    if (record.status === 'active') return clone(record)
    if (!record.sourceFile) throw new Error('请先上传报告原件，再发布生效')
    assertDisplayContent(record.modality, record.content)
    const content = normalizeContent(record.content)
    record.content = content
    record.findings = buildFindings(record.id, content)
    record.summary = buildNeuroSummary(record.modality, content)
    record.status = 'active'
    record.activatedAt = nowISO()
    record.revision += 1
    record.updatedAt = nowISO()
    writeDb(db)
    return clone(record)
  },

  async voidRecord(id, reason = '') {
    await mockWait()
    const db = loadDb()
    const record = db.neuroRecords.find((item) => item.id === id)
    if (!record) throw new Error('未找到对应的神经评估记录')
    if (record.status === 'void') return clone(record)
    record.status = 'void'
    record.voidReason = reason.trim()
    record.voidedAt = nowISO()
    record.revision += 1
    record.updatedAt = nowISO()
    writeDb(db)
    return clone(record)
  },
}

export { neuroService }
