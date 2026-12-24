import type {
  NeuroGrade,
  NeuroModality,
  NeuroRecordContent,
  NeuroRecordStatus,
  NeuroValueType,
} from '../../server/src/config/neuro'

export * from '../../server/src/config/neuro'

export interface NeuroReportFile {
  id: string
  name: string
  mimeType: string
  size: number
  url?: string
}

export interface NeuroFinding {
  id: string
  findingKey: string
  label: string
  valueType: NeuroValueType
  grade?: NeuroGrade
  numericValue?: number
  textValue?: string
  unit: string
  rawText: string
  sortOrder: number
  /** 指标键是否在机构指标目录中，未来评分规则只引用已映射键 */
  mapped: boolean
}

export interface NeuroRecord {
  id: string
  learnerId: string
  modality: NeuroModality
  templateKey: string
  templateVersion: number
  title: string
  institutionName: string
  reportDate: string
  summary: string
  status: NeuroRecordStatus
  revision: number
  sourceFile?: NeuroReportFile
  content: NeuroRecordContent
  findings: NeuroFinding[]
  createdBy?: { id: string; displayName: string }
  activatedAt?: string
  voidedAt?: string
  voidReason: string
  createdAt: string
  updatedAt: string
}

export interface NeuroFindingDefinition {
  key: string
  modality: NeuroModality
  label: string
  valueType: NeuroValueType
  groupLabel: string
  sortOrder: number
}

export interface NeuroRecordInput {
  modality: NeuroModality
  reportDate: string
  title?: string
  institutionName?: string
  sourceFileId?: string | null
  content: NeuroRecordContent
}

export interface NeuroRecordUpdateInput {
  reportDate?: string
  title?: string
  institutionName?: string
  sourceFileId?: string | null
  content?: NeuroRecordContent
}
