import type { FastifyInstance } from 'fastify'
import type { MultipartFile } from '@fastify/multipart'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { currentUser } from '../middleware/auth.js'
import {
  evidenceCreateSchema,
  evidenceListQuery,
  fusionOverrideSchema,
  idParamsSchema,
  interactionEvidenceCreateSchema,
  observationKindSchema,
  paginationQuery,
  questionnaireResultCreateSchema,
} from '../schemas/index.js'
import {
  analyzeSample,
  applyOverride,
  createEvidence,
  createInteractionEvidence,
  createSample,
  listEvidences,
  listFusions,
  listProfileFeedbacks,
  listSamples,
} from '../services/evidence.js'
import { applyInteractionFeedback } from '../services/profileFeedback.js'
import { refreshProfileFromFusion } from '../services/profilePipeline.js'
import { applyQuestionnaireResult } from '../services/questionnaire.js'
import { saveEvidenceUpload } from '../services/uploads.js'
import { badRequest } from '../utils/errors.js'
import { buildPaginationMeta, resolvePagination } from '../utils/pagination.js'
import {
  serializeAbilityEvidence,
  serializeFusion,
  serializeFusionOverride,
  serializeInteractionEvidence,
  serializeObservationSample,
  serializeProfileFeedback,
} from '../utils/serializers.js'
import { sendCreated, sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

const learnerQuerySchema = z.object({
  ...paginationQuery,
  learnerId: z.string().min(1).max(64).optional(),
})

const learnerPageQuerySchema = z.object({ ...paginationQuery })

/** 读取第一个文件分片之前已解析的表单字段 */
function readFormFields(part: MultipartFile): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(part.fields ?? {})) {
    const item = Array.isArray(value) ? value[0] : value
    if (item && item.type === 'field' && item.value !== undefined && item.value !== null) {
      result[key] = String(item.value)
    }
  }
  return result
}

export async function evidenceRoutes(app: FastifyInstance, deps: RouteDeps) {
  const server = app.withTypeProvider<ZodTypeProvider>()

  server.get(
    '/evidence',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '能力证据列表',
        querystring: evidenceListQuery,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const pagination = resolvePagination(request.query)
      const { items, total } = await listEvidences(
        deps.prisma,
        {
          learnerId: request.query.learnerId,
          source: request.query.source,
          status: request.query.status,
        },
        pagination,
      )
      return sendData(
        reply,
        items.map(serializeAbilityEvidence),
        buildPaginationMeta(total, pagination),
      )
    },
  )

  server.post(
    '/evidence',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '写入一条能力证据',
        body: evidenceCreateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const created = await createEvidence(deps.prisma, request.body)
      return sendCreated(reply, serializeAbilityEvidence(created))
    },
  )

  server.get(
    '/observation-samples',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '观察样本列表',
        querystring: learnerQuerySchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const pagination = resolvePagination(request.query)
      const { items, total } = await listSamples(
        deps.prisma,
        request.query.learnerId,
        pagination,
      )
      return sendData(
        reply,
        items.map(serializeObservationSample),
        buildPaginationMeta(total, pagination),
      )
    },
  )

  server.post(
    '/observation-samples',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '上传观察样本（multipart）',
        description:
          '表单字段 learnerId / kind / guardianConsent 需位于 file 之前；guardianConsent=false 且强制同意时返回 403。',
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const part = await request.file({
        limits: { fileSize: deps.config.maxEvidenceUploadBytes },
      })
      if (!part) throw badRequest('请选择要上传的证据文件')
      const fields = readFormFields(part)
      const kind = observationKindSchema.safeParse(fields.kind)
      if (!kind.success) {
        part.file.resume()
        throw badRequest('kind 必须为 handwriting_image / speech_audio / motion_video / interaction_log')
      }
      if (!fields.learnerId) {
        part.file.resume()
        throw badRequest('请提供 learnerId')
      }
      const actor = currentUser(request)
      const guardianConsent = fields.guardianConsent === 'true'
      const file = await saveEvidenceUpload(
        deps.prisma,
        deps.config,
        actor.id,
        part,
        { guardianConsent, category: fields.category },
      )
      const sample = await createSample(
        deps.prisma,
        deps.config,
        actor.id,
        {
          learnerId: fields.learnerId,
          kind: kind.data,
          fileId: file.id,
          guardianConsent,
        },
      )
      return sendCreated(reply, serializeObservationSample(sample))
    },
  )

  server.post(
    '/observation-samples/:id/analyze',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '分析观察样本',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const { sample, result } = await analyzeSample(
        deps.prisma,
        deps.providers,
        deps.config,
        request.params.id,
      )
      let profileId: string | undefined
      let profileWarning: string | undefined
      if (result.status === 'succeeded') {
        try {
          const profile = await refreshProfileFromFusion(
            deps.prisma,
            deps.providers,
            sample.learnerId,
            {
              trigger: 'AUTO',
              actorId: actor.id,
              tauDays: deps.config.fusionDecayTauDays,
            },
          )
          profileId = profile.id
        } catch (error) {
          profileWarning =
            error instanceof Error ? error.message : '能力画像自动更新失败'
        }
      }
      return sendData(reply, {
        sample: serializeObservationSample(sample),
        result,
        profileId,
        profileWarning,
      })
    },
  )

  server.get(
    '/learners/:id/fusions',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '指定学员的融合评分列表',
        params: idParamsSchema,
        querystring: learnerPageQuerySchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const pagination = resolvePagination(request.query)
      const { items, total } = await listFusions(deps.prisma, request.params.id, pagination)
      return sendData(reply, items.map(serializeFusion), buildPaginationMeta(total, pagination))
    },
  )

  server.get(
    '/learners/:id/profile-feedbacks',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '指定学员的画像反馈列表',
        params: idParamsSchema,
        querystring: learnerPageQuerySchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const pagination = resolvePagination(request.query)
      const { items, total } = await listProfileFeedbacks(
        deps.prisma,
        request.params.id,
        pagination,
      )
      return sendData(
        reply,
        items.map(serializeProfileFeedback),
        buildPaginationMeta(total, pagination),
      )
    },
  )

  server.post(
    '/interaction-evidence',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '上报交互证据并触发画像反馈闭环',
        description:
          'idempotencyKey 唯一；重复上报返回既有结果，不重复叠加画像修订。',
        body: interactionEvidenceCreateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const { evidence } = await createInteractionEvidence(
        deps.prisma,
        request.body,
      )
      const result = await applyInteractionFeedback(
        deps.prisma,
        deps.providers,
        evidence.id,
        actor.id,
        deps.config.fusionDecayTauDays,
      )
      return sendCreated(reply, {
        evidence: serializeInteractionEvidence(result.evidence),
        feedback: serializeProfileFeedback(result.feedback),
      })
    },
  )

  server.post(
    '/learners/:id/questionnaire-results',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '提交测试题参考评分并更新十二维画像',
        description:
          '同一 resultId 幂等；新的结果会把旧问卷证据置为已替代，并触发画像自动更新。',
        params: idParamsSchema,
        body: questionnaireResultCreateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const result = await applyQuestionnaireResult(
        deps.prisma,
        deps.providers,
        request.params.id,
        request.body,
        actor.id,
        deps.config.fusionDecayTauDays,
      )
      return sendCreated(reply, {
        evidences: result.evidences.map(serializeAbilityEvidence),
        profileId: result.profileId,
        profileWarning: result.profileWarning,
        applied: result.applied,
      })
    },
  )

  server.post(
    '/fusions/:id/overrides',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '人工覆盖融合维度并重算',
        params: idParamsSchema,
        body: fusionOverrideSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const result = await applyOverride(
        deps.prisma,
        { ...request.body, fusionId: request.params.id },
        actor.id,
        deps.config.fusionDecayTauDays,
      )
      return sendCreated(reply, {
        override: serializeFusionOverride(result.override),
        fusion: serializeFusion(result.fusion),
      })
    },
  )
}
