import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  authHeaders,
  createApp,
  createPrisma,
  login,
  resetDatabase,
  seedUsers,
} from './helpers.js'

const PATH = '/api/v1/health/scene-provider/quick-connect'

describe('web scene quick-connect route', () => {
  let prisma: PrismaClient
  let app: FastifyInstance

  beforeAll(async () => {
    prisma = createPrisma()
    const created = await createApp(prisma, { SCENE_PROVIDER: 'mock' })
    app = created.app
  })

  beforeEach(async () => {
    await resetDatabase(prisma)
    await seedUsers(prisma)
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('requires an authenticated admin', async () => {
    const anonymous = await app.inject({ method: 'POST', url: PATH })
    expect(anonymous.statusCode).toBe(401)

    const userCookie = await login(app, 'guide')
    const forbidden = await app.inject({
      method: 'POST',
      url: PATH,
      headers: authHeaders(userCookie),
    })
    expect(forbidden.statusCode).toBe(403)
  })

  it('reports mock mode without starting a tunnel', async () => {
    const cookie = await login(app)
    const response = await app.inject({
      method: 'POST',
      url: PATH,
      headers: authHeaders(cookie),
    })
    expect(response.statusCode).toBe(200)
    expect(response.json().data).toMatchObject({ ok: false, status: 'mock', started: false })
  })
})

describe('web scene quick-connect route with real provider', () => {
  let prisma: PrismaClient
  let app: FastifyInstance

  beforeAll(async () => {
    prisma = createPrisma()
    const created = await createApp(prisma, {
      SCENE_PROVIDER: 'real',
      SCENE_PROVIDER_URL: '',
      SCENE_PROVIDER_TOKEN: '',
    })
    app = created.app
  })

  beforeEach(async () => {
    await resetDatabase(prisma)
    await seedUsers(prisma)
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('reports unconfigured when URL or token is missing', async () => {
    const cookie = await login(app)
    const response = await app.inject({
      method: 'POST',
      url: PATH,
      headers: authHeaders(cookie),
    })
    expect(response.statusCode).toBe(200)
    expect(response.json().data).toMatchObject({ ok: false, status: 'unconfigured', started: false })
  })
})
