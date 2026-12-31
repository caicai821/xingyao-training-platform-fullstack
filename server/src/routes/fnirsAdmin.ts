import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { currentUser } from '../middleware/auth.js'
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js'
import { json, lab } from '../services/fnirs/protocol.js'
import { example, manifestSchema, parseLibrary } from '../services/fnirs/reports.js'
import { pairs } from '../services/fnirs/jobs.js'
import type { RouteDeps } from './types.js'
import { sendCreated, sendData } from './helpers.js'

const id = z.string().min(1).max(80)
const expiresAt = z.iso.datetime().nullable().default(null)
const grant = z
  .strictObject({
    userId: id,
    learnerId: id.optional(),
    alias: z.enum(['林知夏', '陈子安']).optional(),
    view: z.boolean(),
    collect: z.boolean(),
    export: z.boolean(),
    expiresAt,
  })
  .refine(
    (x) => !!x.alias !== !!x.learnerId && (!x.export || x.view),
    '请选择一个学员，导出须同时具有查看权限',
  )
const consent = z.strictObject({
  state: z.enum(['GRANTED', 'REFUSED', 'WITHDRAWN']),
  version: id,
  evidenceRef: id,
  expiresAt,
})
const params = z.strictObject({ id })
export async function fnirsAdmin(app: FastifyInstance, deps: RouteDeps) {
  const api = app.withTypeProvider<ZodTypeProvider>()
  const db = deps.prisma
  api.addHook('preHandler', deps.requireAdminRole)
  api.get('/grants', async (_, reply) => {
    const [users, learners, grants] = await Promise.all([
      db.user.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, displayName: true, username: true },
      }),
      db.learner.findMany({
        where: { archivedAt: null },
        select: {
          id: true,
          name: true,
          fnirsSubject: {
            select: {
              id: true,
              consents: { orderBy: { createdAt: 'desc' }, take: 1, select: { state: true, expiresAt: true } },
            },
          },
        },
      }),
      db.fnirsGrant.findMany({ include: { subject: true } }),
    ])
    return sendData(reply, { users, learners, grants, aliases: lab() ? ['林知夏', '陈子安'] : [] })
  })
  api.post('/grants', { schema: { body: grant } }, async (req, reply) => {
    const { alias, learnerId, userId, view, collect, export: canExport, expiresAt } = req.body
    if (alias && !lab()) throw forbidden()
    if (
      !(await db.user.findUnique({ where: { id: userId, status: 'ACTIVE' } })) ||
      (learnerId && !(await db.learner.findUnique({ where: { id: learnerId, archivedAt: null } })))
    )
      throw notFound()
    const actorId = currentUser(req).id
    const result = await db.$transaction(async (tx) => {
      const identity = alias ? { alias } : { learnerId: learnerId! }
      const subject = await tx.fnirsSubject.upsert({ where: identity, create: identity, update: {} })
      const key = { userId, subjectId: subject.id }
      const data = { view, collect, export: canExport, expiresAt, approvedBy: actorId }
      const row = await tx.fnirsGrant.upsert({
        where: { userId_subjectId: key },
        create: { ...key, ...data },
        update: data,
      })
      await tx.fnirsAudit.create({ data: { actorId, action: 'grant', objectId: row.id, detail: json(data) } })
      return row
    })
    return sendCreated(reply, result)
  })
  api.post('/learners/:id/consents', { schema: { body: consent, params } }, async (req, reply) => {
    const { id: learnerId } = req.params
    if (!(await db.learner.findUnique({ where: { id: learnerId, archivedAt: null } }))) throw notFound()
    const actorId = currentUser(req).id
    const row = await db.$transaction(async (tx) => {
      const subject = await tx.fnirsSubject.upsert({
        where: { learnerId },
        create: { learnerId },
        update: {},
      })
      const c = await tx.fnirsConsent.create({
        data: { subjectId: subject.id, ...req.body, approvedBy: actorId },
      })
      await tx.fnirsAudit.create({ data: { actorId, objectId: subject.id, action: 'consent:' + c.state } })
      return { state: c.state, expiresAt: c.expiresAt }
    })
    return sendCreated(reply, row)
  })
  api.get('/reference-versions', async (_, reply) => {
    const list = await db.fnirsReference.findMany({ orderBy: { createdAt: 'desc' } })
    return sendData(
      reply,
      list.map(({ metrics, ...r }) => ({ ...r, count: Object.keys(metrics as object).length })),
    )
  })
  api.get(
    '/reference-template',
    { schema: { querystring: z.strictObject({ mode: z.enum(['REST', 'TASK']) }) } },
    async (req, reply) => {
      if (!lab()) throw forbidden()
      return sendData(reply, example(req.query.mode, await pairs()))
    },
  )
  api.post(
    '/reference-versions',
    { schema: { body: z.strictObject({ manifest: manifestSchema, csv: z.string().max(1500000) }) } },
    async (req, reply) => {
      if (!lab()) throw forbidden('正式参考未通过现场核验')
      const { manifest, csv } = req.body
      const { metrics, scope } = parseLibrary(manifest, csv, await pairs())
      if (await db.fnirsReference.findUnique({ where: { version: manifest.version } }))
        throw conflict('版本已存在')
      const authorId = currentUser(req).id
      const row = await db.fnirsReference.create({
        data: {
          version: manifest.version,
          authorId,
          scope,
          state: 'VALIDATED',
          manifest: json(manifest),
          metrics: json(metrics),
        },
      })
      return sendCreated(reply, { id: row.id, count: Object.keys(metrics).length, state: row.state })
    },
  )
  api.post(
    '/reference-versions/:id/:action',
    {
      schema: {
        params: z.strictObject({ id, action: z.enum(['approve', 'activate', 'retire']) }),
        body: z.strictObject({ reason: z.string().trim().min(1).max(120) }),
      },
    },
    async (req, reply) => {
      if (!lab()) throw forbidden()
      const { id, action } = req.params,
        actorId = currentUser(req).id
      const result = await db.$transaction(
        async (tx) => {
          const r = await tx.fnirsReference.findUnique({ where: { id } })
          if (!r) throw notFound()
          const state = action === 'approve' ? 'APPROVED' : action === 'activate' ? 'ACTIVE' : 'RETIRED'
          if (
            !(action === 'approve'
              ? r.state === 'VALIDATED'
              : action === 'activate'
                ? ['APPROVED', 'RETIRED'].includes(r.state)
                : r.state === 'ACTIVE')
          )
            throw conflict('参考版本状态不允许此操作')
          if (action === 'activate') {
            if (!r.approvedBy) throw badRequest('未经审核')
            const old = await tx.fnirsReference.findUnique({ where: { activeScope: r.scope } })
            if (old) {
              await tx.fnirsReference.update({
                where: { id: old.id },
                data: { state: 'RETIRED', activeScope: null },
              })
              await tx.fnirsAudit.create({
                data: { actorId, objectId: old.id, action: 'replace', detail: json({ next: id }) },
              })
            }
          }
          const updated = await tx.fnirsReference.updateMany({
            where: { id, state: r.state },
            data: {
              state,
              activeScope: state === 'ACTIVE' ? r.scope : null,
              approvedBy: action === 'approve' ? actorId : r.approvedBy,
            },
          })
          if (!updated.count) throw conflict('版本已变化')
          await tx.fnirsAudit.create({ data: { actorId, objectId: id, action, detail: json(req.body) } })
          return { id, state }
        },
        { isolationLevel: 'Serializable' },
      )
      return sendData(reply, result)
    },
  )
}
