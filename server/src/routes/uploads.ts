import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { MultipartFile } from '@fastify/multipart'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { currentUser } from '../middleware/auth.js'
import { authenticate } from '../services/auth.js'
import { verifyUploadSignature } from '../utils/signing.js'
import { idParamsSchema } from '../schemas/index.js'
import {
  createUploadReadStream,
  getUpload,
  getUploadContent,
  saveEvidenceUpload,
  saveUpload,
} from '../services/uploads.js'
import { badRequest } from '../utils/errors.js'
import { serializeUpload } from '../utils/serializers.js'
import { sendCreated, sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

function contentDisposition(filename: string, download: boolean): string {
  const encoded = encodeURIComponent(filename)
  return `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encoded}`
}

/**
 * 从第一个文件分片上携带的 fields 读取可选表单字段。
 * @fastify/multipart 的 part.fields 是共享对象，包含文件分片之前已解析的字段。
 */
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

export async function uploadRoutes(app: FastifyInstance, deps: RouteDeps) {
  const server = app.withTypeProvider<ZodTypeProvider>()
  const serializerOptions = { publicBaseUrl: deps.config.publicBaseUrl }

  const requireContentAccess: preHandlerAsyncHookHandler = async (request) => {
    const query = request.query as { expires?: string; signature?: string }
    const params = request.params as { id: string }
    if (query.expires && query.signature) {
      const expiresAt = Number(query.expires)
      const valid = verifyUploadSignature(
        deps.config.uploadSigningSecret,
        params.id,
        expiresAt,
        query.signature,
      )
      if (valid) return
    }
    const token = request.cookies[deps.config.sessionCookieName]
    const session = await authenticate(deps.prisma, deps.config, token)
    request.authUser = session.user
    request.sessionId = session.sessionId
  }

  server.post(
    '/uploads',
    {
      schema: {
        tags: ['文件上传'],
        summary: '上传图片',
        description:
          '仅支持 JPG/PNG/WebP，默认最大 2 MB。服务端会校验文件内容签名并使用随机文件名存储，返回受控访问引用。',
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      // 混合入口：multipart 外层限额取两者较大值，实际限额由服务层流式执行
      const part = await request.file({
        limits: {
          fileSize: Math.max(deps.config.maxUploadBytes, deps.config.maxEvidenceUploadBytes),
        },
      })
      if (!part) throw badRequest('请选择要上传的图片文件')
      if (part.fieldname !== 'file' && part.fieldname !== 'image') {
        part.file.resume()
        throw badRequest('文件字段名应为 file')
      }
      const actor = currentUser(request)
      const fields = readFormFields(part)
      // 未携带任何可选字段时走既有图片上传链路，行为完全不变
      const evidenceRequested =
        fields.purpose === 'EVIDENCE' ||
        fields.category !== undefined ||
        fields.guardianConsent !== undefined
      const file = evidenceRequested
        ? await saveEvidenceUpload(deps.prisma, deps.config, actor.id, part, {
            category: fields.category,
            guardianConsent: fields.guardianConsent === 'true',
          })
        : await saveUpload(deps.prisma, deps.config, actor.id, part)
      // fields.learnerId 由证据样本创建链路使用，普通上传忽略即可
      return sendCreated(reply, serializeUpload(file, serializerOptions))
    },
  )

  server.get(
    '/uploads/:id',
    {
      schema: {
        tags: ['文件上传'],
        summary: '上传文件元数据',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const file = await getUpload(deps.prisma, request.params.id)
      return sendData(reply, serializeUpload(file, serializerOptions))
    },
  )

  server.get(
    '/uploads/:id/content',
    {
      schema: {
        tags: ['文件上传'],
        summary: '读取上传文件内容（登录会话或短期签名链接）',
        description:
          '登录用户可直接读取；外部生成服务可通过后端签发的短期签名 URL 读取，无需 Cookie。',
        params: idParamsSchema,
      },
      preHandler: requireContentAccess,
    },
    async (request, reply) => {
      const download = (request.query as { download?: string } | undefined)?.download === '1'
      const { file, absolutePath } = await getUploadContent(
        deps.prisma,
        deps.config,
        request.params.id,
      )
      // 儿童证据音视频的访问审计：记录谁在何时以何种凭据读取了哪个文件。
      // 单机构全员可见模型下不做拦截，日志为将来按学员授权保留追溯依据。
      if (file.purpose === 'EVIDENCE') {
        request.log.info(
          {
            audit: 'EVIDENCE_ACCESS',
            fileId: file.id,
            actorId: request.authUser?.id ?? null,
            via: request.authUser ? 'session' : 'signed-url',
            ip: request.ip,
            download,
          },
          'evidence file accessed',
        )
      }
      reply
        .type(file.mimeType)
        .header('Content-Length', String(file.size))
        .header('Content-Disposition', contentDisposition(file.originalName, download))
        .header('Cache-Control', 'private, max-age=300')
        .header('X-Content-Type-Options', 'nosniff')
      return reply.send(createUploadReadStream(absolutePath))
    },
  )
}
