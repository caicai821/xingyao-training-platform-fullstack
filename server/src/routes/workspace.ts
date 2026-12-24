import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { workspaceTodosResponseSchema } from '../schemas/workspaceTodos.js'
import { sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

export async function workspaceRoutes(app: FastifyInstance, deps: RouteDeps) {
  app.withTypeProvider<ZodTypeProvider>().get(
    '/workspace/todos',
    {
      schema: {
        tags: ['工作台'],
        summary: '工作台和侧栏共用的待办事项',
        response: { 200: workspaceTodosResponseSchema },
      },
      preHandler: deps.requireAuth,
    },
    async (_request, reply) => {
      const [learners, scripts, tasks] = await Promise.all([
        deps.prisma.learner.findMany({
          where: { profiles: { some: { status: 'UNCONFIRMED' } } },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            name: true,
            profiles: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: { status: true },
            },
          },
        }),
        deps.prisma.trainingScript.findMany({
          where: { status: 'GENERATED' },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, name: true },
        }),
        deps.prisma.sceneTask.findMany({
          where: { status: { in: ['PENDING', 'QUEUED', 'GENERATING'] } },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, sceneName: true, status: true },
        }),
      ])
      const todos = [
        ...learners.flatMap(({ id, name, profiles }) =>
          profiles[0]?.status === 'UNCONFIRMED'
            ? [{ kind: 'profile' as const, id, title: name, status: 'unconfirmed' as const }]
            : [],
        ),
        ...scripts.map(({ id, name }) => ({
          kind: 'script' as const,
          id,
          title: name,
          status: 'generated' as const,
        })),
        ...tasks.map(({ id, sceneName, status }) => ({
          kind: 'task' as const,
          id,
          title: sceneName,
          status: status.toLowerCase() as 'pending' | 'queued' | 'generating',
        })),
      ]
      return sendData(reply.header('Cache-Control', 'no-store'), todos)
    },
  )
}
