import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProviders } from '../src/providers/index.js'
import { createRetryTracker, runTaskTick } from '../src/services/taskRunner.js'
import { refreshProfileFromFusion } from '../src/services/profilePipeline.js'
import { questionnaireRating } from '../src/config/profileBasis.js'
import { createEvidence } from '../src/services/evidence.js'
import { fuseScores, fusionConfigHash } from '../src/services/fusion.js'
import { providerError } from '../src/utils/errors.js'
import { purgeExpiredEvidence } from '../scripts/retention-gc.js'
import {
  authHeaders,
  createApp,
  createPrisma,
  login,
  resetDatabase,
  seedUsers,
  silentLogger,
  tinyPng,
} from './helpers.js'

async function createLearner(app: FastifyInstance, cookie: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/learners',
    headers: authHeaders(cookie),
    payload: {
      name: '可靠性测试学员',
      ageGroup: '6-8 岁',
      status: 'active',
      traits: [],
      interests: [],
      communicationStyle: '',
      promptPreference: '',
      environmentNotes: '',
      currentGoalText: '',
      notes: '',
    },
  })
  expect(response.statusCode).toBe(201)
  return response.json().data.id
}

async function createSubmittedTask(app: FastifyInstance, cookie: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/scene-tasks',
    headers: authHeaders(cookie),
    payload: {
      sourceType: 'text',
      sceneName: '可靠性任务',
      prompt: '用于验证任务生命周期',
      sceneConfig: { sceneType: '安静休息区' },
      submit: true,
    },
  })
  expect(response.statusCode).toBe(201)
  return response.json().data.id
}

function sampleMultipart(learnerId: string): { payload: Buffer; contentType: string } {
  const boundary = '----qicheng-reliability-boundary'
  const field = (name: string, value: string) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
  const head =
    field('learnerId', learnerId) +
    field('kind', 'handwriting_image') +
    field('guardianConsent', 'true') +
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="hand.png"\r\nContent-Type: image/png\r\n\r\n`
  const tail = `\r\n--${boundary}--\r\n`
  return {
    payload: Buffer.concat([Buffer.from(head), tinyPng, Buffer.from(tail)]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  }
}

describe('task lifecycle reliability', () => {
  it('仅在任务和关联资产可移除时归档记录，保留生成结果', async () => {
    const headers = authHeaders(cookie)
    const id = await createSubmittedTask(app, cookie)
    const url = `/api/v1/scene-tasks/${id}`
    const archive = () => app.inject({ method: 'DELETE', url, headers })
    expect((await archive()).statusCode).toBe(409)

    await runTaskTick(prisma, config, providers, silentLogger)
    await runTaskTick(prisma, config, providers, silentLogger)
    const asset = await prisma.sceneAsset.findUniqueOrThrow({ where: { taskId: id } })
    expect((await archive()).statusCode).toBe(409)
    expect((await app.inject({ method: 'POST', url: `/api/v1/scene-assets/${asset.id}/archive`, headers })).statusCode)
      .toBe(200)
    expect((await archive()).statusCode).toBe(204)
    expect((await archive()).statusCode).toBe(204)
    expect((await app.inject({ url, headers })).statusCode).toBe(404)
    const matches = await app.inject({ url: `/api/v1/scene-tasks?ids=${id}`, headers })
    expect(matches.json().data).toEqual([])
    expect((await prisma.sceneTask.findUniqueOrThrow({ where: { id } })).archivedAt).toBeInstanceOf(Date)
    expect(await prisma.sceneAsset.findUnique({ where: { id: asset.id } })).not.toBeNull()
    expect(await prisma.activity.count({ where: { title: '场景任务记录已移除' } })).toBe(1)
    const archived = await app.inject({ url: '/api/v1/scene-tasks?archivedOnly=true', headers })
    expect(archived.json().data).toMatchObject([{ id }])
    const restore = await app.inject({ method: 'POST', url: '/api/v1/scene-assets/' + asset.id + '/restore', headers })
    expect(restore.statusCode).toBe(200)
    expect((await app.inject({ url, headers })).json().data).toMatchObject({ id, assetId: asset.id, status: 'succeeded' })
    expect((await prisma.sceneAsset.findUniqueOrThrow({ where: { id: asset.id } })).archivedAt).toBeNull()
  })

  it('草稿提交校验必填项，批量查询包含已结束的指定任务', async () => {
    const headers = authHeaders(cookie)
    for (const sourceType of ['text', 'image']) {
      const draft = await app.inject({
        method: 'POST', url: '/api/v1/scene-tasks', headers,
        payload: { sourceType, sceneName: '未填完整', sceneConfig: { sceneType: '其他自定义' } },
      })
      expect(draft.statusCode).toBe(201)
      const id = draft.json().data.id
      const submitted = await app.inject({ method: 'POST', url: `/api/v1/scene-tasks/${id}/submit`, headers })
      expect(submitted.statusCode).toBe(400)
      expect((await prisma.sceneTask.findUniqueOrThrow({ where: { id } })).status).toBe('DRAFT')
    }
    const first = await createSubmittedTask(app, cookie)
    const second = await createSubmittedTask(app, cookie)
    await prisma.sceneTask.update({ where: { id: second }, data: { status: 'SUCCEEDED' } })
    const result = await app.inject({ url: `/api/v1/scene-tasks?ids=${second}&pageSize=50`, headers })
    expect(result.statusCode).toBe(200)
    expect(result.json().data).toMatchObject([{ id: second, status: 'succeeded' }])
    expect(result.body).not.toContain(first)
  })

  it('前 20 个待提交任务退避时仍处理后续可执行任务', async () => {
    const retry = createRetryTracker(30_000)
    const deferred = Array.from({ length: 20 }, (_, i) => ({
      id: `deferred-${i}`, code: `TEST-${i}`, sourceType: 'TEXT' as const, sceneName: '退避',
      prompt: '任务描述', sceneConfig: {}, status: 'PENDING' as const, attempts: 1,
      submittedAt: new Date(Date.now() - 5000), providerMode: 'mock',
    }))
    await prisma.sceneTask.createMany({ data: deferred })
    deferred.forEach(({ id }) => retry.recordFailure(id))
    const next = await createSubmittedTask(app, cookie)
    const providers = createProviders(config)
    const submit = vi.spyOn(providers.scene, 'submit')
    await runTaskTick(prisma, config, providers, silentLogger, retry)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ taskId: next }))
  })
  let prisma: PrismaClient
  let app: FastifyInstance
  let config: Awaited<ReturnType<typeof createApp>>['config']
  let providers: ReturnType<typeof createProviders>
  let cookie: string

  beforeAll(async () => {
    prisma = createPrisma()
    const created = await createApp(prisma, { SCENE_TASK_TIMEOUT_MS: '60000' })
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

  it('fails active tasks that exceed the total timeout', async () => {
    const taskId = await createSubmittedTask(app, cookie)
    await prisma.sceneTask.update({
      where: { id: taskId },
      data: {
        status: 'GENERATING',
        providerJobId: 'job-timeout',
        submittedAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      },
    })

    await runTaskTick(prisma, config, providers, silentLogger)

    const task = await prisma.sceneTask.findUniqueOrThrow({ where: { id: taskId } })
    expect(task.status).toBe('FAILED')
    expect(task.errorCode).toBe('TASK_TIMEOUT')
  })

  it('keeps active tasks alive on transient poll errors', async () => {
    const taskId = await createSubmittedTask(app, cookie)
    await prisma.sceneTask.update({
      where: { id: taskId },
      data: {
        status: 'GENERATING',
        providerJobId: 'job-transient',
        submittedAt: new Date(),
      },
    })
    providers.scene = {
      ...providers.scene,
      poll: async () => {
        throw providerError('测试生成服务', 'temporary network failure')
      },
    }

    await runTaskTick(prisma, config, providers, silentLogger)

    const task = await prisma.sceneTask.findUniqueOrThrow({ where: { id: taskId } })
    expect(task.status).toBe('GENERATING')
    expect(task.errorCode).toBe('PROVIDER_ERROR')
    const response = await app.inject({
      method: 'GET', url: `/api/v1/scene-tasks/${taskId}`, headers: authHeaders(cookie),
    })
    expect(response.json().data.notice.message).toContain('自动重试')
    expect(response.json().data.error).toBeUndefined()
  })

  it('shows a submission error and ends a task that never gets a provider job', async () => {
    const taskId = await createSubmittedTask(app, cookie)
    const unavailable = createProviders(config)
    unavailable.scene.submit = async () => { throw providerError('测试生成服务', 'offline') }
    await runTaskTick(prisma, config, unavailable, silentLogger)

    const request = { method: 'GET' as const, url: `/api/v1/scene-tasks/${taskId}`, headers: authHeaders(cookie) }
    const pending = (await app.inject(request)).json().data
    expect(pending).toMatchObject({ status: 'pending', progress: 0, notice: { code: 'PROVIDER_ERROR' } })

    await prisma.sceneTask.update({ where: { id: taskId }, data: { submittedAt: new Date(Date.now() - 61_000) } })
    await runTaskTick(prisma, config, unavailable, silentLogger)

    const failed = (await app.inject(request)).json().data
    expect(failed).toMatchObject({ status: 'failed', error: { code: 'TASK_TIMEOUT' } })
    expect(failed.error.message).toContain('提交超时')
    expect(failed.error.message).toContain('暂时不可用')
    expect(failed.notice).toBeUndefined()
  })

  it('does not save a result returned after cancellation or apply it to the next attempt', async () => {
    const taskId = await createSubmittedTask(app, cookie)
    await prisma.sceneTask.update({
      where: { id: taskId },
      data: { status: 'GENERATING', progress: 50, providerJobId: 'job-cancel' },
    })
    const racing = createProviders(config)
    const request = (action: string) => ({
      method: 'POST' as const, url: `/api/v1/scene-tasks/${taskId}/${action}`, headers: authHeaders(cookie),
    })
    racing.scene.poll = async () => {
      const cancelled = await app.inject(request('cancel'))
      expect(cancelled.statusCode).toBe(200)
      expect(cancelled.json().data.status).toBe('cancelled')
      const retried = await app.inject(request('retry'))
      expect(retried.statusCode).toBe(200)
      return { status: 'succeeded', progress: 100 }
    }
    await runTaskTick(prisma, config, racing, silentLogger)
    expect(await prisma.sceneAsset.count({ where: { taskId } })).toBe(0)
    expect(await prisma.sceneTask.findUniqueOrThrow({ where: { id: taskId } })).toMatchObject({
      status: 'PENDING', attempts: 2, progress: 0,
    })
  })

  it.each([true, false])('取消请求在生成服务确认停止前禁止重试，已确认 %s', async (stopped) => {
    const taskId = await createSubmittedTask(app, cookie)
    await prisma.sceneTask.update({ where: { id: taskId }, data: { providerMode: 'real' } })
    const remote = createProviders(config)
    remote.scene = {
      ...remote.scene,
      mode: 'real',
      cancel: async (input) => {
        expect(input).toEqual({ taskId, attempt: 1 })
        return { stopped }
      },
    }
    const cancelled = await app.inject({
      method: 'POST', url: `/api/v1/scene-tasks/${taskId}/cancel`, headers: authHeaders(cookie),
    })
    expect(cancelled.json().data).toMatchObject({ status: 'cancelled', notice: { code: 'CANCEL_PENDING' } })
    const retry = () => app.inject({
      method: 'POST', url: '/api/v1/scene-tasks/' + taskId + '/retry', headers: authHeaders(cookie),
    })
    expect((await retry()).statusCode).toBe(409)
    await runTaskTick(prisma, config, remote, silentLogger)
    const updated = await app.inject({
      method: 'GET', url: `/api/v1/scene-tasks/${taskId}`, headers: authHeaders(cookie),
    })
    if (stopped) {
      expect(updated.json().data.status).toBe('cancelled')
      expect(updated.json().data.notice).toBeFalsy()
      expect((await retry()).statusCode).toBe(200)
    } else {
      expect(updated.json().data).toMatchObject({ status: 'cancelled', notice: { code: 'CANCEL_UNCONFIRMED' } })
      expect((await retry()).statusCode).toBe(409)
    }
  })
})

describe('evidence privacy and idempotency', () => {
  it('并发提交同一问卷只保存一组证据和一条问卷修订', async () => {
    const learnerId = await createLearner(app, cookie)
    const request = {
      method: 'POST' as const, url: `/api/v1/learners/${learnerId}/questionnaire-results`,
      headers: authHeaders(cookie),
      payload: {
        resultId: 'same-form', mode: 'quick', totalPercent: 50,
        dimensions: [{ key: 'communication', percent: 50, rating: questionnaireRating(50) }],
      },
    }
    const results = await Promise.all([app.inject(request), app.inject(request)])
    expect(results.map((result) => result.statusCode)).toEqual([201, 201])
    expect(results.map((result) => result.json().data.applied).sort()).toEqual([false, true])
    expect(await prisma.abilityEvidence.count({ where: { learnerId, source: 'questionnaire' } })).toBe(1)
    expect(await prisma.abilityProfileRevision.count({ where: { profile: { learnerId }, action: 'questionnaire' } })).toBe(1)
  })

  it('初次并发融合更新同一份画像，保留修订顺序', async () => {
    const learnerId = await createLearner(app, cookie)
    const evidence = await prisma.abilityEvidence.create({ data: {
      learnerId, source: 'questionnaire', dimensionKey: 'communication',
      generatedBy: 'api', score: questionnaireRating(50), confidence: 0.7,
      features: { resultId: 'profile-race', mode: 'quick', percent: 50 },
    } })
    const checks = await Promise.all(Array.from({ length: 4 }, () => refreshProfileFromFusion(prisma, learnerId, {})))
    expect(new Set(checks.map(({ id }) => id)).size).toBe(1)
    const latest = await prisma.abilityProfile.findUniqueOrThrow({ where: { id: checks[0].id } })
    expect(latest.fusionSnapshot).toMatchObject({
      dimensions: expect.arrayContaining([expect.objectContaining({ key: 'communication', evidenceRefs: [evidence.id] })]),
    })
    const revisions = await prisma.abilityProfileRevision.findMany({
      where: { profile: { learnerId } }, orderBy: { revision: 'asc' },
    })
    expect(revisions.map(({ revision }) => revision)).toEqual([1, 2, 3, 4])
  })
  let prisma: PrismaClient
  let app: FastifyInstance
  let config: Awaited<ReturnType<typeof createApp>>['config']
  let providers: ReturnType<typeof createProviders>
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

  it('passes a signed content URL to analyzers', async () => {
    const learnerId = await createLearner(app, cookie)
    const form = sampleMultipart(learnerId)
    const upload = await app.inject({
      method: 'POST',
      url: '/api/v1/observation-samples',
      headers: { ...authHeaders(cookie), 'content-type': form.contentType },
      payload: form.payload,
    })
    expect(upload.statusCode).toBe(201)
    const sampleId = upload.json().data.id

    let captured: { contentUrl?: string; mimeType?: string } | undefined
    const original = providers.analyzers.handwriting
    providers.analyzers.handwriting = {
      mode: 'mock',
      analyze: async (req) => {
        captured = req
        return original.analyze(req)
      },
    }

    const analyze = await app.inject({
      method: 'POST',
      url: `/api/v1/observation-samples/${sampleId}/analyze`,
      headers: authHeaders(cookie),
    })
    expect(analyze.statusCode).toBe(200)
    expect(captured?.mimeType).toBe('image/png')
    expect(captured?.contentUrl).toContain('/api/v1/uploads/')
    expect(captured?.contentUrl).toContain('signature=')
  })

  it('deduplicates concurrent evidence writes by jobId', async () => {
    const learnerId = await createLearner(app, cookie)
    const input = {
      learnerId,
      source: 'handwriting' as const,
      dimensionKey: 'attention' as const,
      score: 4,
      confidence: 0.8,
      summary: '幂等测试',
      jobId: 'analysis-idempotent',
    }
    await Promise.all([
      createEvidence(prisma, input),
      createEvidence(prisma, input),
      createEvidence(prisma, input),
    ])
    const count = await prisma.abilityEvidence.count({
      where: { learnerId, jobId: 'analysis-idempotent' },
    })
    expect(count).toBe(1)
  })

  it('revokes expired evidence during manual retention GC', async () => {
    const learnerId = await createLearner(app, cookie)
    const sample = await prisma.observationSample.create({
      data: {
        learnerId,
        kind: 'handwriting_image',
        status: 'SUCCEEDED',
        guardianConsent: true,
        retentionUntil: new Date(Date.now() - 86400000),
      },
    })
    await prisma.abilityEvidence.create({
      data: {
        learnerId,
        sampleId: sample.id,
        source: 'handwriting',
        dimensionKey: 'attention',
        score: 4,
        confidence: 0.8,
        status: 'ACTIVE',
      },
    })

    const result = await purgeExpiredEvidence(prisma, config)

    expect(result.expiredSamples).toBe(1)
    expect(result.revokedEvidences).toBe(1)
    const evidence = await prisma.abilityEvidence.findFirstOrThrow({
      where: { sampleId: sample.id },
    })
    expect(evidence.status).toBe('EXPIRED')
  })
})

describe('bootstrap concurrency', () => {
  let prisma: PrismaClient
  let app: FastifyInstance

  beforeAll(async () => {
    prisma = createPrisma()
    app = (await createApp(prisma)).app
  })

  beforeEach(async () => {
    await resetDatabase(prisma)
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('creates only one admin when bootstrap requests race', async () => {
    const payload = (username: string) => ({
      username,
      password: 'bootstrap-password-123',
      displayName: '管理员',
    })
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/bootstrap/admin', payload: payload('admin_a') }),
      app.inject({ method: 'POST', url: '/api/v1/bootstrap/admin', payload: payload('admin_b') }),
    ])
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409])
    expect(await prisma.user.count()).toBe(1)
  })
})

describe('fusion decay configuration', () => {
  it('uses the configured tau instead of a dead constant', () => {
    const old = new Date(Date.now() - 30 * 86400000)
    const rows = [
      {
        source: 'handwriting' as const,
        dimensionKey: 'cognition' as const,
        score: 5,
        confidence: 0.9,
        createdAt: old,
        status: 'active',
      },
      {
        source: 'motion' as const,
        dimensionKey: 'cognition' as const,
        score: 1,
        confidence: 0.9,
        createdAt: new Date(),
        status: 'active',
      },
    ]
    const fast = fuseScores({}, rows, { tauDays: 1 })
    const slow = fuseScores({}, rows, { tauDays: 90 })
    const fastScore = fast.dimensions.find((d) => d.key === 'cognition')!.score
    const slowScore = slow.dimensions.find((d) => d.key === 'cognition')!.score
    expect(fastScore).toBeLessThan(slowScore)
    expect(fusionConfigHash(1)).not.toBe(fusionConfigHash(90))
  })
})
