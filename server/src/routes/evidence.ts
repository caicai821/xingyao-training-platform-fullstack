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
  multimodalSampleCreateSchema,
  observationKindSchema,
  handwritingContextSchema,
  paginationQuery,
  questionnaireResultCreateSchema,
} from '../schemas/index.js'
import {
  analyzeSample,
  applyOverride,
  createEvidence,
  createInteractionEvidence,
  createMultimodalSample,
  createSample,
  listEvidences,
  listFusions,
  listProfileFeedbacks,
  listSamples,
  listTrainingSessions,
} from '../services/evidence.js'
import { applyInteractionFeedback } from '../services/profileFeedback.js'
import { refreshProfileFromFusion } from '../services/profilePipeline.js'
import { refreshMonthlyDimensionInsights } from '../services/monthlyDimensionInsights.js'
import { requireLearner } from '../services/activities.js'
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

const SAMPLE_LABEL = {
  handwriting: '手写样本',
  speech: '语音样本',
  motion: '动作视频',
  interaction: '交互样本',
  multimodal: '联合样本',
} as const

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
      const handwritingContext = kind.data === 'handwriting_image' &&
        (fields.handwritingTask || fields.handwritingSupport)
        ? handwritingContextSchema.safeParse({ task: fields.handwritingTask, support: fields.handwritingSupport })
        : undefined
      if (handwritingContext && !handwritingContext.success) {
        part.file.resume()
        throw badRequest('请核对手写任务要求和完成情况')
      }
      const actor = currentUser(request)
      const guardianConsent = fields.guardianConsent === 'true'
      // 在落盘前拦截失效链接和已归档档案，建样时仍会再次核对。
      try {
        await requireLearner(deps.prisma, fields.learnerId)
      } catch (error) {
        part.file.resume()
        throw error
      }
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
          handwritingContext: handwritingContext?.data,
        },
      )
      return sendCreated(reply, serializeObservationSample(sample))
    },
  )

  server.post(
    '/observation-samples/multimodal',
    {
      schema: {
        tags: ['多模态证据'],
        summary: '创建多模态联合样本（2–3 个已上传的媒体资产）',
        description:
          '先通过 POST /uploads（purpose=EVIDENCE）逐个上传文件，再用 fileId 创建联合样本；分析仍走 /observation-samples/:id/analyze。',
        body: multimodalSampleCreateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const sample = await createMultimodalSample(
        deps.prisma,
        deps.config,
        actor.id,
        request.body,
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
      const { config, providers } = deps
      const { sample, kind, result, evidenceChanged } = await analyzeSample(
        deps.prisma,
        providers,
        config,
        request.params.id,
      )
      let profileId: string | undefined
      let profileWarning: string | undefined
      if (evidenceChanged) {
        try {
          const profile = await refreshProfileFromFusion(
            deps.prisma,
            sample.learnerId,
            {
              trigger: 'AUTO',
              actorId: actor.id,
              tauDays: config.fusionDecayTauDays,
              revisionNote: `这次的${SAMPLE_LABEL[kind]}评分已计入画像。`,
              activityDetail: `已计入${SAMPLE_LABEL[kind]}评分`,
            },
          )
          profileId = profile.id
        } catch (error) {
          request.log.warn({ err: error, sampleId: sample.id }, '样本评分已保存，画像更新失败')
          profileWarning = '画像暂未更新，样本的分数和依据可以在样本记录里查看。'
        }
      }
      if (profileId) {
        try {
          await refreshMonthlyDimensionInsights(deps.prisma, providers.monthlyDimensions, {
            learnerId: sample.learnerId,
            profileId,
            sampleId: sample.id,
            kind,
            requireConsent: config.guardianConsentRequired,
          })
        } catch {
          request.log.warn({ profileId }, '近一个月的个性化描述生成失败')
          profileWarning = '近一个月的表现小结暂未更新，可以先看本次观察和评分。'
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

  server.get(
    '/training-sessions',
    {
      schema: { tags: ['多模态证据'], summary: '当前账号记录的训练会话', querystring: learnerPageQuerySchema },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const pagination = resolvePagination(request.query)
      const { items, total } = await listTrainingSessions(deps.prisma, currentUser(request).id, pagination)
      return sendData(reply, items.map(serializeInteractionEvidence), buildPaginationMeta(total, pagination))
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
        actor.id,
      )
      const result = await applyInteractionFeedback(
        deps.prisma,
        evidence.id,
        actor.id,
        deps.config.fusionDecayTauDays,
      )
      if (result.applied && result.profileId) {
        // 月度描述慢于记录保存，生成脚本时也会检查当前融合版本并补算。
        void refreshMonthlyDimensionInsights(deps.prisma, deps.providers.monthlyDimensions, {
          learnerId: result.evidence.learnerId,
          profileId: result.profileId,
          requireConsent: deps.config.guardianConsentRequired,
        }).catch(() => {
          request.log.warn({ profileId: result.profileId }, '交互记录已保存，近一个月的个性化描述暂未更新')
        })
      }
      return sendCreated(reply, {
        evidence: serializeInteractionEvidence(result.evidence),
        feedback: result.feedback ? serializeProfileFeedback(result.feedback) : null,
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
