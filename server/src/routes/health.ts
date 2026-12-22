import type { FastifyInstance } from 'fastify'
import { isAnalyzerConfigured, isAsrConfigured, isProviderConfigured } from '../config/env.js'
import { resolveProfileTextModel } from '../providers/monthlyDimensions.js'
import type { RouteDeps } from './types.js'

export async function healthRoutes(app: FastifyInstance, deps: RouteDeps) {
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
