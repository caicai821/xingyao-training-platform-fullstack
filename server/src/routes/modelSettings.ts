import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { modelSaveSchema, modelTestSchema } from '../schemas/modelSettings.js'
import type { ModelSettings } from '../services/modelSettings.js'
import { sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

export async function modelSettingsRoutes(app: FastifyInstance, deps: RouteDeps, settings: ModelSettings) {
  const server = app.withTypeProvider<ZodTypeProvider>()
  const requireAdmin = [deps.requireAuth, deps.requireAdminRole]

  server.get('/settings/ai-model', {
    schema: { tags: ['系统设置'], summary: '获取模型直连配置（管理员）' },
    preHandler: requireAdmin,
  }, async (_request, reply) => {
    return sendData(reply.header('Cache-Control', 'no-store'), settings.getPublicConfig())
  })

  server.put('/settings/ai-model', {
    schema: { tags: ['系统设置'], summary: '更新模型直连配置（管理员）', body: modelSaveSchema },
    preHandler: requireAdmin,
  }, async (request, reply) => {
    return sendData(reply, settings.save(request.body))
  })

  server.post('/settings/ai-model/test', {
    schema: { tags: ['系统设置'], summary: '测试模型服务连接（管理员）', body: modelTestSchema },
    preHandler: requireAdmin,
  }, async (request, reply) => {
    return sendData(reply, await settings.test(request.body))
  })

  server.post('/settings/ai-model/quick-connect', {
    schema: {
      tags: ['系统设置'],
      summary: '一键直连自部署 Qwen 模型（管理员）',
      description:
        '检查自部署 Qwen 服务，必要时通过 SSH 在 GPU 服务器上执行启动脚本并建立本机隧道；验证模型连接后启用该模型。',
    },
    preHandler: requireAdmin,
  }, async (_request, reply) => {
    reply.header('Cache-Control', 'no-store')
    return sendData(reply, await settings.quickConnect())
  })
}
