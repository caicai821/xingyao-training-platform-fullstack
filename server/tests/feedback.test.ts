import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppConfig } from '../src/config/env.js'
import type { Providers } from '../src/providers/index.js'
import type { MonthlyDimensionGenerator } from '../src/providers/monthlyDimensions.js'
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

  it('会话平均提示等级按原值入库，同一会话补传不重复写入', async () => {
    const { id: learnerId } = await createLearner()
    for (const [eventType, helpLevel] of [['task_completed', 0.5], ['abandoned', 0.7]] as const) {
      const sessionId = 'session-' + eventType
      const idempotencyKey = 'training:' + sessionId
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await app.inject({
          method: 'POST',
          url: '/api/v1/interaction-evidence',
          headers: authHeaders(cookie),
          payload: { learnerId, sessionId, idempotencyKey, eventType, metrics: { helpLevel } },
        })
        expect(response.statusCode).toBe(201)
        expect(response.json().data.evidence.metrics.helpLevel).toBe(helpLevel)
      }
      const rows = await prisma.interactionEvidence.findMany({ where: { learnerId, sessionId } })
      expect(rows).toHaveLength(1)
      expect(rows[0].metrics).toEqual({ helpLevel })
    }
  })

  it('逐步备注只允许记录账号回看，不能通过重放或变更账号读取', async () => {
    const { id: learnerId } = await createLearner()
    const guide = await login(app, 'guide')
    const now = new Date().toISOString()
    const steps = ['第一步备注', '第二步备注'].map((note, i) => ({
      stepId: String(i), stepTitle: '观察', note, startedAt: now, endedAt: now,
      latencyMs: 1000, helpLevel: i, result: i ? 'prompted' : 'independent',
    }))
    const payload = { learnerId, sessionId: 'notes', idempotencyKey: 'training:notes', metrics: { steps, helpLevel: 0.5 } }
    const submit = (token: string, body = payload) => app.inject({
      method: 'POST', url: '/api/v1/interaction-evidence', headers: authHeaders(token), payload: body,
    })
    const history = (token: string) => app.inject({
      method: 'GET', url: '/api/v1/training-sessions', headers: authHeaders(token),
    })
    expect((await submit(cookie)).statusCode).toBe(201)
    expect((await submit(guide)).statusCode).toBe(409)
    expect((await history(guide)).json().data).toEqual([])
    const saved = (await history(cookie)).json().data
    expect(saved).toHaveLength(1)
    expect(saved[0].metrics).toEqual(payload.metrics)
    expect(JSON.stringify(saved[0].observationScores)).not.toContain('备注')
    expect((await submit(cookie, { ...payload, metrics: { helpLevel: 0.5, steps: [{ ...steps[0], helpLevel: 0.5 }] } })).statusCode).toBe(400)
  })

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
          {
            key: '明确表达或回应',
            score: 4,
            confidence: 0.8,
            indicators: { observationCode: 'message' },
            evidenceText: '请选材料时，在老师等待后说「我想用蓝色」。',
          },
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
    return response.json().data as Array<{ action: string; note: string }>
  }

  it('本次手写样本与同维近一个月的全部有效历史共同生成个性化描述', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const original = providers.analyzers.handwriting
    const originalGenerator = providers.monthlyDimensions
    const inputs: Parameters<MonthlyDimensionGenerator>[0][] = []
    providers.monthlyDimensions = async (input) => {
      inputs.push(input)
      return { cognition: '在分类与匹配任务中能够完成部分要求，持续支持有助于补充分步操作。' }
    }
    let shouldFail = false
    let rating = {
      score: 3.8,
      evidenceText: '样本描述｜五组中四组圈选正确，末组仍遗漏一处目标。\n评分理由｜大部分规则应用正确，但遗漏了末组的必要目标，接近第四档。',
    }
    providers.analyzers.handwriting = {
      mode: 'llm',
      async analyze(req) {
        return {
          jobId: req.jobId,
          analyzerId: 'test-handwriting',
          analyzerVersion: 'sample-rating-v1',
          status: shouldFail ? 'failed' : 'succeeded',
          ...(shouldFail ? { error: { code: 'PROVIDER_TIMEOUT', message: '外接模型响应超时' } } : {}),
          dimensions: shouldFail ? [] : [{
            key: 'cognition', ...rating, confidence: 0.7,
            indicators: {
              profileBasisVersion: 'research-v1', sampleScoringVersion: 'sample-rating-v1',
              observationCode: 'problemSolving',
            },
          }],
          warnings: [],
          meta: { sampleObservation: '可见两列图形和圈选标记。' },
          isDemo: false,
          mode: 'llm',
        }
      },
    }
    try {
      const other = await createLearner()
      const earlier = [
        { days: 5, learnerId, summary: '较早的分类观察中能按单一形状分组。' },
        { days: 18, learnerId, summary: '较早的配对观察中在持续支持下完成。' },
        { days: 45, learnerId, summary: '超过一个月的旧样本。' },
        { days: 4, learnerId: other.id, summary: '其他学员的采集观察。' },
      ]
      for (const item of earlier) {
        const sample = await prisma.observationSample.create({
          data: {
            learnerId: item.learnerId, kind: 'handwriting_image', guardianConsent: true, status: 'SUCCEEDED',
            createdAt: new Date(Date.now() - item.days * 86_400_000),
          },
        })
        await prisma.abilityEvidence.create({
          data: {
            learnerId: item.learnerId, sampleId: sample.id, dimensionKey: 'cognition', source: 'handwriting',
            generatedBy: 'api', score: 3, confidence: 0.7,
            features: { profileBasisVersion: 'research-v1' }, summary: item.summary,
          },
        })
      }
      const interaction = '场景操作中根据当前规则将目标物件正确归类。'
      await prisma.abilityEvidence.createMany({ data: [
        {
          learnerId, dimensionKey: 'cognition', source: 'interaction', generatedBy: 'device',
          score: 3, confidence: 0.8, features: { profileBasisVersion: 'research-v1' }, summary: interaction,
        },
        {
          learnerId, dimensionKey: 'cognition', source: 'questionnaire', generatedBy: 'api',
          score: 3, confidence: 0.8, features: { resultId: 'form', mode: 'quick', percent: 50 },
          summary: '问卷参考评分',
        },
      ] })
      const plain = await prisma.observationSample.create({
        data: { learnerId, kind: 'handwriting_image', guardianConsent: true },
      })
      const analyze = (id: string) => app.inject({
        method: 'POST',
        url: `/api/v1/observation-samples/${id}/analyze`,
        headers: authHeaders(cookie),
      })
      const scored = await analyze(plain.id)
      expect(scored.statusCode).toBe(200)
      expect(scored.json().data.result).toMatchObject({
        status: 'succeeded',
        dimensions: [expect.objectContaining({ key: 'cognition', score: 3.8 })],
      })
      expect(scored.json().data.profileId).toBe(profileId)
      const profile = await getProfile(profileId)
      const stored = await prisma.abilityEvidence.findFirstOrThrow({ where: { learnerId, sampleId: plain.id } })
      expect(profile.fusionSnapshot.dimensions.filter((item: { score: number | null }) => item.score !== null))
        .toEqual([expect.objectContaining({ key: 'cognition', evidenceRefs: expect.arrayContaining([stored.id]) })])
      expect(stored.score).toBe(3.8)
      expect(stored.summary).toContain('接近第四档')
      expect(profile.summary).toContain('五组中四组圈选正确，末组仍遗漏一处目标。')
      const sampleRevision = (await profileHistory(profileId)).find((item) => item.action === 'auto_updated')
      expect(sampleRevision?.note).toBe('这次的手写样本评分已计入画像。\n这版画像有 1 个维度的评分。')
      expect(profile.dimensionInsights.cognition).toContain('大部分规则应用正确，但遗漏了末组的必要目标')
      expect(inputs).toHaveLength(1)
      expect(inputs[0].latestAnalysis).toMatchObject([{ dimension: 'cognition', summary: stored.summary }])
      expect(inputs[0].history.map((row) => row.summary).sort()).toEqual([
        earlier[0].summary, earlier[1].summary, interaction,
      ].sort())
      expect(profile.monthlyDimensionInsights.dimensions.cognition.text).toContain('在分类与匹配任务中')

      shouldFail = true
      const failed = await analyze(plain.id)
      expect(failed.json().data.result.status).toBe('failed')
      expect(failed.json().data.sample.rawFeatures.dimensions).toMatchObject([
        { key: 'cognition', score: 3.8 },
      ])
      expect(await getProfile(profileId)).toEqual(profile)
      expect(inputs).toHaveLength(1)
      expect(await prisma.abilityEvidence.findUnique({ where: { id: stored.id } })).toEqual(stored)

      shouldFail = false
      rating = {
        score: 3.7,
        evidenceText: '样本描述｜前三组圈选正确，最后两组各漏圈一个目标。\n评分理由｜已正确运用分类规则，两组分别遗漏必要目标，得分接近第四档。',
      }
      const retried = await analyze(plain.id)
      expect(retried.json().data.result).toMatchObject({
        status: 'succeeded',
        dimensions: [expect.objectContaining({ key: 'cognition', score: 3.7 })],
      })
      expect(await prisma.abilityEvidence.count({ where: { learnerId, sampleId: plain.id } })).toBe(1)
      expect(await prisma.abilityEvidence.findUnique({ where: { id: stored.id } })).toMatchObject({
        score: 3.7, summary: rating.evidenceText,
      })
      expect((await getProfile(profileId)).dimensionInsights.cognition).toContain('两组分别遗漏必要目标')
      expect(inputs).toHaveLength(2)
    } finally {
      providers.analyzers.handwriting = original
      providers.monthlyDimensions = originalGenerator
    }
  })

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

  it('只上报场景交互也会更新近一个月的维度描述', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const original = providers.monthlyDimensions
    const inputs: Parameters<MonthlyDimensionGenerator>[0][] = []
    providers.monthlyDimensions = async (input) => {
      inputs.push(input)
      return Object.fromEntries(input.history.map(({ dimension }) => [dimension, '在提供足够等待时间时能表达想法。']))
    }
    try {
      expect((await reportInteraction(learnerId, 'monthly-interaction')).statusCode).toBe(201)
      await vi.waitFor(async () => {
        expect((await getProfile(profileId)).monthlyDimensionInsights?.dimensions.communication.text)
          .toContain('能表达想法')
      })
      expect(inputs).toHaveLength(1)
      expect(inputs[0].history).toEqual(expect.arrayContaining([
        expect.objectContaining({ dimension: 'communication', source: '场景交互' }),
      ]))
    } finally {
      providers.monthlyDimensions = original
    }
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

  it('③ 更新 12 维解读，并且提示次数不会写成执行功能', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const response = await reportInteraction(learnerId, 'feedback-key-insights')
    expect([200, 201]).toContain(response.statusCode)

    const profile = await getProfile(profileId)
    expect(Object.keys(profile.dimensionInsights)).toHaveLength(12)
    expect(profile.dimensionInsights.communication).toBe('请选材料时，在老师等待后说「我想用蓝色」。')
    const observation = await prisma.abilityEvidence.findFirstOrThrow({
      where: { learnerId, source: 'interaction', dimensionKey: 'communication' },
    })
    expect(observation.summary).toContain('WHO ICF')
    expect(profile.dimensionInsights.executiveFunction).toBe('暂无评分记录。')
    expect(await prisma.abilityEvidence.count({ where: { learnerId, source: 'interaction' } })).toBe(1)
  })

  it('只有通用交互指标时保留日志，画像和能力证据不变', async () => {
    const { learnerId, profileId } = await setupConfirmedProfile()
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/interaction-evidence',
      headers: authHeaders(cookie),
      payload: {
        learnerId,
        eventType: 'task_completed',
        metrics: { completed: true, durationMs: 12000, promptCount: 2 },
        observationScores: [{ key: '需要的提示次数', score: 2, confidence: 0.7 }],
      },
    })
    expect(response.statusCode).toBe(201)
    expect(response.json().data.feedback).toBeNull()
    expect(await prisma.interactionEvidence.count({ where: { learnerId } })).toBe(1)
    expect(await prisma.abilityEvidence.count({ where: { learnerId, source: 'interaction' } })).toBe(0)
    expect((await getProfile(profileId)).status).toBe('confirmed')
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
