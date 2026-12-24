import { Prisma, type PrismaClient } from '@prisma/client'
import { conflict } from './errors.js'

const numbering = {
  learner: { prefix: 'XS', label: '学员', table: Prisma.sql`learners` },
  trainingScript: { prefix: 'JB', label: '训练脚本', table: Prisma.sql`training_scripts` },
  sceneTask: { prefix: 'RW', label: '场景任务', table: Prisma.sql`scene_tasks` },
}

/** 每次冲突都重新取号、重开事务，模型调用等外部操作留在重试范围外。 */
export async function createWithCode<T>(
  prisma: PrismaClient,
  model: keyof typeof numbering,
  create: (tx: Prisma.TransactionClient, code: string) => Promise<T>,
  date = new Date(),
): Promise<T> {
  const { prefix, label, table } = numbering[model]
  const start = `${prefix}-${date.getFullYear()}-`
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        // 仅在并发撞号后串行重试，锁随事务释放。
        if (attempt) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${start}, 0))`
        // 编号至少补足三位，跨过 999 后单纯倒排会反复取到 999。表名仅来自上方固定映射。
        const [latest] = await tx.$queryRaw<{ code: string }[]>`
          SELECT code FROM ${table}
          WHERE code LIKE ${start + '%'} AND code ~ ${'^' + start + '[0-9]+$'}
          ORDER BY length(code) DESC, code DESC LIMIT 1
        `
        const next = latest ? Number(latest.code.slice(start.length)) + 1 : 1
        return create(tx, start + String(next).padStart(3, '0'))
      })
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error
    }
  }
  throw conflict(`${label}编号生成失败，请稍后重试`)
}
