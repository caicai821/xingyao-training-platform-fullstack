import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { isAnalyzerConfigured, isAsrConfigured, isProviderConfigured } from '../config/env.js'
import { resolveProfileTextModel } from '../providers/monthlyDimensions.js'
import { probeSceneConnection } from '../providers/sceneConnection.js'
import { quickConnectSceneProvider } from '../services/sceneTunnel.js'
import { sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

export async function healthRoutes(app: FastifyInstance, deps: RouteDeps) {
  app.withTypeProvider<ZodTypeProvider>().get('/health/scene-provider', {
    schema: {
      tags: ['系统'],
      summary: '只读检查场景生成服务',
      querystring: z.object({ probe: z.literal('1').optional() }),
    },
    preHandler: deps.requireAuth,
  }, async (request, reply) => {
    const provider = deps.config.sceneProvider
    reply.header('Cache-Control', 'no-store')
    if (provider.mode === 'mock') return sendData(reply, { status: 'mock' })
    if (!isProviderConfigured(provider) || !provider.url || !provider.token) {
      return sendData(reply, { status: 'unconfigured' })
    }
    if (!request.query.probe) return sendData(reply, { status: 'configured' })
    const result = await probeSceneConnection(provider.url, provider.token)
    return sendData(reply, { ...result, checkedAt: new Date().toISOString() })
  })

  app.withTypeProvider<ZodTypeProvider>().post('/health/scene-provider/quick-connect', {
    schema: {
      tags: ['系统'],
      summary: '一键直连场景生成服务（管理员）',
      description:
        '服务未连通且地址指向本机回环端口时，在后端所在机器建立 SSH 隧道（密钥免密），并验证生成服务与访问令牌。',
    },
    preHandler: [deps.requireAuth, deps.requireAdminRole],
  }, async (_request, reply) => {
    reply.header('Cache-Control', 'no-store')
    return sendData(reply, await quickConnectSceneProvider(deps.config))
  })

  app.get(
    '/health',
    {
      schema: {
        tags: ['系统'],
        summary: '健康检查与运行模式',
        description:
          '无需登录。返回数据库连接状态、数据模式与生成服务模式；不会暴露服务地址或令牌。',
      },
    },
    async (_request, reply) => {
      let database = 'ok'
      try {
        await deps.prisma.$queryRaw`SELECT 1`
      } catch {
        database = 'unavailable'
      }

      const generation = {
        script: {
          mode: 'real',
          configured: Boolean(resolveProfileTextModel(deps.config)),
        },
        profile: {
          mode: deps.config.profileProvider.mode,
          configured: isProviderConfigured(deps.config.profileProvider),
        },
        scene: {
          mode: deps.config.sceneProvider.mode,
          configured: isProviderConfigured(deps.config.sceneProvider),
        },
        analyzers: {
          handwriting: {
            mode: deps.config.handwritingProvider.mode,
            configured: isAnalyzerConfigured(deps.config.handwritingProvider),
          },
          speech: {
            mode: deps.config.speechProvider.mode,
            configured: isAnalyzerConfigured(
              deps.config.speechProvider,
              deps.config.speechAsr,
            ),
            asrConfigured: isAsrConfigured(deps.config.speechAsr),
          },
          motion: {
            mode: deps.config.motionProvider.mode,
            configured: isAnalyzerConfigured(deps.config.motionProvider),
          },
          interaction: {
            mode: deps.config.interactionProvider.mode,
            configured: isAnalyzerConfigured(deps.config.interactionProvider),
          },
          multimodal: {
            mode: ((): string => {
              const modes = [
                deps.config.handwritingProvider.mode,
                deps.config.speechProvider.mode,
                deps.config.motionProvider.mode,
              ]
              if (modes.every((mode) => mode === 'mock')) return 'mock'
              if (modes.includes('llm')) return 'llm'
              return 'http'
            })(),
            configured:
              isAnalyzerConfigured(deps.config.handwritingProvider) &&
              isAnalyzerConfigured(deps.config.speechProvider, deps.config.speechAsr) &&
              isAnalyzerConfigured(deps.config.motionProvider),
          },
        },
      }

      const healthy = database === 'ok'
      return reply.code(healthy ? 200 : 503).send({
        data: {
          status: healthy ? 'ok' : 'degraded',
          database,
          dataMode: 'api',
          generation,
          time: new Date().toISOString(),
          version: '0.1.0',
        },
      })
    },
  )
}
