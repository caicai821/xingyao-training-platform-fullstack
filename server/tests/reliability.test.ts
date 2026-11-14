import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createProviders } from '../src/providers/index.js'
import { runTaskTick } from '../src/services/taskRunner.js'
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
    expect(task.errorCode).toBeNull()
  })
})

describe('evidence privacy and idempotency', () => {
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
        dimensionKey: 'motorCoordination' as const,
        score: 5,
        confidence: 0.9,
        createdAt: old,
        status: 'active',
      },
      {
        source: 'motion' as const,
        dimensionKey: 'motorCoordination' as const,
        score: 1,
        confidence: 0.9,
        createdAt: new Date(),
        status: 'active',
      },
    ]
    const fast = fuseScores({}, rows, { tauDays: 1 })
    const slow = fuseScores({}, rows, { tauDays: 90 })
    const fastScore = fast.dimensions.find((d) => d.key === 'motorCoordination')!.score
    const slowScore = slow.dimensions.find((d) => d.key === 'motorCoordination')!.score
    expect(fastScore).toBeLessThan(slowScore)
    expect(fusionConfigHash(1)).not.toBe(fusionConfigHash(90))
  })
})