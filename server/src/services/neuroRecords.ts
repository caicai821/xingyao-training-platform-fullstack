import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import {
  buildNeuroSummary,
  defaultNeuroTitle,
  extractNeuroFindings,
  hasNeuroDisplayContent,
  NEURO_MODALITY_LABELS,
  NEURO_TEMPLATES,
  normalizeNeuroContentWithKeys,
  type NeuroFindingDraft,
  type NeuroModality,
  type NeuroRecordContent,
} from '../config/neuro.js'
import type { NeuroRecordCreateInput, NeuroRecordUpdateInput } from '../schemas/neuro.js'
import { badRequest, invalidTransition, notFound, uploadExpired } from '../utils/errors.js'
import { notifyNeuroRecordChanged, type NeuroScoringEvent } from './neuroScoring.js'

export const neuroRecordInclude = {
  findings: { orderBy: { sortOrder: 'asc' as const } },
  sourceFile: true,
  createdBy: { select: { id: true, displayName: true } },
} satisfies Prisma.NeuroRecordInclude

export type NeuroRecordWithRelations = Prisma.NeuroRecordGetPayload<{
  include: typeof neuroRecordInclude
}>

type DbClient = PrismaClient | Prisma.TransactionClient

export function parseNeuroReportDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`)
}

export function formatNeuroReportDate(value: Date): string {
  return value.toISOString().slice(0, 10)
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue
}

function customFindingKey(modality: NeuroModality): string {
  return `${modality}.custom.${randomUUID().slice(0, 8)}`
}

/**
 * 规范化模板内容：补齐自定义发现项键，并校验数值型指标的格式。
 * 返回新对象，不改调用方入参。
 */
export function normalizeNeuroContent(content: NeuroRecordContent): NeuroRecordContent {
  try {
    return normalizeNeuroContentWithKeys(content, customFindingKey)
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : '报告内容格式不正确')
  }
}

async function assertReportSourceFile(db: DbClient, fileId: string) {
  const file = await db.uploadFile.findUnique({ where: { id: fileId } })
  if (!file || file.purpose !== 'NEURO_REPORT') {
    throw badRequest('请先上传对应报告的原件文件')
  }
  if (file.purgedAt || (file.retentionUntil && file.retentionUntil.getTime() < Date.now())) {
    throw uploadExpired()
  }
  return file
}

function validateForActivation(content: NeuroRecordContent, modality: NeuroModality, fileId: string | null) {
  if (!fileId) throw badRequest('请先上传报告原件，再发布生效')
  if (!hasNeuroDisplayContent(modality, content)) {
    throw badRequest('报告至少需要填写一项评估结果、训练模块或脑机接口指标后再发布生效')
  }
}

function findingCreateData(
  recordId: string,
  learnerId: string,
  modality: NeuroModality,
  drafts: NeuroFindingDraft[],
): Prisma.NeuroFindingCreateManyInput[] {
  return drafts.map((draft) => ({
    recordId,
    learnerId,
    modality,
    findingKey: draft.findingKey,
    label: draft.label,
    valueType: draft.valueType,
    grade: draft.grade ?? null,
    numericValue: draft.numericValue ?? null,
    textValue: draft.textValue ?? null,
    unit: draft.unit,
    rawText: draft.rawText,
    sortOrder: draft.sortOrder,
  }))
}

function revisionSnapshot(
  record: {
    title: string
    institutionName: string
    reportDate: Date
    summary: string
    status: string
    sourceFileId: string | null
    revision: number
    content: Prisma.JsonValue
    activatedAt: Date | null
    voidedAt: Date | null
    voidReason: string
  },
  drafts: NeuroFindingDraft[],
) {
  return toJson({
    title: record.title,
    institutionName: record.institutionName,
    reportDate: formatNeuroReportDate(record.reportDate),
    summary: record.summary,
    status: record.status,
    sourceFileId: record.sourceFileId,
    revision: record.revision,
    content: record.content,
    findings: drafts,
    activatedAt: record.activatedAt?.toISOString() ?? null,
    voidedAt: record.voidedAt?.toISOString() ?? null,
    voidReason: record.voidReason,
  })
}

async function findRecordOrThrow(db: DbClient, id: string): Promise<NeuroRecordWithRelations> {
  const record = await db.neuroRecord.findUnique({ where: { id }, include: neuroRecordInclude })
  if (!record) throw notFound('未找到对应的神经评估记录')
  return record
}

async function addActivity(
  tx: Prisma.TransactionClient,
  input: {
    learnerId: string
    learnerName: string
    modality: NeuroModality
    recordId: string
    titleSuffix: string
    detail: string
    actorId: string
  },
) {
  await tx.activity.create({
    data: {
      type: 'PROFILE',
      title: `${input.learnerName} · ${NEURO_MODALITY_LABELS[input.modality]}${input.titleSuffix}`,
      detail: input.detail,
      link: `/profiles/${input.learnerId}/neuro/${input.recordId}`,
      actorId: input.actorId,
    },
  })
}

async function notifyScoring(
  prisma: PrismaClient,
  record: NeuroRecordWithRelations,
  event: NeuroScoringEvent,
) {
  const content = record.content as unknown as NeuroRecordContent
  await notifyNeuroRecordChanged(prisma, {
    learnerId: record.learnerId,
    recordId: record.id,
    modality: record.modality as NeuroModality,
    reportDate: record.reportDate,
    findings: extractNeuroFindings(content),
    event,
  })
}

export async function listNeuroFindingDefinitions(prisma: PrismaClient, modality?: NeuroModality) {
  return prisma.neuroFindingDefinition.findMany({
    where: { active: true, ...(modality ? { modality } : {}) },
    orderBy: [{ modality: 'asc' }, { sortOrder: 'asc' }],
  })
}

export async function getNeuroMappedKeys(prisma: PrismaClient, modality?: NeuroModality): Promise<Set<string>> {
  const definitions = await listNeuroFindingDefinitions(prisma, modality)
  return new Set(definitions.map((item) => item.key))
}

export async function listNeuroRecords(
  prisma: PrismaClient,
  learnerId: string,
  options: { modality?: NeuroModality } = {},
): Promise<NeuroRecordWithRelations[]> {
  await prisma.learner.findUniqueOrThrow({ where: { id: learnerId } }).catch(() => {
    throw notFound('未找到对应学员档案')
  })
  return prisma.neuroRecord.findMany({
    where: {
      learnerId,
      status: { not: 'void' },
      ...(options.modality ? { modality: options.modality } : {}),
    },
    include: neuroRecordInclude,
    orderBy: [{ reportDate: 'desc' }, { createdAt: 'desc' }],
  })
}

export async function listAllNeuroRecords(
  prisma: PrismaClient,
  options: { modality?: NeuroModality } = {},
): Promise<NeuroRecordWithRelations[]> {
  return prisma.neuroRecord.findMany({
    where: {
      status: { not: 'void' },
      ...(options.modality ? { modality: options.modality } : {}),
    },
    include: neuroRecordInclude,
    orderBy: [{ reportDate: 'desc' }, { createdAt: 'desc' }],
  })
}

export async function getNeuroRecord(prisma: PrismaClient, id: string): Promise<NeuroRecordWithRelations> {
  return findRecordOrThrow(prisma, id)
}

export async function createNeuroRecord(
  prisma: PrismaClient,
  learnerId: string,
  input: NeuroRecordCreateInput,
  actorId: string,
): Promise<NeuroRecordWithRelations> {
  const learner = await prisma.learner.findUnique({ where: { id: learnerId } })
  if (!learner) throw notFound('未找到对应学员档案')
  if (input.content.kind !== input.modality) throw badRequest('报告内容模板与所选模块不一致')

  const content = normalizeNeuroContent(input.content)
  const sourceFileId = input.sourceFileId ?? null
  if (sourceFileId) await assertReportSourceFile(prisma, sourceFileId)

  const drafts = extractNeuroFindings(content)
  const template = NEURO_TEMPLATES[input.modality]
  const created = await prisma.neuroRecord.create({
    data: {
      learnerId,
      modality: input.modality,
      templateKey: template.key,
      templateVersion: template.version,
      title: input.title.trim() || defaultNeuroTitle(input.modality),
      institutionName: input.institutionName.trim(),
      reportDate: parseNeuroReportDate(input.reportDate),
      summary: buildNeuroSummary(input.modality, content),
      content: toJson(content),
      sourceFileId,
      createdById: actorId,
      findings: {
        create: drafts.map((draft) => ({
          learnerId,
          modality: input.modality,
          findingKey: draft.findingKey,
          label: draft.label,
          valueType: draft.valueType,
          grade: draft.grade ?? null,
          numericValue: draft.numericValue ?? null,
          textValue: draft.textValue ?? null,
          unit: draft.unit,
          rawText: draft.rawText,
          sortOrder: draft.sortOrder,
        })),
      },
    },
    include: neuroRecordInclude,
  })
  return created
}

export async function updateNeuroRecord(
  prisma: PrismaClient,
  id: string,
  input: NeuroRecordUpdateInput,
  actorId: string,
): Promise<NeuroRecordWithRelations> {
  const existing = await findRecordOrThrow(prisma, id)
  if (existing.status === 'void') throw invalidTransition('已作废的报告不能修改')
  const modality = existing.modality as NeuroModality

  if (input.content && input.content.kind !== modality) {
    throw badRequest('报告内容模板与所选模块不一致')
  }
  const content = normalizeNeuroContent(
    input.content ?? (existing.content as unknown as NeuroRecordContent),
  )
  const drafts = extractNeuroFindings(content)
  const reportDate = input.reportDate ? parseNeuroReportDate(input.reportDate) : existing.reportDate
  const title = input.title !== undefined ? input.title.trim() || defaultNeuroTitle(modality) : existing.title
  const institutionName = input.institutionName ?? existing.institutionName
  const sourceFileId = input.sourceFileId !== undefined ? input.sourceFileId : existing.sourceFileId
  if (input.sourceFileId && input.sourceFileId !== existing.sourceFileId) {
    await assertReportSourceFile(prisma, input.sourceFileId)
  }
  const summary = buildNeuroSummary(modality, content)
  const isDraft = existing.status === 'draft'

  if (isDraft) {
    return prisma.$transaction(async (tx) => {
      await tx.neuroFinding.deleteMany({ where: { recordId: id } })
      if (drafts.length) {
        await tx.neuroFinding.createMany({ data: findingCreateData(id, existing.learnerId, modality, drafts) })
      }
      return tx.neuroRecord.update({
        where: { id },
        data: {
          title,
          institutionName,
          reportDate,
          summary,
          content: toJson(content),
          sourceFileId,
        },
        include: neuroRecordInclude,
      })
    })
  }

  validateForActivation(content, modality, sourceFileId)
  const updated = await prisma.$transaction(async (tx) => {
    await tx.neuroFinding.deleteMany({ where: { recordId: id } })
    if (drafts.length) {
      await tx.neuroFinding.createMany({ data: findingCreateData(id, existing.learnerId, modality, drafts) })
    }
    const nextRevision = existing.revision + 1
    const next = await tx.neuroRecord.update({
      where: { id },
      data: {
        title,
        institutionName,
        reportDate,
        summary,
        content: toJson(content),
        sourceFileId,
        revision: nextRevision,
      },
      include: neuroRecordInclude,
    })
    await tx.neuroRecordRevision.create({
      data: {
        recordId: id,
        revision: nextRevision,
        action: 'revise',
        snapshot: revisionSnapshot(next, drafts),
        note: '更正报告内容',
        createdById: actorId,
      },
    })
    const learner = await tx.learner.findUnique({ where: { id: existing.learnerId }, select: { name: true } })
    if (learner) {
      await addActivity(tx, {
        learnerId: existing.learnerId,
        learnerName: learner.name,
        modality,
        recordId: id,
        titleSuffix: '报告已更正',
        detail: summary,
        actorId,
      })
    }
    return next
  })
  await notifyScoring(prisma, updated, 'revised')
  return updated
}

export async function activateNeuroRecord(
  prisma: PrismaClient,
  id: string,
  actorId: string,
): Promise<NeuroRecordWithRelations> {
  const existing = await findRecordOrThrow(prisma, id)
  if (existing.status === 'void') throw invalidTransition('已作废的报告不能重新生效')
  if (existing.status === 'active') return existing
  const modality = existing.modality as NeuroModality
  const content = normalizeNeuroContent(existing.content as unknown as NeuroRecordContent)
  validateForActivation(content, modality, existing.sourceFileId)
  if (existing.sourceFileId) await assertReportSourceFile(prisma, existing.sourceFileId)
  const drafts = extractNeuroFindings(content)
  const summary = buildNeuroSummary(modality, content)

  const activated = await prisma.$transaction(async (tx) => {
    const nextRevision = existing.revision + 1
    await tx.neuroFinding.deleteMany({ where: { recordId: id } })
    if (drafts.length) {
      await tx.neuroFinding.createMany({ data: findingCreateData(id, existing.learnerId, modality, drafts) })
    }
    const next = await tx.neuroRecord.update({
      where: { id },
      data: {
        status: 'active',
        activatedAt: new Date(),
        summary,
        revision: nextRevision,
      },
      include: neuroRecordInclude,
    })
    await tx.neuroRecordRevision.create({
      data: {
        recordId: id,
        revision: nextRevision,
        action: 'activate',
        snapshot: revisionSnapshot(next, drafts),
        note: '报告录入生效',
        createdById: actorId,
      },
    })
    const learner = await tx.learner.findUnique({ where: { id: existing.learnerId }, select: { name: true } })
    if (learner) {
      await addActivity(tx, {
        learnerId: existing.learnerId,
        learnerName: learner.name,
        modality,
        recordId: id,
        titleSuffix: '报告已生效',
        detail: summary,
        actorId,
      })
    }
    return next
  })
  await notifyScoring(prisma, activated, 'activated')
  return activated
}

export async function voidNeuroRecord(
  prisma: PrismaClient,
  id: string,
  reason: string,
  actorId: string,
): Promise<NeuroRecordWithRelations> {
  const existing = await findRecordOrThrow(prisma, id)
  if (existing.status === 'void') return existing
  const modality = existing.modality as NeuroModality
  const content = existing.content as unknown as NeuroRecordContent
  const drafts = extractNeuroFindings(content)

  const voided = await prisma.$transaction(async (tx) => {
    const nextRevision = existing.revision + 1
    const next = await tx.neuroRecord.update({
      where: { id },
      data: {
        status: 'void',
        voidedAt: new Date(),
        voidReason: reason.trim(),
        revision: nextRevision,
      },
      include: neuroRecordInclude,
    })
    await tx.neuroRecordRevision.create({
      data: {
        recordId: id,
        revision: nextRevision,
        action: 'void',
        snapshot: revisionSnapshot(next, drafts),
        note: reason.trim() || '报告作废',
        createdById: actorId,
      },
    })
    const learner = await tx.learner.findUnique({ where: { id: existing.learnerId }, select: { name: true } })
    if (learner) {
      await addActivity(tx, {
        learnerId: existing.learnerId,
        learnerName: learner.name,
        modality,
        recordId: id,
        titleSuffix: '报告已作废',
        detail: reason.trim() || existing.summary,
        actorId,
      })
    }
    return next
  })
  await notifyScoring(prisma, voided, 'voided')
  return voided
}
