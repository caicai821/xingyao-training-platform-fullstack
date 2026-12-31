import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { FnirsSession } from '@prisma/client'
import { Readable } from 'node:stream'
import path from 'node:path'
import { stat, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import { currentUser } from '../middleware/auth.js'
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js'
import { buildPaginationMeta, readPage, resolvePagination } from '../utils/pagination.js'
import {
  channel,
  enabled,
  event,
  historySources,
  huichuangReplay,
  input,
  json,
  lab,
  memberSimulation,
  memberSources,
  metricKey,
  protocol,
  schedule,
  scope,
  type Capture,
  type Marker,
  type Protocol,
  type Summary,
} from '../services/fnirs/protocol.js'
import {
  installed,
  jobPath,
  live,
  pairs,
  read,
  root,
  reconcile,
  replayEndpoint,
  sha,
  start,
  templateInfo,
} from '../services/fnirs/jobs.js'
import { aligned, component, features, query, segment, series, trace } from '../services/fnirs/signals.js'
import { csvLine, qualityCsv, recordingCsv, recordingPage } from '../services/fnirs/recording.js'
import { selectHistory, type Report } from '../services/fnirs/reports.js'
import { comparisonData } from '../services/fnirs/comparison.js'
import { writePairNarrative, type PairRecord } from '../services/fnirs/narrative.js'
import { fnirsAdmin } from './fnirsAdmin.js'
import type { RouteDeps } from './types.js'
import { sendCreated, sendData } from './helpers.js'

const params = z.strictObject({ id: z.string().min(1).max(80) })
const page = z.strictObject({
  page: z.coerce.number().positive().int().optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
  data: z.literal('simulation').optional(),
})
const completedSimulation = { source: memberSimulation, state: 'COMPLETE' }
const versionOrder = { version: 'desc' } as const
function info(s: FnirsSession) {
  const { id, subjectId, state, mode, age, collectedAt, source, protocol, error, revision, exclusions } = s
  return { id, subjectId, state, mode, age, collectedAt, source, protocol, error, revision, exclusions }
}
export async function fnirsRoutes(app: FastifyInstance, deps: RouteDeps) {
  await app.register(
    async (scopeApp) => {
      const api = scopeApp.withTypeProvider<ZodTypeProvider>()
      const db = deps.prisma
      api.addHook('onRequest', async (_, reply) => {
        reply.header('Cache-Control', 'private, no-store')
      })
      api.addHook('preHandler', deps.requireAuth)
      api.addHook('onResponse', async (req, reply) => {
        if (!req.authUser) return
        const objectId = (req.params as { id?: string })?.id ?? '-'
        await db.fnirsAudit.create({
          data: {
            actorId: req.authUser.id,
            objectId,
            action: req.method + ' ' + req.routeOptions.url,
            detail: json({ status: reply.statusCode }),
          },
        })
      })
      await api.register((child) => fnirsAdmin(child, deps))
      const isAdmin = (req: FastifyRequest) => currentUser(req).role === 'ADMIN'
      type Permission = 'view' | 'collect' | 'export' | 'either'
      async function authorize(req: FastifyRequest, subjectId: string, permission: Permission) {
        const userId = currentUser(req).id
        if (isAdmin(req)) {
          const subject = await db.fnirsSubject.findUnique({ where: { id: subjectId } })
          if (!subject || (subject.alias && !lab())) throw notFound()
          if (permission === 'collect' && subject.learnerId) throw forbidden('实机与正式导入尚未通过现场验收')
          return { userId, view: true, member: !!subject.learnerId }
        }
        // 非管理员继续沿用原可见范围，管理员入口不读取逐人授权或同意记录。
        const grant = await db.fnirsGrant.findUnique({
          where: { userId_subjectId: { userId, subjectId } },
          include: {
            subject: {
              include: {
                learner: { select: { archivedAt: true } },
                consents: { orderBy: { createdAt: 'desc' }, take: 1 },
              },
            },
          },
        })
        if (
          !grant ||
          (!grant.view && !grant.collect) ||
          (grant.expiresAt && grant.expiresAt <= new Date()) ||
          grant.subject.learner?.archivedAt ||
          (grant.subject.alias && !lab())
        )
          throw notFound()
        if (permission !== 'either' && !grant[permission]) throw forbidden()
        if (grant.subject.learnerId) {
          const consent = grant.subject.consents[0]
          if (
            consent?.state !== 'GRANTED' ||
            (consent.expiresAt && consent.expiresAt <= new Date()) ||
            permission === 'collect'
          )
            throw forbidden()
        }
        return { ...grant, member: !!grant.subject.learnerId }
      }
      async function session(req: FastifyRequest, id: string, perm: Permission = 'view') {
        const s = await db.fnirsSession.findUnique({ where: { id } })
        if (!s) throw notFound()
        const grant = await authorize(req, s.subjectId, perm)
        if (s.source === memberSimulation) {
          if (!isAdmin(req) || !grant.member || s.state !== 'COMPLETE') throw notFound()
          if (perm === 'collect' || perm === 'export') throw forbidden()
        } else if (grant.member && !memberSources.includes(s.source)) throw notFound()
        if (!grant.view && s.operatorId !== grant.userId) throw notFound()
        if (!isAdmin(req) && perm === 'collect' && s.operatorId !== currentUser(req).id)
          throw forbidden('仅原操作人可操作本次采集')
        return { ...s, member: grant.member }
      }
      function sendCsv(reply: FastifyReply, filename: string, data: string | Readable) {
        return reply.type('text/csv;charset=utf-8')
          .header('Content-Disposition', 'attachment; filename="' + filename + '"')
          .send(data)
      }
      const segmentNumber = z.coerce.number().int().min(1).max(32)
      async function recording(s: FnirsSession, number: number) {
        if (s.source === huichuangReplay && !s.rawDigest) throw notFound('暂无此采集段的封存信号')
        const capture = await db.fnirsCapture.findFirst({
          where: { sessionId: s.id, phase: 'FORMAL' },
          select: { id: true, manifest: true },
          orderBy: { createdAt: 'desc' },
        })
        const seg = (capture?.manifest as Capture | undefined)?.segments.find((entry) => entry.segment === number)
        if (!capture || !seg) throw notFound('暂无此采集段的封存信号')
        const file = path.join(jobPath(s, capture.id), 'segment-' + number, 'signals.csv')
        const info = await stat(file).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') throw notFound('封存信号文件缺失')
          throw error
        })
        if (!info.isFile()) throw notFound('封存信号文件缺失')
        return { file, seg }
      }
      async function update(s: FnirsSession, from: string[], state: string, release = false) {
        if (!from.includes(s.state) || s.activeJob) throw conflict('测评阶段已变化')
        const res = await db.fnirsSession.updateMany({
          where: { id: s.id, updatedAt: s.updatedAt, state: s.state, activeJob: null },
          data: { state, deviceLock: release ? null : s.deviceLock },
        })
        if (!res.count) throw conflict('测评阶段已变化')
      }
      const sweep = async () => {
        const jobs = await db.fnirsSession.findMany({ where: { activeJob: { not: null } }, take: 32 })
        for (const s of jobs) await reconcile(db, s)
      }
      if (lab()) {
        let running = false
        const timer = setInterval(() => {
          if (running) return
          running = true
          void sweep()
            .catch(() => app.log.warn('近红外作业恢复扫描失败'))
            .finally(() => {
              running = false
            })
        }, 2000)
        timer.unref()
        api.addHook('onClose', async () => {
          clearInterval(timer)
        })
      }
      api.get('/learners', async (req, reply) => {
        if (isAdmin(req)) {
          const [members, aliases, simulations] = await Promise.all([
            db.learner.findMany({
              select: {
                id: true, name: true, code: true, archivedAt: true,
                fnirsSubject: {
                  select: {
                    id: true,
                    _count: {
                      select: { sessions: { where: { source: { in: memberSources }, rawDigest: { not: null } } } },
                    },
                  },
                },
              },
              orderBy: { code: 'asc' },
            }),
            lab()
              ? db.fnirsSubject.findMany({
                  where: { alias: { not: null }, learnerId: null },
                  orderBy: { alias: 'asc' },
                })
              : [],
            db.fnirsSession.findMany({
              where: completedSimulation,
              distinct: ['subjectId'],
              select: { subjectId: true },
            }),
          ])
          const withSimulation = new Set(simulations.map((s) => s.subjectId))
          return sendData(reply, [
            ...members
              .sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt))
              .map((m) => ({
                id: 'member.' + m.id,
                name: m.name,
                code: m.code,
                archived: !!m.archivedAt,
                synthetic: false,
                view: true,
                collect: false,
                export: true,
                recordedCount: m.fnirsSubject?._count.sessions ?? 0,
                hasSimulation: m.fnirsSubject != null && withSimulation.has(m.fnirsSubject.id),
              })),
            ...aliases.map((a) => ({
              id: a.id,
              name: a.alias,
              synthetic: true,
              view: true,
              collect: true,
              export: true,
            })),
          ])
        }
        const rows = await db.fnirsGrant.findMany({
          where: {
            userId: currentUser(req).id,
            AND: [
              { OR: [{ view: true }, { collect: true }] },
              { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
            ],
          },
          include: { subject: { include: { learner: { select: { name: true, archivedAt: true } } } } },
        })
        return sendData(
          reply,
          rows
            .filter((r) => !r.subject.learner?.archivedAt && (!r.subject.alias || lab()))
            .map((r) => ({
              id: r.subjectId,
              name: r.subject.alias || r.subject.learner?.name,
              synthetic: !!r.subject.alias,
              view: r.view,
              collect: r.collect,
              export: r.export,
            })),
        )
      })
      api.get('/devices/status', async (_, reply) => {
        const available = installed()
        const replay = available && !!replayEndpoint()
        const locks = await db.fnirsSession.findMany({
          where: { deviceLock: { in: replay ? ['LOOPBACK', huichuangReplay] : ['LOOPBACK'] } },
          select: { deviceLock: true },
        })
        return sendData(reply, {
          device: '慧创 NirScan',
          verified: false,
          lab: lab(),
          installed: available,
          template: await templateInfo(),
          busy: locks.some((row) => row.deviceLock === 'LOOPBACK'),
          replay,
          replayBusy: locks.some((row) => row.deviceLock === huichuangReplay),
        })
      })
      api.get('/protocols', async (_, reply) =>
        sendData(
          reply,
          lab()
            ? ['REST', 'TASK']
                .filter((m) => enabled(m as 'REST' | 'TASK'))
                .map((mode) =>
                  protocol(
                    input.parse({
                      requestId: '00000000-0000-4000-8000-000000000001',
                      mode,
                      age: 8,
                      source: 'LOOPBACK',
                    }),
                  ),
                )
            : [],
        ),
      )
      api.get('/learners/:id/sessions', { schema: { params, querystring: page } }, async (req, reply) => {
        const subjectId = req.params.id
        const range = resolvePagination(req.query)
        const simulation = req.query.data === 'simulation'
        if (simulation && !(isAdmin(req) && subjectId.startsWith('member.'))) throw notFound()
        if (isAdmin(req) && subjectId.startsWith('member.')) {
          const member = await db.learner.findUnique({
            where: { id: subjectId.slice(7) },
            select: { fnirsSubject: { select: { id: true } } },
          })
          if (!member) throw notFound()
          if (!member.fnirsSubject) return sendData(reply, [], buildPaginationMeta(0, range))
          return listSessions(reply, range, member.fnirsSubject.id, true, currentUser(req).id, true, simulation)
        }
        const grant = await authorize(req, subjectId, 'either')
        return listSessions(reply, range, subjectId, grant.view, grant.userId, grant.member)
      })
      async function listSessions(
        reply: FastifyReply,
        range: ReturnType<typeof resolvePagination>,
        subjectId: string,
        view: boolean,
        userId: string,
        member: boolean,
        simulation = false,
      ) {
        const where = {
          subjectId,
          operatorId: view ? undefined : userId,
          ...(simulation ? completedSimulation : { source: member ? { in: memberSources } : { not: memberSimulation } }),
        }
        const rows = await readPage(
          range,
          (r) =>
            db.fnirsSession.findMany({
              where,
              ...r,
              orderBy: { collectedAt: 'desc' },
              include: {
                analyses: { take: 1, orderBy: versionOrder, select: { version: true, revision: true } },
              },
            }),
          () => db.fnirsSession.count({ where }),
        )
        return sendData(
          reply,
          rows.items.map((s) => ({ ...info(s), latest: s.analyses[0], own: s.operatorId === userId })),
          buildPaginationMeta(rows.total, range),
        )
      }
      api.post('/learners/:id/sessions', { schema: { params, body: input } }, async (req, reply) => {
        const subjectId = req.params.id
        const grant = await authorize(req, subjectId, 'collect')
        const { age, mode, requestId, source, collectedAt } = req.body
        if (source === huichuangReplay && (grant.member || !replayEndpoint()))
          throw forbidden('慧创设备回放仅在本机隔离验收环境启用')
        const operatorId = grant.userId
        const p = protocol(req.body)
        if (mode !== 'UNKNOWN' && !enabled(mode)) throw forbidden('此模式已停用')
        const existing = await db.fnirsSession.findUnique({
          where: { operatorId_requestId: { operatorId, requestId } },
        })
        if (existing) {
          if (
            existing.subjectId !== subjectId ||
            existing.source !== source ||
            existing.mode !== mode ||
            existing.age !== age ||
            scope(existing.protocol as unknown as Protocol, age) !== scope(p, age)
          )
            throw conflict('请求编号冲突')
          return sendData(reply, info(existing))
        }
        const lock = source === 'LOOPBACK' || source === huichuangReplay ? source : null
        if (lock && (await db.fnirsSession.findUnique({ where: { deviceLock: lock } })))
          throw conflict('设备已占用')
        if (
          source === 'SAMPLE' &&
          (await db.fnirsSession.findFirst({ where: { source, rawDigest: { not: null } } }))
        )
          throw conflict('样本已入档，请查看原测评')
        const row = await db.fnirsSession.create({
          data: {
            subjectId,
            operatorId,
            age,
            mode,
            requestId,
            source,
            deviceLock: lock,
            protocol: json(p),
            collectedAt: collectedAt ?? new Date(),
            state: 'PREPARED',
          },
        })
        return sendCreated(reply, info(row))
      })
      api.get('/sessions/:id/status', { schema: { params } }, async (req, reply) => {
        let s = await session(req, req.params.id, 'either')
        if (s.activeJob) {
          await reconcile(db, s)
          s = await session(req, s.id, 'either')
        }
        const captures = await db.fnirsCapture.findMany({
          where: { sessionId: s.id },
          orderBy: { createdAt: 'asc' },
        })
        const versions = await db.fnirsAnalysis.findMany({
          where: { sessionId: s.id },
          orderBy: versionOrder,
          select: { version: true, createdAt: true, revision: true },
        })
        const last = await db.fnirsEvent.aggregate({ where: { sessionId: s.id }, _max: { sequence: true } })
        return sendData(reply, {
          ...info(s),
          versions,
          sequence: last._max.sequence ?? 0,
          own: isAdmin(req) || s.operatorId === currentUser(req).id,
          captures: captures.map((c) => ({
            id: c.id,
            checks: c.checks,
            phase: c.phase,
            createdAt: c.createdAt,
            manifest: c.manifest,
          })),
          schedule: s.mode === 'TASK' && s.source === 'LOOPBACK' ? schedule(s.protocol as unknown as Protocol) : [],
        })
      })
      api.post(
        '/sessions/:id/preview',
        { schema: { params, body: z.strictObject({ bad: z.array(channel).max(48).default([]) }) } },
        async (req, reply) => {
          const s = await session(req, req.params.id, 'collect')
          if (!s.deviceLock || !['PREPARED', 'REVIEW', 'READY'].includes(s.state))
            throw conflict('不可重复预采集')
          return sendCreated(reply, await start(db, s, 'PREVIEW', req.body))
        },
      )
      api.post(
        '/sessions/:id/preview/finish',
        { schema: { params, body: z.strictObject({}).optional() } },
        async (req, reply) => {
          const s = await session(req, req.params.id, 'collect')
          const last = await db.fnirsCapture.findFirst({
            where: { sessionId: s.id },
            orderBy: { createdAt: 'desc' },
          })
          if (
            !last ||
            !(last.manifest as unknown as Capture).complete ||
            !(last.checks as { ok: boolean }[]).some((c) => c.ok)
          )
            throw conflict('无可继续项目，请重新检查佩戴')
          await update(s, ['REVIEW'], 'READY')
          return sendData(reply, { state: 'READY' })
        },
      )
      api.post(
        '/sessions/:id/formal',
        {
          schema: {
            params,
            body: z.strictObject({
              snapshot: z.string().optional(),
              bad: z.array(channel).max(48).default([]),
              cut: z.number().int().min(0).max(10000).default(0),
            }),
          },
        },
        async (req, reply) => {
          const s = await session(req, req.params.id, 'collect')
          const p = s.protocol as unknown as Protocol
          if (s.source === 'LOOPBACK' || s.source === huichuangReplay) {
            const last = await db.fnirsCapture.findFirst({
              where: { sessionId: s.id },
              orderBy: { createdAt: 'desc' },
            })
            if (
              !s.deviceLock ||
              s.state !== 'READY' ||
              !last ||
              last.id !== req.body.snapshot ||
              Date.now() - last.createdAt.getTime() > 600000
            )
              throw conflict('请先完成最新预采集复查')
            const catalog = await pairs()
            const probes = (last.manifest as unknown as Capture).segments[0].probes
            if (probes.some((q, i) => catalog[i] !== 'S' + q.source + '-D' + q.detector))
              throw conflict('预采集布局不匹配')
            p.executed = (last.checks as { ok: boolean; id: string }[]).filter((c) => c.ok).map((c) => c.id)
            if (p.mode === 'TASK' && p.executed.length === 1) p.duration = p.baseline + 120
          } else if (s.state !== 'PREPARED' || s.source === 'UPLOAD') throw conflict('正式接收阶段不符')
          return sendCreated(reply, await start(db, s, 'FORMAL', { ...req.body, protocol: p }))
        },
      )
      api.post('/sessions/:id/artifacts', { schema: { params } }, async (req, reply) => {
        const s = await session(req, req.params.id, 'collect')
        if (s.source !== 'UPLOAD' || s.state !== 'PREPARED') throw conflict('测评不接受文件')
        const f = await req.file({ limits: { files: 1, fileSize: 64 * 1024 * 1024 } })
        if (!f || !f.filename.toLowerCase().endsWith('.bin')) throw badRequest('仅支持 BIN 文件')
        const bytes = await f.toBuffer()
        if (
          f.file.truncated ||
          bytes.length < 5392 ||
          bytes.readUInt32BE() !== 0xaebfcedf ||
          bytes.readUInt32BE(4) !== 5392 ||
          bytes.readUInt32BE(52) !== 730 ||
          bytes.readUInt32BE(56) !== 808 ||
          bytes.readUInt32BE(60) !== 850
        )
          throw badRequest('文件不完整或波长与 730、808、850 nm 不匹配')
        if (await db.fnirsSession.findUnique({ where: { rawDigest: sha(bytes) } }))
          throw conflict('重复来源，暂停入档')
        if (s.mode !== 'UNKNOWN') {
          const p = s.protocol as unknown as Protocol
          const trusted = await read<Protocol & { age: number }>(
            path.join(root(), 'fixtures', sha(bytes) + '.json'),
          ).catch(() => null)
          if (
            !trusted ||
            trusted.mode !== s.mode ||
            trusted.baseline !== p.baseline ||
            trusted.eyes !== p.eyes ||
            trusted.posture !== p.posture ||
            trusted.age !== s.age
          )
            throw badRequest('无匹配的合成采集凭据，请以信号复核方式导入')
        }
        return sendCreated(reply, await start(db, s, 'FORMAL', { bytes }))
      })
      api.get('/sessions/:id/live', { schema: { params, querystring: query } }, async (req, reply) => {
        const s = await session(req, req.params.id, 'collect')
        const last = await db.fnirsCapture.findFirst({
          where: { sessionId: s.id },
          orderBy: { createdAt: 'desc' },
        })
        const id = ['PREVIEW', 'FORMAL'].includes(s.state) ? s.activeJob : last?.id
        return sendData(reply, id ? await live(s, id, req.query.channel, Number(req.query.wave)) : null)
      })
      api.post(
        '/sessions/:id/finish',
        { schema: { params, body: z.strictObject({}).optional() } },
        async (req, reply) => {
          const s = await session(req, req.params.id, 'collect')
          if (s.activeJob && ['FORMAL', 'PREVIEW'].includes(s.state)) {
            await writeFile(path.join(jobPath(s, s.activeJob), 'stop'), '')
            return sendData(reply, { state: 'STOPPING' })
          }
          await update(s, ['PREPARED', 'REVIEW', 'READY'], 'CANCELLED', true)
          return sendData(reply, { state: 'CANCELLED' })
        },
      )
      api.post(
        '/sessions/:id/analyze',
        { schema: { params, body: z.strictObject({}).optional() } },
        async (req, reply) => {
          const s = await session(req, req.params.id, 'collect')
          if (!['SEALED', 'COMPLETE', 'FAILED'].includes(s.state) || !s.rawDigest)
            throw conflict('请先封存正式数据')
          if (s.mode !== 'UNKNOWN' && !enabled(s.mode as 'REST' | 'TASK')) throw forbidden()
          return sendCreated(reply, await start(db, s, 'ANALYSIS'))
        },
      )
      api.post(
        '/sessions/:id/events',
        {
          schema: {
            params,
            body: z.strictObject({
              sequence: z.number().int().min(1).max(1000000),
              event,
            }),
          },
        },
        async (req, reply) => {
          const s = await session(req, req.params.id, 'collect')
          const { sequence, event: e } = req.body
          if (!['FORMAL', 'SEALED', 'COMPLETE', 'FAILED'].includes(s.state))
            throw conflict('此时不能补记事件')
          if (
            (s.mode !== 'TASK' &&
              ['STIMULUS', 'ANSWER', 'END', 'PROMPT', 'PROXY', 'TOLD'].includes(e.kind)) ||
            (s.mode === 'TASK' && e.kind === 'REST')
          )
            throw badRequest('事件与模式不符')
          const payload = { ...e, clock: 'BROWSER_UNVERIFIED' }
          await db.$transaction(async (tx) => {
            const last = await tx.fnirsEvent.findFirst({
              where: { sessionId: s.id },
              orderBy: { sequence: 'desc' },
            })
            if (last && sequence <= last.sequence) {
              const existing = await tx.fnirsEvent.findUnique({
                where: { sessionId_sequence: { sessionId: s.id, sequence } },
              })
              if (
                !existing ||
                !Object.entries(payload).every(
                  ([k, v]) => (existing.payload as Record<string, unknown>)[k] === v,
                ) ||
                Object.keys(existing.payload as object).length !== Object.keys(payload).length
              )
                throw conflict('事件序号冲突')
              return
            }
            if (sequence !== (last?.sequence ?? 0) + 1) throw conflict('事件序号不连续')
            const changed = await tx.fnirsSession.updateMany({
              where: { id: s.id, revision: s.revision, state: s.state },
              data: { revision: { increment: 1 } },
            })
            if (!changed.count) throw conflict('事件发生冲突，请重试')
            await tx.fnirsEvent.create({
              data: { sessionId: s.id, actorId: currentUser(req).id, sequence, payload: json(payload) },
            })
          })
          return sendData(reply, { sequence })
        },
      )
      api.post(
        '/sessions/:id/exclusions',
        {
          schema: {
            params,
            body: z.strictObject({
              exclusions: z
                .array(z.strictObject({ channel, reason: z.string().trim().min(1).max(120) }))
                .max(48),
            }),
          },
        },
        async (req, reply) => {
          const s = await session(req, req.params.id, 'collect')
          if (!['SEALED', 'COMPLETE', 'FAILED'].includes(s.state)) throw conflict('请等待接收或分析结束')
          await db.fnirsSession.update({
            where: { id: s.id, state: s.state, revision: s.revision },
            data: { revision: { increment: 1 }, exclusions: json(req.body.exclusions) },
          })
          return sendData(reply, { revision: s.revision + 1 })
        },
      )
      api.get('/sessions/:id/pair-report', {
        schema: {
          params,
          querystring: z.strictObject({
            other: params.shape.id,
            narrative: z.literal('1').optional(),
          }),
        },
      }, async (req, reply) => {
        const first = await session(req, req.params.id)
        const second = await session(req, req.query.other)
        if (first.subjectId !== second.subjectId ||
            (first.source === memberSimulation) !== (second.source === memberSimulation)) throw notFound()
        if (first.id === second.id) throw badRequest('请选择两次不同的测评')
        const records = [first, second].sort((a,b) => a.collectedAt.getTime() - b.collectedAt.getTime())
        const data = []
        for (const s of records) {
          // 模拟报告限管理员，原始 CSV 接口仍禁止模拟数据导出。
          if (s.source !== memberSimulation) await authorize(req, s.subjectId, 'export')
          if (s.state !== 'COMPLETE') throw conflict('请先完成两次离线分析')
          const analysis = await db.fnirsAnalysis.findFirst({ where: { sessionId: s.id }, orderBy: versionOrder })
          if (!analysis || analysis.revision !== s.revision) throw conflict('测评已修改，请先重新分析')
          data.push(await comparisonData(s, analysis))
        }
        if (req.query.narrative !== '1') return sendData(reply, data)
        const result = await writePairNarrative({
          records: data as unknown as PairRecord[],
          provider: deps.config.sharedLlmProvider,
          enabled: enabled('NARRATIVE'),
        })
        if (result.error) req.log.warn({ reason: result.error }, '近红外对比报告智能解读已回退规则文案')
        return sendData(reply, { records: data, narrative: result.narrative })
      })
      api.get('/sessions/:id/frames', {
        schema: {
          params,
          querystring: page.extend({
            segment: segmentNumber.default(1),
            channel: z.coerce.number().pipe(channel).default(1),
            pageSize: z.coerce.number().int().min(1).max(100).default(50),
          }),
        },
      }, async (req, reply) => {
        const s = await session(req, req.params.id)
        const q = req.query
        const { file, seg } = await recording(s, q.segment)
        const offset = ((q.page ?? 1) - 1) * q.pageSize
        const frames = offset < seg.frames ? await recordingPage(file, q.segment, q.channel, offset, q.pageSize) : []
        return sendData(reply, { frames, total: seg.frames })
      })
      api.get('/sessions/:id/signals.csv', {
        schema: { params, querystring: z.strictObject({ segment: segmentNumber.default(1) }) },
      }, async (req, reply) => {
        const s = await session(req, req.params.id, 'export')
        const number = req.query.segment
        const { file } = await recording(s, number)
        return sendCsv(reply, 'signals-segment-' + number + '.csv', Readable.from(recordingCsv(file, number, s.source)))
      })
      api.get('/sessions/:id/quality.csv', {
        schema: {
          params,
          querystring: z.strictObject({
            segment: segmentNumber.default(1),
            version: z.coerce.number().int().positive().optional(),
          }),
        },
      }, async (req, reply) => {
        const s = await session(req, req.params.id, 'export')
        const q = req.query
        const a = await db.fnirsAnalysis.findFirst({
          where: { sessionId: s.id, version: q.version },
          orderBy: versionOrder,
        })
        if (!a) throw notFound('暂无此版本的离线结果')
        return sendCsv(reply, 'quality-segment-' + q.segment + '-v' + a.version + '.csv',
          qualityCsv(segment(a.summary as unknown as Summary, q), s.source, a.version),
        )
      })
      for (const endpoint of ['events', 'events.csv']) {
        api.get(
          '/sessions/:id/' + endpoint,
          {
            schema: {
              params,
              querystring: z.strictObject({
                filter: z.enum(['all', 'manual', 'automatic', 'error']).default('all'),
                segment: segmentNumber.optional(),
              }),
            },
          },
          async (req, reply) => {
            const csv = endpoint === 'events.csv'
            const s = await session(req, req.params.id, csv ? 'export' : 'view')
            const list = await db.fnirsEvent.findMany({
              where: { sessionId: s.id },
              orderBy: { sequence: 'asc' },
            })
            const rows = list
              .map((r) => {
                const e = r.payload as unknown as Marker
                return {
                  ...e,
                  sequence: r.sequence,
                  receivedAt: r.receivedAt,
                  actorId: r.actorId,
                  index: null,
                  frame: null,
                  offsetMs: null,
                }
              })
              .filter(
                (e) =>
                  (!s.member || s.source === memberSimulation || e.clock !== 'SYNTHETIC_SYNC') &&
                  (req.query.segment === undefined || e.segment === req.query.segment) &&
                  (req.query.filter === 'all' || (req.query.filter === 'error'
                    ? ['ABORT', 'INTERRUPT', 'DISTURBANCE'].includes(e.kind)
                    : (req.query.filter === 'automatic') === (e.clock === 'SYNTHETIC_SYNC'))),
              )
            if (!csv) return sendData(reply, rows)
            const fields = [
              'sequence',
              'segment',
              'kind',
              'time',
              'end',
              'task',
              'round',
              'trial',
              'shape',
              'expected',
              'action',
              'atMs',
              'clock',
              'index',
              'frame',
              'offsetMs',
              'receivedAt',
              'actorId',
            ] as const
            return sendCsv(reply, req.query.segment ? 'events-segment-' + req.query.segment + '.csv' : 'events.csv',
              csvLine(fields) + rows.map((r) =>
                csvLine(fields.map((key) => key === 'receivedAt' ? r.receivedAt.toISOString() : r[key] as string | number | null)),
              ).join(''),
            )
          },
        )
      }
      for (const endpoint of ['report', 'comparison', 'series', 'features', 'trace']) {
        api.get(
          '/sessions/:id/' + endpoint,
          { schema: { params, querystring: query } },
          async (req, reply) => {
            const q = req.query
            const s = await session(req, req.params.id)
            const a = await db.fnirsAnalysis.findFirst({
              where: { sessionId: s.id, version: q.version },
              orderBy: versionOrder,
            })
            if (!a) throw notFound('暂无此版本的离线结果')
            const folder = jobPath(s, a.id)
            const summary = a.summary as unknown as Summary
            const seg = segment(summary, q)
            if (endpoint === 'series') return sendData(reply, await series(folder, summary, q))
            if (endpoint === 'trace') return sendData(reply, await trace(folder, summary, q))
            if (endpoint === 'features') {
              const snapshot = a.snapshot as unknown as { events: Marker[] }
              return sendData(reply, await features(folder, summary, q, snapshot.events))
            }
            if (q.stage !== 'final') throw badRequest('仅可比较同口径的离线最终浓度')
            if (q.item && s.mode !== 'UNKNOWN' && (q.item === 'REST') !== (s.mode === 'REST'))
              throw badRequest('指标与测评模式不一致')
            const report = a.report as unknown as Report
            let old: string | undefined
            if (q.segment === 1 && q.historySessionId) old = await selectHistory(db, s, report, q.historySessionId)
            const qc = seg.channels[q.channel - 1]
            const items = seg.metrics
              .filter((m) => m.channel === q.channel)
              .map((m) => {
                const key = metricKey(m, component(q), qc)
                const result = q.segment === 1 ? report.results[key] : null
                return { key, ...m, ...result }
              })
            const row = items.find((r) => r.item === q.item)
            if (!old && row?.historyId) {
              const prev = await db.fnirsAnalysis.findFirst({
                where: {
                  sessionId: row.historyId,
                  createdAt: { lte: a.createdAt },
                  session: {
                    subjectId: s.subjectId,
                    source: historySources(s.source),
                  },
                },
                orderBy: versionOrder,
              })
              old = prev?.id
            }
            const current = row?.value != null ? await aligned(folder, q) : null
            const previousFolder = old && row?.historyId ? jobPath({ ...s, id: row.historyId }, old) : null
            const previous =
              current && previousFolder && row?.previous != null ? await aligned(previousFolder, q) : null
            const snapshot = a.snapshot as { behavior?: { segment?: number }[] }
            return sendData(reply, {
              source: s.source,
              version: a.version,
              stale: s.revision !== a.revision,
              reference: q.segment === 1 ? report.reference : null,
              rule: report.rule,
              channels: seg.channels,
              segment: { ...seg, channels: undefined, metrics: undefined },
              processing: summary.version,
              provenance: {
                toolkit: summary.version,
                hz: summary.hz ?? seg.nominalHz ?? null,
                numpy: summary.numpy ?? null,
                scipy: summary.scipy ?? null,
                homer3: seg.homer3 ?? null,
                extinction: seg.extinction ?? null,
                extinctionSource: seg.extinctionSource ?? null,
                minimumFilterSamples: seg.minimumFilterSamples ?? null,
                settings: seg.settings ?? null,
                inputHash: seg.inputHash ?? null,
                layout: seg.layout ?? null,
              },
              items,
              current,
              previous,
              behavior: snapshot.behavior?.filter((entry) =>
                entry.segment === q.segment || (entry.segment == null && summary.segments.length === 1),
              ),
              segments: summary.segments.map((v) => v.segment),
            })
          },
        )
      }
    },
    { prefix: '/fnirs' },
  )
}
