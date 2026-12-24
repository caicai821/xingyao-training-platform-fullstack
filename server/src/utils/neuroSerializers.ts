import type { NeuroFindingDefinition } from '@prisma/client'
import type { NeuroRecordWithRelations } from '../services/neuroRecords.js'
import { contentUrl, type SerializerOptions } from './serializers.js'

const iso = (value: Date | null | undefined): string | undefined => value?.toISOString() ?? undefined
const lower = (value: string) => value.toLowerCase()

export function serializeNeuroFindingDefinition(definition: NeuroFindingDefinition) {
  return {
    key: definition.key,
    modality: lower(definition.modality),
    label: definition.label,
    valueType: definition.valueType,
    groupLabel: definition.groupLabel,
    sortOrder: definition.sortOrder,
  }
}

export function serializeNeuroRecord(
  record: NeuroRecordWithRelations,
  options: SerializerOptions,
  mappedKeys: ReadonlySet<string>,
) {
  const sourceFile = record.sourceFile
    ? {
        id: record.sourceFile.id,
        name: record.sourceFile.originalName,
        mimeType: record.sourceFile.mimeType,
        size: record.sourceFile.size,
        url: contentUrl(options, record.sourceFile.id),
      }
    : undefined

  return {
    id: record.id,
    learnerId: record.learnerId,
    modality: lower(record.modality),
    templateKey: record.templateKey,
    templateVersion: record.templateVersion,
    title: record.title,
    institutionName: record.institutionName,
    reportDate: record.reportDate.toISOString().slice(0, 10),
    summary: record.summary,
    status: lower(record.status),
    revision: record.revision,
    sourceFile,
    content: record.content,
    findings: record.findings.map((finding) => ({
      id: finding.id,
      findingKey: finding.findingKey,
      label: finding.label,
      valueType: finding.valueType,
      grade: finding.grade ?? undefined,
      numericValue: finding.numericValue ?? undefined,
      textValue: finding.textValue ?? undefined,
      unit: finding.unit,
      rawText: finding.rawText,
      sortOrder: finding.sortOrder,
      mapped: mappedKeys.has(finding.findingKey),
    })),
    createdBy: record.createdBy
      ? { id: record.createdBy.id, displayName: record.createdBy.displayName }
      : undefined,
    activatedAt: iso(record.activatedAt),
    voidedAt: iso(record.voidedAt),
    voidReason: record.voidReason,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}
