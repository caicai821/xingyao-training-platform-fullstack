import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { conflict } from '../utils/errors.js'
import { createUser } from '../services/auth.js'
import { hashPassword } from '../utils/password.js'
import { serializeUser } from '../utils/serializers.js'
import { sendCreated, sendData } from './helpers.js'
import type { RouteDeps } from './types.js'

/**
 * 首次启动引导。
 *
 * 桌面版安装后数据库是空的，没有账号就无法登录，而「创建管理员」又不能要求先登录。
 * 这里提供一个只在「系统中没有任何用户」时可用的引导入口，创建成功后立刻关闭，
 * 一旦存在管理员，接口只返回 409。
 */
const bootstrapAdminSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, '账号至少 3 位')
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, '账号只能包含字母、数字、点、下划线和连字符'),
  password: z.string().min(8, '密码至少 8 位').max(200),
  displayName: z.string().trim().min(1, '请填写姓名').max(80),
})

const BOOTSTRAP_ADMIN_LOCK = 2026111001

export async function bootstrapRoutes(app: FastifyInstance, deps: RouteDeps) {
  const server = app.withTypeProvider<ZodTypeProvider>()

  server.get(
    '/bootstrap/status',
    {
      schema: {
        tags: ['系统'],
        summary: '首次启动状态（无需登录）',
        description: '返回系统是否已完成初始化以及是否仍需创建首位管理员。',
      },
    },
    async (_request, reply) => {
      const userCount = await deps.prisma.user.count()
      return sendData(reply, {
        initialized: userCount > 0,
        needsAdmin: userCount === 0,
        userCount,
        version: '0.1.0',
      })
    },
  )

  server.post(
    '/bootstrap/admin',
    {
      schema: {
        tags: ['系统'],
        summary: '创建首位管理员（仅在系统无任何用户时可用）',
        body: bootstrapAdminSchema,
      },
      config: {
        rateLimit: { max: 5, timeWindow: '15 minutes' },
      },
    },
    async (request, reply) => {
      const user = await deps.prisma.$transaction(async (tx) => {
        // 事务级 advisory lock：并发首启请求也只能创建一个管理员。
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${BOOTSTRAP_ADMIN_LOCK})`)
        const userCount = await tx.user.count()
        if (userCount > 0) {
          throw conflict('系统已初始化，请直接登录')
        }
        return createUser(tx, {
          username: request.body.username,
          password: request.body.password,
          displayName: request.body.displayName,
          role: 'ADMIN',
        })
      })
      request.log.info({ username: user.username }, 'bootstrap admin created')
      return sendCreated(reply, serializeUser(user))
    },
  )
}

// 供脚本复用：确保存在管理员（已存在则跳过）
export async function ensureAdmin(
  prisma: RouteDeps['prisma'],
  input: { username: string; password: string; displayName: string },
): Promise<{ created: boolean }> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${BOOTSTRAP_ADMIN_LOCK})`)
    const existing = await tx.user.findUnique({ where: { username: input.username } })
    if (existing) return { created: false }
    await tx.user.create({
      data: {
        username: input.username,
        passwordHash: await hashPassword(input.password),
        displayName: input.displayName,
        role: 'ADMIN',
      },
    })
    return { created: true }
  })
}
