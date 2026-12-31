import { createReadStream } from 'node:fs'
import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { currentUser, requireRole } from '../middleware/auth.js'
import {
  fetchPreviewImage,
  previewOriginAllowlist,
} from '../services/previewFetch.js'
import {
  cachePreviewStream,
  readPreviewCache,
  type CachedPreview,
} from '../services/scenePreviewCache.js'
import {
  assetListQuery,
  assetUpdateSchema,
  idParamsSchema,
  scenePromptPreviewSchema,
  scenePromptTranslationSchema,
  sceneTaskCreateSchema,
  sceneTaskListQuery,
} from '../schemas/index.js'
import {
  archiveAsset,
  restoreAsset,
  getAsset,
  getAssetByTask,
  listAssets,
  updateAsset,
} from '../services/assets.js'
import {
  archiveTask,
  restoreTask,
  cancelTask,
  createTask,
  getTask,
  listTasks,
  retryTask,
  submitTask,
  updateDraft,
} from '../services/tasks.js'
import {
  sceneLibraryContentParams,
  sceneLibrarySearchSchema,
  sceneLibrarySelectionQuery,
  sceneLibrarySelectionSchema,
  sceneLibraryUpdateSchema,
} from '../schemas/sceneLibrary.js'
import {
  getSceneLibraryContent,
  getSceneLibrarySelection,
  getSceneSearchOptions,
  listTaskSceneSelections,
  readSceneLibraryAdmin,
  searchSceneLibrary,
  selectSceneLibrary,
  updateSceneLibrary,
} from '../services/sceneLibrary.js'
import { buildPaginationMeta, resolvePagination } from '../utils/pagination.js'
import { AppError } from '../utils/errors.js'
import { translateScenePrompt } from '../providers/sceneScript.js'
import { createProjectionModelReader } from '../services/projectionModel.js'
import { serializeAsset, serializeTask } from '../utils/serializers.js'
import { sendCreated, sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

export async function sceneRoutes(app: FastifyInstance, deps: RouteDeps) {
  const server = app.withTypeProvider<ZodTypeProvider>()
  const serializerOptions = {
    publicBaseUrl: deps.config.publicBaseUrl,
    sceneTaskRunnerEnabled: deps.config.enableTaskRunner,
  }

  let modelConfig = deps.config
  let readProjectionModel = createProjectionModelReader(modelConfig)
  server.get('/scene-tasks/:id/projection-model', {
    schema: { tags: ['场景任务'], summary: '读取同源投影模型', params: idParamsSchema },
    preHandler: deps.requireAuth,
  }, async (request, reply) => {
    const task = await getTask(deps.prisma, request.params.id)
    const model = z.object({ modelUrl: z.string().url() }).safeParse(task.result)
    const url = model.success ? model.data.modelUrl : ''
    const format = /\.(glb|ply)(?=$|[?#])/i.exec(url)?.[1]?.toLowerCase()
    if (task.status !== 'SUCCEEDED' || task.asset?.archivedAt || (format !== 'glb' && format !== 'ply')) {
      throw new AppError(404, 'NOT_FOUND', '该场景没有可漫游的网格模型')
    }
    if (modelConfig !== deps.config) {
      modelConfig = deps.config
      readProjectionModel = createProjectionModelReader(modelConfig)
    }
    const file = await readProjectionModel(url, format)
    return reply.type(file.contentType)
      .header('Content-Length', String(file.size))
      .header('Cache-Control', 'private, max-age=300')
      .header('X-Content-Type-Options', 'nosniff')
      .send(createReadStream(file.filePath))
  })

  server.get(
    '/scene-tasks',
    {
      schema: {
        tags: ['场景任务'],
        summary: '场景任务列表',
        querystring: sceneTaskListQuery,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const pagination = resolvePagination(request.query)
      const { items, total } = await listTasks(deps.prisma, {
        archivedOnly: request.query.archivedOnly === 'true',
        ids: request.query.ids,
        q: request.query.q,
        status: request.query.status,
        learnerId: request.query.learnerId,
        scriptId: request.query.scriptId,
        sourceType: request.query.sourceType,
        ...pagination,
      })
      return sendData(
        reply,
        items.map((task) => serializeTask(task, serializerOptions)),
        buildPaginationMeta(total, pagination),
      )
    },
  )

  server.post('/scene-tasks/prompt-preview', {
    schema: { tags: ['场景任务'], summary: '整理英文全景提示词', body: scenePromptPreviewSchema },
    preHandler: deps.requireAuth,
  }, async (request, reply) => {
    const { description, sceneConfig } = request.body
    const prompt = await deps.providers.sceneScript([
      '用不超过 50 个英文单词整理成全景描述。保留用户指定的物件和方位，仅用场景设置补全未写的细节。',
      JSON.stringify({ 用户描述: description, 默认设置: sceneConfig }),
    ].join('\n'))
    return sendData(reply.header('Cache-Control', 'no-store'), { prompt })
  })

  server.post('/scene-tasks/prompt-translation', {
    schema: { tags: ['场景任务'], summary: '读取场景提示词的中文参考', body: scenePromptTranslationSchema },
    preHandler: deps.requireAuth,
  }, async (request, reply) => {
    const translation = await translateScenePrompt(deps.config, request.body.prompt)
    return sendData(reply.header('Cache-Control', 'no-store'), { translation })
  })

  server.post(
    '/scene-tasks',
    {
      schema: {
        tags: ['场景任务'],
        summary: '创建场景任务',
        description:
          '任务会持久化到数据库。submit=true 时立即进入生成队列；真实场景 Provider 未配置时返回 PROVIDER_NOT_CONFIGURED，不会伪造成功结果。',
        body: sceneTaskCreateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const task = await createTask(deps.prisma, deps.config, request.body, actor.id)
      return sendCreated(reply, serializeTask(task, serializerOptions))
    },
  )

  server.get(
    '/scene-tasks/:id',
    {
      schema: {
        tags: ['场景任务'],
        summary: '场景任务详情（含最新状态）',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const task = await getTask(deps.prisma, request.params.id)
      return sendData(reply, serializeTask(task, serializerOptions))
    },
  )

  server.patch(
    '/scene-tasks/:id/draft',
    {
      schema: { tags: ['场景任务'], summary: '更新或提交原草稿', params: idParamsSchema, body: sceneTaskCreateSchema },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const task = await updateDraft(deps.prisma, deps.config, request.params.id, request.body, currentUser(request).id)
      return sendData(reply, serializeTask(task, serializerOptions))
    },
  )

  server.post(
    '/scene-tasks/:id/submit',
    {
      schema: {
        tags: ['场景任务'],
        summary: '提交草稿任务',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const task = await submitTask(deps.prisma, deps.config, request.params.id, actor.id)
      return sendData(reply, serializeTask(task, serializerOptions))
    },
  )

  server.post(
    '/scene-tasks/:id/restore',
    { schema: { tags: ['场景管理'], summary: '恢复已归档记录', params: idParamsSchema }, preHandler: deps.requireAuth },
    async (request, reply) => {
      const row = await restoreTask(deps.prisma, request.params.id, currentUser(request).id)
      return sendData(reply, serializeTask(row, serializerOptions))
    },
  )

  server.delete(
    '/scene-tasks/:id',
    {
      schema: { tags: ['场景任务'], summary: '移除场景任务记录', params: idParamsSchema },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      await archiveTask(deps.prisma, request.params.id, currentUser(request).id)
      return reply.code(204).send()
    },
  )

  server.post(
    '/scene-tasks/:id/retry',
    {
      schema: {
        tags: ['场景任务'],
        summary: '重试失败或已取消的任务',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const task = await retryTask(deps.prisma, deps.config, request.params.id, actor.id)
      return sendData(reply, serializeTask(task, serializerOptions))
    },
  )

  server.post(
    '/scene-tasks/:id/cancel',
    {
      schema: { tags: ['场景任务'], summary: '取消场景任务', params: idParamsSchema },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      return sendData(reply, serializeTask(await cancelTask(deps.prisma, request.params.id, actor.id), serializerOptions))
    },
  )

  server.get(
    '/scene-tasks/:id/asset',
    {
      schema: {
        tags: ['场景任务'],
        summary: '查询任务生成的场景资产',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const asset = await getAssetByTask(deps.prisma, request.params.id)
      return sendData(reply, serializeAsset(asset, serializerOptions))
    },
  )

  server.get(
    '/scene-assets',
    {
      schema: {
        tags: ['场景资产'],
        summary: '场景资产列表（分页、搜索、筛选）',
        querystring: assetListQuery,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const pagination = resolvePagination(request.query)
      const { items, total } = await listAssets(deps.prisma, {
        archivedOnly: request.query.archivedOnly === 'true',
        q: request.query.q,
        learnerId: request.query.learnerId,
        scriptId: request.query.scriptId,
        taskId: request.query.taskId,
        includeArchived: request.query.includeArchived === 'true',
        ...pagination,
      })
      return sendData(
        reply,
        items.map((asset) => serializeAsset(asset, serializerOptions)),
        buildPaginationMeta(total, pagination),
      )
    },
  )

  server.get(
    '/scene-assets/:id',
    {
      schema: {
        tags: ['场景资产'],
        summary: '场景资产详情',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const asset = await getAsset(deps.prisma, request.params.id)
      return sendData(reply, serializeAsset(asset, serializerOptions))
    },
  )

  server.patch(
    '/scene-assets/:id',
    {
      schema: {
        tags: ['场景资产'],
        summary: '更新场景资产基础信息',
        params: idParamsSchema,
        body: assetUpdateSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const asset = await updateAsset(deps.prisma, request.params.id, request.body, actor.id)
      return sendData(reply, serializeAsset(asset, serializerOptions))
    },
  )

  server.post(
    '/scene-assets/:id/archive',
    {
      schema: {
        tags: ['场景资产'],
        summary: '归档场景资产',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const asset = await archiveAsset(deps.prisma, request.params.id, actor.id)
      return sendData(reply, serializeAsset(asset, serializerOptions))
    },
  )

  server.post(
    '/scene-assets/:id/restore',
    { schema: { tags: ['场景管理'], summary: '恢复已归档记录', params: idParamsSchema }, preHandler: deps.requireAuth },
    async (request, reply) => {
      const row = await restoreAsset(deps.prisma, request.params.id, currentUser(request).id)
      return sendData(reply, serializeAsset(row, serializerOptions))
    },
  )

  server.delete(
    '/scene-assets/:id',
    {
      schema: {
        tags: ['场景资产'],
        summary: '归档场景资产（受控删除）',
        params: idParamsSchema,
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      const actor = currentUser(request)
      const asset = await archiveAsset(deps.prisma, request.params.id, actor.id)
      return sendData(reply, serializeAsset(asset, serializerOptions))
    },
  )

  const requireLibraryAdmin = [deps.requireAuth, requireRole('ADMIN')]

  server.get('/scene-assets/search-options', {
    schema: { tags: ['场景资产'], summary: '查看可选场景条件' },
    preHandler: deps.requireAuth,
  }, async (_request, reply) =>
    sendData(reply, await getSceneSearchOptions(deps.prisma)))

  server.post('/scene-assets/search', {
    schema: { tags: ['场景资产'], summary: '查找已有场景', body: sceneLibrarySearchSchema },
    preHandler: deps.requireAuth,
  }, async (request, reply) =>
    sendData(reply, await searchSceneLibrary(deps.prisma, deps.config, request.body)))

  server.get('/scene-assets/:id/library', {
    schema: { tags: ['场景资产'], summary: '查看场景上架信息', params: idParamsSchema },
    preHandler: requireLibraryAdmin,
  }, async (request, reply) =>
    sendData(reply, await readSceneLibraryAdmin(deps.prisma, request.params.id)))

  server.patch('/scene-assets/:id/library', {
    schema: { tags: ['场景资产'], summary: '核验和上架场景', params: idParamsSchema, body: sceneLibraryUpdateSchema },
    preHandler: requireLibraryAdmin,
  }, async (request, reply) =>
    sendData(reply, await updateSceneLibrary(deps.prisma, deps.config, request.params.id, request.body)))

  server.post('/scene-assets/:id/select', {
    schema: { tags: ['场景资产'], summary: '使用已有场景', params: idParamsSchema, body: sceneLibrarySelectionSchema },
    preHandler: deps.requireAuth,
  }, async (request, reply) =>
    sendCreated(reply, await selectSceneLibrary(deps.prisma, deps.config, request.params.id, currentUser(request), request.body)))

  server.get('/scene-asset-selections', {
    schema: { tags: ['场景资产'], summary: '查看任务关联的场景', querystring: sceneLibrarySelectionQuery },
    preHandler: deps.requireAuth,
  }, async (request, reply) =>
    sendData(reply, await listTaskSceneSelections(deps.prisma, request.query.taskId, currentUser(request))))

  server.get('/scene-asset-selections/:id', {
    schema: { tags: ['场景资产'], summary: '打开已选场景', params: idParamsSchema },
    preHandler: deps.requireAuth,
  }, async (request, reply) =>
    sendData(reply, await getSceneLibrarySelection(deps.prisma, deps.config, request.params.id, currentUser(request).id)))

  server.get('/scene-assets/:id/library-content/:version/:resource', {
    schema: { tags: ['场景资产'], summary: '读取场景文件', params: sceneLibraryContentParams },
    preHandler: deps.requireAuth,
  }, async (request, reply) => {
    const { id, version, resource } = request.params
    const file = await getSceneLibraryContent(deps.prisma, deps.config, id, version, resource)
    return reply.type(file.contentType)
      .header('Content-Length', String(file.size))
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(createReadStream(file.path))
  })

  // 全景查看器需要把远程图片当作 WebGL 纹理使用，浏览器要求纹理来源通过 CORS
  // 校验；生成服务（适配器）不返回 CORS 头，直接加载会污染画布导致渲染失败。
  // 这里按同源方式转发，顺带避免把生成服务的真实地址暴露到前端。
  // 白名单与逐跳重定向校验见 services/previewFetch.ts（与任务预取共用）。
  const allowedPreviewOrigins = previewOriginAllowlist(deps.config)

  server.get(
    '/scene-assets/preview',
    {
      schema: {
        tags: ['场景资产'],
        summary: '场景预览图同源代理（供全景查看器取纹理）',
        querystring: z.object({ url: z.string().trim().min(1).max(2048) }),
      },
      preHandler: deps.requireAuth,
    },
    async (request, reply) => {
      let target: URL
      try {
        target = new URL(request.query.url)
      } catch {
        return reply.code(400).send({ error: { code: 'INVALID_URL', message: '预览地址格式不正确' } })
      }
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        return reply.code(400).send({ error: { code: 'INVALID_URL', message: '仅支持 http/https 预览地址' } })
      }
      // 只允许转发到已配置的生成服务或平台自身，避免被当作任意网络请求的跳板
      if (!allowedPreviewOrigins.has(target.origin)) {
        return reply
          .code(403)
          .send({ error: { code: 'ORIGIN_NOT_ALLOWED', message: '该预览地址不在允许的来源范围内' } })
      }

      const maxBytes = 40 * 1024 * 1024

      // 生成服务（GPU 机器）不可能常年在线；只要图片曾经成功取到过一次就落盘，
      // 之后服务离线时仍能打开已生成的场景预览。缓存命中直接流式回传文件。
      const serveCached = async (reason: string) => {
        const cached = await readPreviewCache(deps.config, target.toString())
        if (!cached) return null
        request.log.info({ url: target.toString(), reason }, '预览图使用本地缓存')
        return reply
          .header('content-type', cached.contentType)
          .header('content-length', String(cached.size))
          .header('cache-control', 'private, max-age=60')
          .header('x-content-type-options', 'nosniff')
          .header('x-preview-cache', `hit:${reason}`)
          .send(createReadStream(cached.filePath))
      }

      try {
        // 手动跟随重定向并逐跳校验白名单，防止 302 绕过 origin 限制（SSRF）
        const upstream = await fetchPreviewImage(
          allowedPreviewOrigins,
          target.toString(),
          { timeoutMs: 20000 },
        )
        if (!upstream.ok) {
          const cached = await serveCached(`upstream-${upstream.status}`)
          if (cached) return cached
          return reply
            .code(502)
            .send({ error: { code: 'UPSTREAM_ERROR', message: `生成服务返回 ${upstream.status}` } })
        }
        const contentType = upstream.headers.get('content-type') ?? 'application/octet-stream'
        if (!contentType.startsWith('image/')) {
          return reply
            .code(415)
            .send({ error: { code: 'NOT_AN_IMAGE', message: '上游返回的内容不是图片' } })
        }
        const declaredLength = Number(upstream.headers.get('content-length') ?? '0')
        if (declaredLength > maxBytes) {
          return reply
            .code(413)
            .send({ error: { code: 'TOO_LARGE', message: '预览图超出允许的体积上限' } })
        }
        if (!upstream.body) {
          return reply
            .code(502)
            .send({ error: { code: 'UPSTREAM_ERROR', message: '生成服务未返回图片内容' } })
        }
        // 流式落盘（临时文件 + rename），随后把文件直接 pipe 给响应，
        // 全程不把整图读进内存。
        let stored: CachedPreview
        try {
          stored = await cachePreviewStream(
            deps.config,
            target.toString(),
            upstream.body,
            contentType,
            maxBytes,
          )
        } catch (cause) {
          if (cause instanceof AppError && cause.code === 'TOO_LARGE') {
            return reply
              .code(413)
              .send({ error: { code: 'TOO_LARGE', message: '预览图超出允许的体积上限' } })
          }
          // 缓存写失败（例如磁盘只读）不影响已有缓存的兜底能力
          request.log.warn({ err: cause }, '写入预览图缓存失败')
          const cached = await serveCached('write-failed')
          if (cached) return cached
          return reply
            .code(502)
            .send({ error: { code: 'UPSTREAM_ERROR', message: '预览图暂存失败，请稍后重试' } })
        }
        return reply
          .header('content-type', contentType)
          .header('content-length', String(stored.size))
          .header('cache-control', 'private, max-age=600')
          .header('x-content-type-options', 'nosniff')
          .header('x-preview-cache', 'miss')
          .send(createReadStream(stored.filePath))
      } catch (cause) {
        // 重定向目标不在白名单：直接拒绝，不走缓存兜底
        if (cause instanceof AppError && cause.code === 'ORIGIN_NOT_ALLOWED') {
          return reply
            .code(403)
            .send({ error: { code: cause.code, message: cause.message } })
        }
        const aborted = cause instanceof Error && cause.name === 'AbortError'
        const cached = await serveCached(aborted ? 'timeout' : 'unreachable')
        if (cached) return cached
        if (cause instanceof AppError) {
          return reply
            .code(cause.statusCode)
            .send({ error: { code: cause.code, message: cause.message } })
        }
        return reply.code(504).send({
          error: {
            code: aborted ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
            message: aborted ? '读取预览图超时' : '无法连接生成服务读取预览图',
          },
        })
      }
    },
  )
}
