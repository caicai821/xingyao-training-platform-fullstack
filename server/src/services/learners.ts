import { readPage, type PageParams } from '../utils/pagination.js'
import { LearnerStatus, Prisma, type PrismaClient } from '@prisma/client'
import type { LearnerCreateInput, LearnerUpdateInput } from '../schemas/index.js'
import { notFound } from '../utils/errors.js'
import { createWithCode } from '../utils/codes.js'
import { addActivity, requireLearner } from './activities.js'

const statusMap = {
  active: LearnerStatus.ACTIVE,
  paused: LearnerStatus.PAUSED,
  archived: LearnerStatus.ARCHIVED,
} as const

export interface LearnerListParams extends PageParams {
  q?: string
  status?: 'active' | 'paused' | 'archived'
  includeArchived?: boolean
}

export async function listLearners(prisma: PrismaClient, params: LearnerListParams) {
  const where: Prisma.LearnerWhereInput = {}
  if (params.status) {
    where.status = statusMap[params.status]
  } else if (params.includeArchived === false) {
    where.status = { not: LearnerStatus.ARCHIVED }
  }
  if (params.q) {
    where.OR = [
      { name: { contains: params.q, mode: 'insensitive' } },
      { code: { contains: params.q, mode: 'insensitive' } },
      { nickname: { contains: params.q, mode: 'insensitive' } },
      { currentGoalText: { contains: params.q, mode: 'insensitive' } },
    ]
  }

  return readPage(
    params,
    (range) => prisma.learner.findMany({
      where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => prisma.learner.count({ where }),
  )
}

export async function getLearner(prisma: PrismaClient, id: string) {
  const learner = await prisma.learner.findUnique({ where: { id } })
  if (!learner) throw notFound('未找到对应的学员档案')
  return learner
}

export async function createLearner(
  prisma: PrismaClient,
  input: LearnerCreateInput,
  actorId: string,
) {
  return createWithCode(prisma, 'learner', async (tx, code) => {
    const learner = await tx.learner.create({
      data: {
        ...input,
        code,
        nickname: input.nickname?.trim() || null,
        status: statusMap[input.status],
        createdById: actorId,
      },
    })
    await addActivity(tx, {
      type: 'LEARNER',
      title: '学员档案已创建',
      detail: `${learner.name} · ${learner.code}`,
      link: `/learners/${learner.id}`,
      actorId,
    })
    return learner
  })
}

export async function updateLearner(
  prisma: PrismaClient,
  id: string,
  input: LearnerUpdateInput,
  actorId: string,
) {
  await requireLearner(prisma, id)
  const { nickname, status, ...fields } = input
  const data: Prisma.LearnerUpdateInput = { ...fields }
  if (nickname !== undefined) data.nickname = nickname.trim() || null
  if (status !== undefined) {
    data.status = statusMap[status]
  }

  return prisma.$transaction(async (tx) => {
    const learner = await tx.learner.update({ where: { id, status: { not: 'ARCHIVED' } }, data })
    await addActivity(tx, {
      type: 'LEARNER',
      title: '学员档案已更新',
      detail: learner.name,
      link: `/learners/${learner.id}`,
      actorId,
    })
    return learner
  })
}

export async function archiveLearner(
  prisma: PrismaClient,
  id: string,
  actorId: string,
) {
  const learner = await requireLearner(prisma, id, { allowArchived: true })
  if (learner.status === 'ARCHIVED') return learner
  return prisma.$transaction(async (tx) => {
    const archived = await tx.learner.update({
      where: { id },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    })
    await addActivity(tx, {
      type: 'LEARNER',
      title: '学员档案已归档',
      detail: archived.name,
      link: `/learners/${archived.id}`,
      actorId,
    })
    return archived
  })
}

export async function restoreLearner(prisma: PrismaClient, id: string, actorId: string) {
  return prisma.$transaction(async tx => {
    const restored = await tx.learner.update({
      where: { id, status: 'ARCHIVED' },
      data: { status: 'ACTIVE', archivedAt: null },
    })
    await addActivity(tx, {
      type: 'LEARNER', title: '学员档案已恢复', detail: restored.name,
      link: '/learners/' + id, actorId,
    })
    return restored
  })
}
