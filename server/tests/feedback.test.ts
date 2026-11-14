import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AppConfig } from '../src/config/env.js'
import type { Providers } from '../src/providers/index.js'
import { runTaskTick } from '../src/services/taskRunner.js'
import {
  authHeaders,
  createApp,
  createPrisma,
  login,
  resetDatabase,
  seedUsers,
  silentLogger,
} from './helpers.js'

/**
 * 「交互任务评分 → 原地修订画像（退回待确认）→ 人工确认」闭环回归。
 *
 * 按后端第 11 组证据端点契约编写：POST /interaction-evidence 上报即触发闭环。
 * 后端 evidence.ts 由另一 agent 并行实现，若响应状态码 / 字段尚未定稿，
 * 以下标注「需集成复核」的断言可能需要按最终实现微调（不要改后端来迁就测试）。
 */
const scores = Object.fromEntries(
  [
    'communication',
    'social',
    'attention',
    'emotion',
    'adaptation',
    'dailyLiving',
    'cognition',
    'learning',
  ].map((key) => [
    key,
    {
      score: 3,
      description: `${key} 观察`,
      strengths: '愿意尝试',
      concerns: '需要提示',
      observation: '记录',
    },
  ]),
)

describe('交互证据反馈闭环', () => {
  let prisma: PrismaClient
  let app: FastifyInstance
  let config: AppConfig
  let providers: Providers
  let cookie: string

  beforeAll(async () => {
    prisma = createPrisma()
    const created = await createApp(prisma)
    app = created.app
    config = created.config
    providers = created.providers
  })

  beforeEach(async () => {
    await resetDatabase(prisma)
    await seedUsers(prisma)
    cookie = await login(app)
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  async function createLearner() {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/learners',
      headers: authHeaders(cookie),
      payload: {
        name: '闭环测试学员',
        nickname: '小环',
        ageGroup: '6-8 岁',
        status: 'active',
        traits: ['喜欢结构化任务'],
        interests: ['积木'],
        communicationStyle: '短句表达',
        promptPreference: '视觉提示卡',
        environmentNotes: '安静环境',
        currentGoalText: '',
        notes: '自动化测试',
      },
    })
    expect(response.statusCode).toBe(201)
    return response.json().data as { id: string }
  }

  /** 建立一份「已确认」画像，作为反馈闭环的起点 */
  async function setupConfirmedProfile() {
    const learner = await createLearner()
    const assessment = await app.inject({
      method: 'POST',
      url: `/api/v1/learners/${learner.id}/assessments`,
      headers: authHeaders(cookie),
      payload: { scores, generalNotes: '闭环回归基线' },
    })
    expect(assessment.statusCode).toBe(201)

    const generated = await app.inject({
      method: 'POST',
      url: `/api/v1/learners/${learner.id}/profiles`,
      headers: authHeaders(cookie),
      payload: { assessmentId: assessment.json().data.id },
    })
    expect(generated.statusCode).toBe(201)
    const profileId = generated.json().data.id as string

    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/v1/profiles/${profileId}/confirm`,
      headers: authHeaders(cookie),
    })
    expect(confirmed.statusCode).toBe(200)
    expect(confirmed.json().data.status).toBe('confirmed')

    return { learnerId: learner.id, profileId }
  }

  /** 上报一次「任务完成」交互证据（上报口模拟任务完成，触发闭环） */
  async function reportInteraction(learnerId: string, idempotencyKey: string) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/interaction-evidence',
      headers: authHeaders(cookie),
      payload: {
        learnerId,
        eventType: 'task_completed',
        metrics: {
          completed: true,
          attempts: 1,
          promptCount: 1,
          durationMs: 12000,
          accuracy: 0.8,
        },
        observationScores: [
          { key: '主动表达次数', score: 4, confidence: 0.8 },
          { key: '需要的提示次数', score: 2, confidence: 0.7 },
        ],
        idempotencyKey,
      },
    })
  }

  async function getProfile(profileId: string) {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/profiles/${profileId}`,
      headers: authHeaders(cookie),
    })
    expect(response.statusCode).toBe(200)
    return response.json().data
  }

  async function profileHistory(profileId: string) {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/profiles/${profileId}/history`,
      headers: authHeaders(cookie),
    })
    expect(response.statusCode).toBe(200)
    return response.json().data as Array<{ action: string }>
  }

  it('① 上报交互证据后画像 status=unconfirmed，且多一条 action=feedback 修订', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const beforeRevisions = await prisma.abilityProfileRevision.count({ where: { profileId } })

    const response = await reportInteraction(learnerId, 'feedback-key-1')
    // 需集成复核：契约未规定状态码，按「创建成功」接受 200/201
    expect([200, 201]).toContain(response.statusCode)

    const profile = await getProfile(profileId)
    expect(profile.status).toBe('unconfirmed')

    const history = await profileHistory(profileId)
    // 需集成复核：后端 appendRevision 的 action 大小写以最终实现为准，此处按契约取小写匹配
    expect(history.filter((item) => String(item.action).toLowerCase() === 'feedback')).toHaveLength(1)
    expect(await prisma.abilityProfileRevision.count({ where: { profileId } })).toBeGreaterThan(
      beforeRevisions,
    )
    // 需集成复核：闭环应落一条 profile_feedbacks
    expect(await prisma.profileFeedback.count({ where: { profileId } })).toBe(1)
  })

  it('② 同一 idempotencyKey 重复上报只产生 1 次修订、分数不叠加', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const key = 'feedback-dup-key'

    const first = await reportInteraction(learnerId, key)
    expect([200, 201]).toContain(first.statusCode)

    const profileAfterFirst = await getProfile(profileId)
    const revisionsAfterFirst = await prisma.abilityProfileRevision.count({ where: { profileId } })
    const feedbacksAfterFirst = await prisma.profileFeedback.count({ where: { profileId } })
    const fusionsAfterFirst = await prisma.assessmentFusion.count({ where: { learnerId } })

    const second = await reportInteraction(learnerId, key)
    // 需集成复核：幂等命中可能返回 200/201（复用结果）或 409（重复）
    expect([200, 201, 409]).toContain(second.statusCode)

    expect(await prisma.interactionEvidence.count({ where: { idempotencyKey: key } })).toBe(1)
    expect(await prisma.abilityProfileRevision.count({ where: { profileId } })).toBe(
      revisionsAfterFirst,
    )
    expect(await prisma.profileFeedback.count({ where: { profileId } })).toBe(feedbacksAfterFirst)
    expect(await prisma.assessmentFusion.count({ where: { learnerId } })).toBe(fusionsAfterFirst)

    // 「分数不叠加」：画像维度分数与第一次上报后完全一致
    const profileAfterSecond = await getProfile(profileId)
    expect(profileAfterSecond.dimensionInsights).toEqual(profileAfterFirst.dimensionInsights)
  })

  it('③ 闭环修订后 dimensionInsights 仍为 8 键（不把 12 维写回画像）', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const response = await reportInteraction(learnerId, 'feedback-key-insights')
    expect([200, 201]).toContain(response.statusCode)

    const profile = await getProfile(profileId)
    expect(Object.keys(profile.dimensionInsights)).toHaveLength(8)
  })

  it('④ 确认后恢复 confirmed，新建 goal 仍能自动关联该 profileId', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const reported = await reportInteraction(learnerId, 'feedback-key-confirm')
    expect([200, 201]).toContain(reported.statusCode)
    expect((await getProfile(profileId)).status).toBe('unconfirmed')

    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/v1/profiles/${profileId}/confirm`,
      headers: authHeaders(cookie),
    })
    expect(confirmed.statusCode).toBe(200)
    expect(confirmed.json().data.status).toBe('confirmed')

    const goal = await app.inject({
      method: 'POST',
      url: '/api/v1/training-goals',
      headers: authHeaders(cookie),
      payload: {
        learnerId,
        title: '闭环回归目标',
        category: '沟通表达',
        description: '练习用短句请求帮助',
        successCriteria: '一次活动中主动请求 1 次',
        relatedDimensions: ['communication', 'social'],
        priority: 'high',
        status: 'planning',
      },
    })
    expect(goal.statusCode).toBe(201)
    expect(goal.json().data.profileId).toBe(profileId)
  })

  it('⑤ 场景任务跑到 SUCCEEDED 不产生任何画像变更（防止闭环挂到 finishTask）', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const beforeProfile = await getProfile(profileId)
    const beforeRevisions = await prisma.abilityProfileRevision.count({ where: { profileId } })
    const beforeFeedbacks = await prisma.profileFeedback.count({ where: { profileId } })
    const beforeFusions = await prisma.assessmentFusion.count({ where: { learnerId } })

    const task = await app.inject({
      method: 'POST',
      url: '/api/v1/scene-tasks',
      headers: authHeaders(cookie),
      payload: {
        sourceType: 'text',
        sceneName: '闭环回归场景',
        prompt: '用于验证场景完成不改写画像',
        sceneConfig: { sceneType: '小学课堂' },
        submit: true,
      },
    })
    expect(task.statusCode).toBe(201)
    const taskId = task.json().data.id

    await runTaskTick(prisma, config, providers, silentLogger)
    await runTaskTick(prisma, config, providers, silentLogger)

    const finished = await app.inject({
      method: 'GET',
      url: `/api/v1/scene-tasks/${taskId}`,
      headers: authHeaders(cookie),
    })
    expect(finished.json().data.status).toBe('succeeded')

    const afterProfile = await getProfile(profileId)
    expect(afterProfile.status).toBe(beforeProfile.status)
    expect(afterProfile.dimensionInsights).toEqual(beforeProfile.dimensionInsights)
    expect(await prisma.abilityProfileRevision.count({ where: { profileId } })).toBe(
      beforeRevisions,
    )
    expect(await prisma.profileFeedback.count({ where: { profileId } })).toBe(beforeFeedbacks)
    expect(await prisma.assessmentFusion.count({ where: { learnerId } })).toBe(beforeFusions)
  })

  it('⑥ PATCH 一份已 CONFIRMED 画像应退回 UNCONFIRMED', async () => {
    const { profileId } = await setupConfirmedProfile()
    expect((await getProfile(profileId)).status).toBe('confirmed')

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/profiles/${profileId}`,
      headers: authHeaders(cookie),
      payload: { summary: '人工修订后的摘要' },
    })
    expect(patched.statusCode).toBe(200)
    expect(patched.json().data.status).toBe('unconfirmed')
    expect((await getProfile(profileId)).status).toBe('unconfirmed')
  })
})
