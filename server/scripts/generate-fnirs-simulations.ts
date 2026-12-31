import 'dotenv/config'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { PrismaClient, type FnirsSession } from '@prisma/client'
import { installed, reconcile, root, sha, start } from '../src/services/fnirs/jobs.js'
import { input, json, memberSimulation, protocol } from '../src/services/fnirs/protocol.js'

const db = new PrismaClient()
const repo = fileURLToPath(new URL('../../', import.meta.url))
const age = 8
const rest = protocol(
  input.parse({
    requestId: '00000000-0000-4000-8000-000000000001',
    age,
    mode: 'REST',
    source: 'SYNTHETIC',
  }),
)
const execute = promisify(execFile)

async function finish(session: FnirsSession) {
  const until = Date.now() + 10 * 60_000
  while (session.activeJob && Date.now() < until) {
    await delay(500)
    await reconcile(db, session)
    session = await db.fnirsSession.findUniqueOrThrow({ where: { id: session.id } })
  }
  if (session.activeJob) throw new Error('等待近红外处理超时')
  return session
}

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '')
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw new Error('此脚本仅用于本机近红外展示库')
  if (!installed()) throw new Error('请先运行近红外 bridge.py setup')
  const operator = await db.user.findFirstOrThrow({
    where: { role: 'ADMIN', status: 'ACTIVE' },
    orderBy: { id: 'asc' },
    select: { id: true },
  })
  const learners = await db.learner.findMany({ orderBy: { code: 'asc' }, select: { id: true } })
  const followUp = process.argv.includes('--follow-up')
  const singles = new Set(
    (
      await db.fnirsSubject.findMany({
        where: { learnerId: { not: null } },
        select: {
          learnerId: true,
          _count: {
            select: {
              sessions: {
                where: { source: memberSimulation, mode: 'REST', state: 'COMPLETE' },
              },
            },
          },
        },
      })
    )
      .filter((row) => row._count.sessions === 1)
      .map((row) => row.learnerId),
  )
  const entries = learners.flatMap(({ id: learnerId }) =>
    (followUp ? (singles.has(learnerId) ? [2, 3] : []) : [1]).map((visit) => {
      const hash = sha('fnirs-rest-simulation-v' + visit + ':' + learnerId)
      const name = hash.slice(0, 32)
      const fraction = (offset: number) => parseInt(hash.slice(offset, offset + 4), 16) / 65535
      return {
        learnerId,
        id: 'simulation-' + name,
        sample: {
          name,
          seconds: rest.duration,
          seed: parseInt(hash.slice(0, 12), 16),
          variation: 0.65 + 0.85 * fraction(12),
          speed: 0.75 + 0.6 * fraction(16),
        },
      }
    }),
  )
  const existing = await db.fnirsSession.findMany({
    where: { source: memberSimulation, state: 'COMPLETE', id: { in: entries.map((entry) => entry.id) } },
    select: { id: true },
  })
  const ready = new Set(existing.map((row) => row.id))
  const pending = entries.filter((entry) => !ready.has(entry.id))
  console.log(`计划 ${entries.length} 份，已有 ${ready.size} 份，本次待生成 ${pending.length} 份`)
  if (!pending.length) return

  await mkdir(root(), { recursive: true })
  const staging = await mkdtemp(path.join(root(), 'simulation-batch-'))
  const batch = path.join(staging, 'input')
  const configuration = path.join(staging, 'batch.json')
  const toolkit = path.resolve(process.env.FNIRS_TOOLKIT || path.join(repo, '../fNIRS-Toolkit'))
  const python = process.env.FNIRS_PYTHON || path.join(repo, '.tools/fnirs-lab/venv/Scripts/python.exe')
  const samplePath = (name: string) => path.join(batch, 'synthetic-' + name + '.bin')
  try {
    await writeFile(
      configuration,
      JSON.stringify({
        source: 'synthetic',
        samples: pending.map(({ sample }) => sample),
      }),
    )
    await execute(
      python,
      ['-B', path.join(toolkit, 'examples/generate.py'), batch, '--batch', configuration],
      {
        env: { ...process.env, PYTHONUTF8: '1' },
        windowsHide: true,
      },
    )
    let next = 0
    let done = ready.size
    let failed = 0
    async function worker() {
      for (let index = next++; index < pending.length; index = next++) {
        const { learnerId, id, sample } = pending[index]
        try {
          const subject = await db.fnirsSubject.upsert({
            where: { learnerId },
            create: { learnerId },
            update: {},
            select: { id: true },
          })
          let session = await db.fnirsSession.upsert({
            where: { id },
            create: {
              id,
              subjectId: subject.id,
              operatorId: operator.id,
              requestId: id,
              age,
              mode: 'REST',
              protocol: json(rest),
              source: memberSimulation,
              collectedAt: new Date(),
              state: 'PREPARED',
            },
            update: {},
          })
          if (session.subjectId !== subject.id || session.source !== memberSimulation)
            throw new Error('测评编号冲突')
          session = await finish(session)
          if (['PREPARED', 'INTERRUPTED'].includes(session.state)) {
            const bytes = await readFile(samplePath(sample.name))
            await start(db, session, 'FORMAL', { bytes })
            session = await finish(await db.fnirsSession.findUniqueOrThrow({ where: { id } }))
          }
          if (['SEALED', 'FAILED'].includes(session.state)) {
            await start(db, session, 'ANALYSIS')
            session = await finish(await db.fnirsSession.findUniqueOrThrow({ where: { id } }))
          }
          if (session.state !== 'COMPLETE') throw new Error(session.error ?? session.state)
          console.log(`已完成 ${++done}/${entries.length}`)
        } catch (error) {
          failed++
          console.error(`第 ${index + 1} 份处理失败`, error)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker))
    if (failed) throw new Error(`${failed} 份未完成，重跑可继续处理`)
  } finally {
    const remove = async (file: string) =>
      unlink(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    await Promise.all([
      remove(configuration),
      remove(path.join(batch, 'manifest.json')),
      ...pending.map(({ sample }) => remove(samplePath(sample.name))),
    ])
    await rmdir(batch).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    await rmdir(staging)
  }
}

try {
  await main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await db.$disconnect()
}
