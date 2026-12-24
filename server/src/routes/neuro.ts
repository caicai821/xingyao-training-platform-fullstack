import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { currentUser } from '../middleware/auth.js'
import { idParamsSchema } from '../schemas/index.js'
import {
  neuroFindingDefinitionListQuery,
  neuroRecordCreateSchema,
  neuroRecordListQuery,
  neuroRecordUpdateSchema,
  neuroRecordVoidSchema,
} from '../schemas/neuro.js'
import {
  activateNeuroRecord,
  createNeuroRecord,
  getNeuroMappedKeys,
  getNeuroRecord,
  listAllNeuroRecords,
  listNeuroFindingDefinitions,
  listNeuroRecords,
  updateNeuroRecord,
  voidNeuroRecord,
} from '../services/neuroRecords.js'
import { serializeNeuroFindingDefinition, serializeNeuroRecord } from '../utils/neuroSerializers.js'
import { sendCreated, sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

export async function neuroRoutes(app: FastifyInstance, deps: RouteDeps) {
  const server = app.withTypeProvider<ZodTypeProvider>()
  const serializerOptions = { publicBaseUrl: deps.config.publicBaseUrl }

  server.get(
    '/neuro/finding-definitions',
    {
      schema: {
        tags: ['神经评估'],
        summary: '神经评估指标目录',
        querystring: neuroFindingDefinitionListQuery,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const items = await listNeuroFindingDefinitions(deps.prisma, request.query.modality)
      return sendData(reply, items.map(serializeNeuroFindingDefinition))
    },
  )

  server.get(
    '/learners/:id/neuro-records',
    {
      schema: {
        tags: ['神经评估'],
        summary: '学员的神经评估与训练记录列表',
        params: idParamsSchema,
        querystring: neuroRecordListQuery,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const records = await listNeuroRecords(deps.prisma, request.params.id, {
        modality: request.query.modality,
      })
      const mappedKeys = await getNeuroMappedKeys(deps.prisma)
      return sendData(
        reply,
        records.map((record) => serializeNeuroRecord(record, serializerOptions, mappedKeys)),
      )
    },
  )

  server.post(
    '/learners/:id/neuro-records',
    {
      schema: {
        tags: ['神经评估'],
        summary: '创建神经评估报告草稿',
        params: idParamsSchema,
        body: neuroRecordCreateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const record = await createNeuroRecord(deps.prisma, request.params.id, request.body, actor.id)
      const mappedKeys = await getNeuroMappedKeys(deps.prisma, record.modality as 'fnirs' | 'bci')
      return sendCreated(reply, serializeNeuroRecord(record, serializerOptions, mappedKeys))
    },
  )

  server.get(
    '/neuro-records',
    {
      schema: {
        tags: ['神经评估'],
        summary: '全部神经评估与训练记录列表',
        querystring: neuroRecordListQuery,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const records = await listAllNeuroRecords(deps.prisma, {
        modality: request.query.modality,
      })
      const mappedKeys = await getNeuroMappedKeys(deps.prisma)
      return sendData(
        reply,
        records.map((record) => serializeNeuroRecord(record, serializerOptions, mappedKeys)),
      )
    },
  )

  server.get(
    '/neuro-records/:id',
    {
      schema: {
        tags: ['神经评估'],
        summary: '神经评估报告详情',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const record = await getNeuroRecord(deps.prisma, request.params.id)
      const mappedKeys = await getNeuroMappedKeys(deps.prisma)
      return sendData(reply, serializeNeuroRecord(record, serializerOptions, mappedKeys))
    },
  )

  server.patch(
    '/neuro-records/:id',
    {
      schema: {
        tags: ['神经评估'],
        summary: '保存草稿或更正已生效报告',
        description: '草稿直接更新；已生效报告更新时会生成修订版本；已作废报告不可修改。',
        params: idParamsSchema,
        body: neuroRecordUpdateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const record = await updateNeuroRecord(deps.prisma, request.params.id, request.body, actor.id)
      const mappedKeys = await getNeuroMappedKeys(deps.prisma)
      return sendData(reply, serializeNeuroRecord(record, serializerOptions, mappedKeys))
    },
  )

  server.post(
    '/neuro-records/:id/activate',
    {
      schema: {
        tags: ['神经评估'],
        summary: '发布神经评估报告使其生效',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const record = await activateNeuroRecord(deps.prisma, request.params.id, actor.id)
      const mappedKeys = await getNeuroMappedKeys(deps.prisma)
      return sendData(reply, serializeNeuroRecord(record, serializerOptions, mappedKeys))
    },
  )

  server.post(
    '/neuro-records/:id/void',
    {
      schema: {
        tags: ['神经评估'],
        summary: '作废神经评估报告（保留审计与修订记录）',
        params: idParamsSchema,
        body: neuroRecordVoidSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const record = await voidNeuroRecord(
        deps.prisma,
        request.params.id,
        request.body.reason,
        actor.id,
      )
      const mappedKeys = await getNeuroMappedKeys(deps.prisma)
      return sendData(reply, serializeNeuroRecord(record, serializerOptions, mappedKeys))
    },
  )
}
