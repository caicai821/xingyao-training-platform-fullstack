import { readPage, type PageParams } from '../utils/pagination.js'
import { randomUUID } from 'node:crypto'
import { Prisma, ScriptStatus, type PrismaClient } from '@prisma/client'
import { SCENE_ELEMENT_VOCAB } from '../config/fusionConfig.js'
import { currentMonthlyDescriptions, monthlyDescriptionsNeedRefresh, monthlyObservationStart } from '../config/monthlyDimensionInsights.js'
import type { Providers } from '../providers/index.js'
import type {
  LearnerContext,
  ProfileSnapshotForScript,
  ScriptSceneConfig,
} from '../providers/types.js'
import type {
  PromptScriptGenerateInput,
  ScriptCreateInput,
  ScriptGenerateInput,
  ScriptUpdateInput,
} from '../schemas/index.js'
import { AppError, conflict, notFound } from '../utils/errors.js'
import { createWithCode } from '../utils/codes.js'
import { addActivity, requireLearner, type Db } from './activities.js'
import { formatGoalBrief } from './goals.js'
import { refreshMonthlyDimensionInsights } from './monthlyDimensionInsights.js'
import {
  focusDimensions,
  hasFusionScore,
  readCurrentFusion,
  strengthDimensions,
  type FuseResult,
} from './fusion.js'

const statusMap = {
  draft: ScriptStatus.DRAFT,
  generated: ScriptStatus.GENERATED,
  confirmed: ScriptStatus.CONFIRMED,
  archived: ScriptStatus.ARCHIVED,
} as const

function normalizeSteps(steps: ScriptCreateInput['steps']) {
  return steps.map((step) => ({ ...step, id: step.id ?? `step_${randomUUID()}` }))
}

function learnerContext(learner: LearnerContext): LearnerContext {
  return {
    id: learner.id,
    name: learner.name,
    nickname: learner.nickname,
    ageGroup: learner.ageGroup,
    traits: learner.traits,
    interests: learner.interests,
    communicationStyle: learner.communicationStyle,
    promptPreference: learner.promptPreference,
    environmentNotes: learner.environmentNotes,
  }
}

export async function requireScript(db: Db, id: string) {
  const script = await db.trainingScript.findUnique({ where: { id } })
  if (!script) throw notFound('未找到对应的训练脚本')
  return script
}

async function assertGoal(prisma: PrismaClient, learnerId: string, goalId: string) {
  const goal = await prisma.trainingGoal.findUnique({ where: { id: goalId } })
  if (!goal) throw notFound('未找到关联的训练目标')
  if (goal.learnerId !== learnerId) {
    throw conflict('训练目标与所选学员不匹配')
  }
  return goal
}

/**
 * 读取画像融合快照：优先 goal.profileId，其次该 learner 最近 CONFIRMED 画像；
 * 融合数据取 profile.fusionSnapshot 或最新的 AssessmentFusion。
 */
async function loadProfileSnapshot(
  prisma: PrismaClient,
  learnerId: string,
  profileId: string | null,
): Promise<ProfileSnapshotForScript | null> {
  let profile = profileId
    ? await prisma.abilityProfile.findUnique({ where: { id: profileId } })
    : null
  if (!profile) {
    profile = await prisma.abilityProfile.findFirst({
      where: { learnerId, status: 'CONFIRMED' },
      orderBy: { createdAt: 'desc' },
    })
  }
  if (!profile || profile.generatedBy === 'seed') return null

  let result: FuseResult | null = null
  let fusionId = profile.fusionId ?? undefined
  if (profile.fusionSnapshot) {
    result = readCurrentFusion(profile.fusionSnapshot)
  } else {
    try {
      const fusion = await prisma.assessmentFusion.findFirst({
        where: { learnerId },
        orderBy: { createdAt: 'desc' },
      })
      if (fusion) {
        result = readCurrentFusion(fusion.dimensionScores)
        fusionId = fusion.id
      }
    } catch {
      // 融合表尚未就绪时不影响既有脚本生成
      result = null
    }
  }
  if (!result || !Array.isArray(result.dimensions)) return null

  return {
    id: profile.id,
    status: profile.status,
    summary: profile.summary,
    strengths: profile.strengths,
    developmentAreas: profile.developmentAreas,
    recommendations: profile.recommendations,
    focusDimensions: focusDimensions(result, 3),
    strengthDimensions: strengthDimensions(result, 2),
    dimensionScores: result.dimensions.filter(hasFusionScore).map((dimension) => ({
      key: dimension.key,
      score: dimension.score,
      confidence: dimension.confidence,
    })),
    fusionId,
  }
}

/** 仅当存在融合画像时注入可选字段；注入词必须来自 SCENE_ELEMENT_VOCAB */
function profileDrivenFields(
  snapshot: ProfileSnapshotForScript | null,
  sceneConfig: ScriptSceneConfig,
) {
  if (!snapshot) return {}
  return {
    profileSnapshot: snapshot,
    focusDimensions: snapshot.focusDimensions,
    strengthDimensions: snapshot.strengthDimensions,
    sensoryPrefs: sceneConfig.environmentPrefs.filter((value) =>
      (SCENE_ELEMENT_VOCAB.sensoryPrefs as readonly string[]).includes(value),
    ),
    avoidElements: sceneConfig.avoidElements.filter((value) =>
      (SCENE_ELEMENT_VOCAB.avoidElements as readonly string[]).includes(value),
    ),
  }
}

async function appendVersion(
  tx: Prisma.TransactionClient,
  script: {
    id: string
    version: number
    name: string
    objective: string
    scenarioSummary: string
    steps: Prisma.JsonValue
  },
  note: string,
  actorId: string,
) {
  return tx.scriptVersion.create({
    data: {
      scriptId: script.id,
      version: script.version,
      name: script.name,
      objective: script.objective,
      scenarioSummary: script.scenarioSummary,
      steps: script.steps as Prisma.InputJsonValue,
      note,
      createdById: actorId,
    },
  })
}

/**
 * 历史快照的 version 是「保存时的脚本版本」：首次生成与编辑前归档
 * 合法地共享同一版本号，因此 [scriptId,version] 不做唯一约束。
 * 并发编辑/重新生成的版本号竞态用事务内行锁串行化：后到的事务
 * 等锁释放后重读最新版本，避免读改写互相覆盖。单实例部署假设。
 */
async function lockScriptRow(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM training_scripts WHERE id = ${id} FOR UPDATE`
}

export interface ScriptListParams extends PageParams {
  learnerId?: string
  goalId?: string
  status?: 'draft' | 'generated' | 'confirmed' | 'archived'
  q?: string
}

export async function listScripts(prisma: PrismaClient, params: ScriptListParams) {
  const where: Prisma.TrainingScriptWhereInput = {}
  if (params.learnerId) where.learnerId = params.learnerId
  if (params.goalId) where.goalId = params.goalId
  if (params.status) where.status = statusMap[params.status]
  if (params.q) {
    where.OR = [
      { name: { contains: params.q, mode: 'insensitive' } },
      { code: { contains: params.q, mode: 'insensitive' } },
      { objective: { contains: params.q, mode: 'insensitive' } },
    ]
  }
  return readPage(
    params,
    (range) => prisma.trainingScript.findMany({
      omit: { scenePrompt: true, sourceDetails: true },
      where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => prisma.trainingScript.count({ where }),
  )
}

export async function getScript(db: Db, id: string) {
  const script = await db.trainingScript.findUnique({ where: { id }, include: { versions: true } })
  if (!script) throw notFound('未找到对应的训练脚本')
  return script
}

export async function getProfileSceneEvidence(
  prisma: PrismaClient,
  providers: Providers,
  learnerId: string,
  requireConsent: boolean,
) {
  await requireLearner(prisma, learnerId)
  return readProfileSceneEvidence(prisma, providers, learnerId, requireConsent)
}

async function readProfileSceneEvidence(
  prisma: PrismaClient,
  providers: Providers,
  learnerId: string,
  requireConsent: boolean,
) {
  let asOf = new Date()
  const profile = await prisma.abilityProfile.findFirst({
    where: { learnerId, isDemo: false },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, monthlyDimensionInsights: true, fusionId: true },
  })
  let insights = profile?.monthlyDimensionInsights
  if (profile && monthlyDescriptionsNeedRefresh(insights, asOf, profile.fusionId)) {
    try {
      await refreshMonthlyDimensionInsights(prisma, providers.monthlyDimensions, {
        learnerId, profileId: profile.id, requireConsent,
      })
    } catch {
      throw new AppError(502, 'MONTHLY_PROFILE_REFRESH_FAILED', '近一个月的能力画像描述更新失败，请稍后重试')
    }
    const fresh = await prisma.abilityProfile.findUniqueOrThrow({
      where: { id: profile.id }, select: { monthlyDimensionInsights: true, fusionId: true },
    })
    insights = fresh.monthlyDimensionInsights
    asOf = new Date()
    if (monthlyDescriptionsNeedRefresh(insights, asOf, fresh.fusionId)) {
      throw conflict('能力画像刚有更新，请重新生成训练脚本')
    }
  }
  const descriptions = currentMonthlyDescriptions(insights, asOf)
  if (!descriptions.length) {
    throw new AppError(409, 'PROFILE_MONTHLY_DATA_REQUIRED', '近一个月暂无可用的能力画像描述，请补充采集分析或选择训练目标')
  }
  return { descriptions, asOf }
}

// 相同账号的同一请求共享在途计算。已入库的结果通过确定的主键跨进程去重。
const generating = new Map<string, Promise<Awaited<ReturnType<typeof createPromptScript>>>>()

export async function generatePromptScript(
  prisma: PrismaClient, providers: Providers, input: PromptScriptGenerateInput,
  actorId: string, requireConsent: boolean,
) {
  if (!input.requestId) return createPromptScript(prisma, providers, input, actorId, requireConsent)
  const id = 'scene-' + input.requestId
  const check = (row: Awaited<ReturnType<typeof createPromptScript>>) => {
    if (row.createdById !== actorId || row.learnerId !== input.learnerId ||
      row.source !== input.source.toUpperCase() || row.goalId !== (input.source === 'goal' ? input.goalId : null)) {
      throw conflict('请求编号与原生成记录不一致')
    }
    return row
  }
  const find = () => prisma.trainingScript.findUnique({ where: { id }, include: { versions: true } })
  const previous = await find()
  if (previous) return check(previous)
  const active = generating.get(id)
  if (active) return check(await active)
  const request = createPromptScript(prisma, providers, input, actorId, requireConsent)
  generating.set(id, request)
  try {
    return await request
  } catch (error) {
    const saved = await find()
    if (saved) return check(saved)
    throw error
  } finally {
    generating.delete(id)
  }
}

async function createPromptScript(
  prisma: PrismaClient,
  providers: Providers,
  input: PromptScriptGenerateInput,
  actorId: string,
  requireConsent: boolean,
) {
  const learner = await requireLearner(prisma, input.learnerId)
  const goal = input.source === 'goal' ? await assertGoal(prisma, learner.id, input.goalId) : null
  if (goal?.status === 'ARCHIVED') throw conflict('请选择未归档的训练目标')
  let asOf = new Date()
  const identities = [learner.name, learner.nickname, learner.code]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => b.length - a.length)
  const anonymize = (text: string) => identities.reduce((result, value) => result.replaceAll(value, '学员'), text)
  let brief: string
  let sourceDetails: Prisma.InputJsonObject
  if (goal) {
    brief = anonymize(goal.generationBrief || formatGoalBrief(goal))
    sourceDetails = {
      kind: 'goal',
      title: goal.title,
      category: goal.category,
      description: goal.description,
      successCriteria: goal.successCriteria,
      relatedDimensions: goal.relatedDimensions,
      ...(goal.sceneOptions ? { sceneOptions: goal.sceneOptions } : {}),
    }
  } else {
    const evidence = await readProfileSceneEvidence(prisma, providers, learner.id, requireConsent)
    asOf = evidence.asOf
    const descriptions = evidence.descriptions.map(({ name, text }) => ({ name, text: anonymize(text) }))
    const guidance = input.source === 'profile' ? input.recommendation : undefined
    let recommendation
    if (guidance) {
      const selected = descriptions.find(({ name }) => name === guidance.dimension)
      if (!selected || selected.text !== anonymize(guidance.evidenceText)) {
        throw conflict('近期观察已更新，请重新核对推荐依据')
      }
      recommendation = {
        dimension: selected.name,
        evidenceText: selected.text,
        goal: anonymize(guidance.goal),
        layout: anonymize(guidance.layout),
      }
      brief = [
        '已确认的训练场景建议',
        `训练目标：${recommendation.goal}`,
        `依据：${selected.name}：${selected.text}`,
        `场景布置：${recommendation.layout}`,
      ].join('\n')
    } else {
      brief = ['近一个月能力画像', ...descriptions.map(({ name, text }) => `${name}：${text}`)].join('\n')
    }
    sourceDetails = { kind: 'profile', descriptions, ...(recommendation ? { recommendation } : {}) }
  }

  const scenePrompt = await providers.sceneScript(brief)
  const name = goal ? goal.title + ' · 场景描述' : '能力画像场景描述'

  return saveNewScript(prisma, {
    ...(input.requestId && { id: 'scene-' + input.requestId }),
    name,
    learnerId: learner.id,
    goalId: goal?.id,
    source: goal ? 'GOAL' : 'PROFILE',
    scenePrompt,
    sourceDetails,
    profileWindowStart: goal ? null : monthlyObservationStart(asOf),
    profileWindowEnd: goal ? null : asOf,
    steps: [],
    sceneConfig: {
      theme: '', sceneType: '其他自定义', complexity: '适中', stepCount: 0,
      duration: 0, promptStyle: '', environmentPrefs: [], avoidElements: [],
    },
    status: 'CONFIRMED',
    confirmedAt: new Date(),
    generatedBy: 'api',
    isDemo: false,
  }, { actorId, learnerName: learner.name, title: '场景描述已生成', asOf })
}

/** 创建时直接使用刚写入的脚本和首版快照，提示词脚本没有步骤版本。 */
function saveNewScript(
  prisma: PrismaClient,
  data: Omit<Prisma.TrainingScriptUncheckedCreateInput, 'code' | 'createdById'>,
  options: { actorId: string; title: string; learnerName?: string; versionNote?: string; asOf?: Date },
) {
  const { actorId, title, learnerName, versionNote } = options
  return createWithCode(prisma, 'trainingScript', async (tx, code) => {
    const script = await tx.trainingScript.create({ data: { ...data, code, createdById: actorId } })
    const versions = versionNote ? [await appendVersion(tx, script, versionNote, actorId)] : []
    await addActivity(tx, {
      type: 'SCRIPT',
      title,
      detail: learnerName ? `${learnerName} · ${script.name}` : script.name,
      link: `/scripts/${script.id}`,
      actorId,
    })
    return { ...script, versions }
  }, options.asOf)
}

export async function generateScript(
  prisma: PrismaClient,
  providers: Providers,
  input: ScriptGenerateInput,
  actorId: string,
) {
  const learner = await requireLearner(prisma, input.learnerId)
  const goal = await assertGoal(prisma, input.learnerId, input.goalId)
  const snapshot = await loadProfileSnapshot(prisma, learner.id, goal.profileId)

  const content = await providers.script.generate({
    learner: learnerContext(learner),
    goalTitle: input.goalTitle.trim() || goal.title,
    sceneConfig: input.sceneConfig,
    expectedBehavior: input.expectedBehavior,
    completionStandard: input.completionStandard,
    observationPoints: input.observationPoints,
    extraNotes: input.extraNotes,
    ...profileDrivenFields(snapshot, input.sceneConfig),
  })

  const isDemo = providers.script.mode === 'mock'
  return saveNewScript(prisma, {
    learnerId: input.learnerId,
    goalId: input.goalId,
    name: content.name,
    objective: content.objective,
    scenarioSummary: content.scenarioSummary,
    status: 'GENERATED',
    preparation: content.preparation,
    environmentElements: content.environmentElements,
    steps: content.steps as unknown as Prisma.InputJsonValue,
    sceneAdaptation: content.sceneAdaptation,
    cautions: content.cautions,
    sceneConfig: input.sceneConfig,
    generatedBy: isDemo ? 'mock' : 'api',
    isDemo,
    profileFusionId: snapshot?.fusionId,
  }, { actorId, learnerName: learner.name, title: '训练脚本已生成', versionNote: '首次生成' })
}

export async function createScript(
  prisma: PrismaClient,
  input: ScriptCreateInput,
  actorId: string,
) {
  const learner = await requireLearner(prisma, input.learnerId)
  await assertGoal(prisma, input.learnerId, input.goalId)
  return saveNewScript(prisma, {
    ...input,
    status: statusMap[input.status],
    steps: normalizeSteps(input.steps),
    generatedBy: 'api',
    isDemo: false,
  }, { actorId, learnerName: learner.name, title: '训练脚本已创建', versionNote: '手动创建' })
}

export async function updateScript(
  prisma: PrismaClient,
  id: string,
  input: ScriptUpdateInput,
  actorId: string,
  versionNote?: string,
) {
  return prisma.$transaction(async (tx) => {
    await lockScriptRow(tx, id)
    const existing = await requireScript(tx, id)
    if (existing.source !== 'LEGACY') throw conflict('请根据来源重新创建训练脚本')
    if (existing.status === 'ARCHIVED') {
      throw conflict('训练脚本已归档，无法继续修改')
    }
    if (!Object.values(input).some((value) => value !== undefined)) return getScript(tx, id)

    const data: Prisma.TrainingScriptUpdateInput = {
      ...input,
      steps: input.steps && normalizeSteps(input.steps),
      version: existing.version + 1,
    }
    if (existing.status === 'CONFIRMED') {
      data.status = 'GENERATED'
      data.confirmedAt = null
      data.confirmedBy = { disconnect: true }
    }

    await appendVersion(
      tx,
      existing,
      versionNote?.trim() || '保存编辑',
      actorId,
    )
    const script = await tx.trainingScript.update({ where: { id }, data, include: { versions: true } })
    await addActivity(tx, {
      type: 'SCRIPT',
      title: '训练脚本已更新',
      detail: script.name,
      link: `/scripts/${script.id}`,
      actorId,
    })
    return script
  })
}

export async function confirmScript(
  prisma: PrismaClient,
  id: string,
  actorId: string,
) {
  const existing = await requireScript(prisma, id)
  if (existing.status === 'ARCHIVED') {
    throw conflict('训练脚本已归档，无法确认')
  }
  if (existing.status === 'CONFIRMED') return getScript(prisma, id)

  return prisma.$transaction(async (tx) => {
    const script = await tx.trainingScript.update({
      where: { id },
      include: { versions: true },
      data: { status: 'CONFIRMED', confirmedAt: new Date(), confirmedById: actorId },
    })
    const learner = await tx.learner.findUnique({ where: { id: script.learnerId }, select: { name: true } })
    await addActivity(tx, {
      type: 'SCRIPT',
      title: '训练脚本已确认',
      detail: `${learner?.name ?? '学员'} · ${script.name}`,
      link: `/scripts/${script.id}`,
      actorId,
    })
    return script
  })
}

export async function regenerateScript(
  prisma: PrismaClient,
  providers: Providers,
  id: string,
  overrides: Partial<ScriptSceneConfig>,
  actorId: string,
) {
  const existing = await requireScript(prisma, id)
  if (existing.status === 'ARCHIVED') {
    throw conflict('训练脚本已归档，无法重新生成')
  }
  const learner = await requireLearner(prisma, existing.learnerId)
  if (existing.source !== 'LEGACY' || !existing.goalId) throw conflict('请根据来源重新创建训练脚本')
  const goal = await prisma.trainingGoal.findUnique({ where: { id: existing.goalId } })
  if (!goal) throw notFound('未找到关联的训练目标')

  const sceneConfig = {
    ...(existing.sceneConfig as Record<string, unknown>),
    ...overrides,
  } as ScriptSceneConfig

  const snapshot = await loadProfileSnapshot(prisma, existing.learnerId, goal.profileId)
  const content = await providers.script.generate({
    learner: learnerContext(learner),
    goalTitle: goal.title,
    sceneConfig,
    expectedBehavior: goal.successCriteria,
    completionStandard: '',
    observationPoints: [],
    ...profileDrivenFields(snapshot, sceneConfig),
  })

  const isDemo = providers.script.mode === 'mock'
  // Provider 调用在事务外；事务内先锁行再读版本，并发重新生成串行化
  return prisma.$transaction(async (tx) => {
    await lockScriptRow(tx, id)
    const current = await requireScript(tx, id)
    if (current.status === 'ARCHIVED') {
      throw conflict('训练脚本已归档，无法重新生成')
    }
    await appendVersion(tx, current, '重新生成前自动保存', actorId)
    const script = await tx.trainingScript.update({
      where: { id },
      include: { versions: true },
      data: {
        name: content.name,
        objective: content.objective,
        scenarioSummary: content.scenarioSummary,
        preparation: content.preparation,
        environmentElements: content.environmentElements,
        steps: content.steps as unknown as Prisma.InputJsonValue,
        sceneAdaptation: content.sceneAdaptation,
        cautions: content.cautions,
        sceneConfig,
        version: current.version + 1,
        status: 'GENERATED',
        generatedBy: isDemo ? 'mock' : 'api',
        isDemo,
        confirmedAt: null,
        confirmedBy: { disconnect: true },
        ...(snapshot?.fusionId ? { profileFusionId: snapshot.fusionId } : {}),
      },
    })
    await addActivity(tx, {
      type: 'SCRIPT',
      title: '训练脚本已重新生成',
      detail: `${learner.name} · ${script.name}`,
      link: `/scripts/${script.id}`,
      actorId,
    })
    return script
  })
}

export async function duplicateScript(
  prisma: PrismaClient,
  id: string,
  actorId: string,
) {
  const source = await requireScript(prisma, id)
  if (source.source !== 'LEGACY') throw conflict('请根据来源重新创建训练脚本')

  return saveNewScript(prisma, {
    learnerId: source.learnerId,
    goalId: source.goalId,
    name: `${source.name}（副本）`,
    objective: source.objective,
    scenarioSummary: source.scenarioSummary,
    status: 'DRAFT',
    preparation: source.preparation,
    environmentElements: source.environmentElements,
    steps: source.steps as Prisma.InputJsonValue,
    sceneAdaptation: source.sceneAdaptation,
    cautions: source.cautions,
    sceneConfig: source.sceneConfig as Prisma.InputJsonValue,
    generatedBy: source.generatedBy,
    isDemo: source.isDemo,
  }, { actorId, title: '训练脚本已复制', versionNote: '从已有脚本复制' })
}

export async function archiveScript(
  prisma: PrismaClient,
  id: string,
  actorId: string,
) {
  const existing = await requireScript(prisma, id)
  if (existing.status === 'ARCHIVED') return getScript(prisma, id)
  return prisma.$transaction(async (tx) => {
    const script = await tx.trainingScript.update({
      where: { id },
      include: { versions: true },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    })
    await addActivity(tx, {
      type: 'SCRIPT',
      title: '训练脚本已归档',
      detail: script.name,
      link: `/scripts/${script.id}`,
      actorId,
    })
    return script
  })
}

export async function deleteScript(prisma: PrismaClient, id: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const script = await tx.trainingScript.findUnique({ where: { id }, select: { name: true } })
    if (!script || (await tx.trainingScript.deleteMany({ where: { id } })).count === 0) {
      throw notFound('未找到对应的训练脚本')
    }
    await tx.activity.updateMany({ where: { link: `/scripts/${id}` }, data: { link: null } })
    await addActivity(tx, { type: 'SCRIPT', title: '训练脚本已删除', detail: script.name, actorId })
  })
}

export async function listScriptVersions(prisma: PrismaClient, id: string) {
  const script = await prisma.trainingScript.findUnique({ where: { id }, select: { id: true } })
  if (!script) throw notFound('未找到对应的训练脚本')
  return prisma.scriptVersion.findMany({
    where: { scriptId: id },
    include: { createdBy: { select: { displayName: true } } },
    orderBy: { savedAt: 'desc' },
  })
}
