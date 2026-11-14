'use strict'

/**
 * 内置数据库迁移执行器。
 *
 * 打包后没有 prisma CLI（也不需要它），这里按 Prisma 的规则从
 * prisma/migrations/<name>/migration.sql 顺序执行，并把结果写入
 * 与 Prisma 完全一致的 _prisma_migrations 表，保证：
 *   1. 与 `prisma migrate deploy` 建出的库互相兼容；
 *   2. 重复启动幂等，不会重复建表；
 *   3. 已有库（含 prisma 写入的记录）能直接接管。
 */
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { connect } = require('./database.cjs')

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" VARCHAR(36) NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "_prisma_migrations_pkey" PRIMARY KEY ("id")
)`

function checksumOf(sql) {
  return crypto.createHash('sha256').update(sql).digest('hex')
}

function listMigrations(migrationsDir) {
  if (!fs.existsSync(migrationsDir)) return []
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(migrationsDir, name, 'migration.sql')))
    .sort()
}

async function runMigrations({ serverRoot, connection, migrationsDir, log }) {
  const names = listMigrations(migrationsDir)
  if (names.length === 0) {
    log('未找到迁移文件，跳过')
    return { applied: [], skipped: [] }
  }

  const client = await connect(serverRoot, connection)
  const applied = []
  const skipped = []
  try {
    await client.query(CREATE_TABLE_SQL)
    const existing = await client.query(
      'SELECT migration_name, checksum FROM "_prisma_migrations" WHERE rolled_back_at IS NULL',
    )
    const done = new Map(existing.rows.map((row) => [row.migration_name, row.checksum]))

    for (const name of names) {
      const sql = fs.readFileSync(path.join(migrationsDir, name, 'migration.sql'), 'utf8')
      const checksum = checksumOf(sql)

      if (done.has(name)) {
        if (done.get(name) !== checksum) {
          log(`迁移 ${name} 的校验值与库中记录不一致，已跳过（数据库可能被手工修改过）`)
        }
        skipped.push(name)
        continue
      }

      log(`正在应用数据库迁移：${name}`)
      const id = crypto.randomUUID()
      try {
        await client.query(sql)
        await client.query(
          `INSERT INTO "_prisma_migrations"
             ("id","checksum","finished_at","migration_name","logs","rolled_back_at","started_at","applied_steps_count")
           VALUES ($1,$2,now(),$3,NULL,NULL,now(),1)`,
          [id, checksum, name],
        )
        applied.push(name)
      } catch (error) {
        await client
          .query(
            `INSERT INTO "_prisma_migrations"
               ("id","checksum","finished_at","migration_name","logs","rolled_back_at","started_at","applied_steps_count")
             VALUES ($1,$2,NULL,$3,$4,NULL,now(),0)`,
            [id, checksum, name, String(error && error.message ? error.message : error).slice(0, 4000)],
          )
          .catch(() => undefined)
        throw new Error(`应用迁移 ${name} 失败：${error.message}`)
      }
    }
  } finally {
    await client.end()
  }

  return { applied, skipped }
}

module.exports = { runMigrations, listMigrations, checksumOf }
