import { createHash, randomInt, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, open, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Prisma, type FnirsSession, type PrismaClient } from '@prisma/client'
import { conflict } from '../../utils/errors.js'
import {
  behavior,
  checkItems,
  huichuangReplay,
  json,
  lab,
  memberSimulation,
  schedule,
  type Capture,
  type Protocol,
  type Summary,
} from './protocol.js'
import { makeReport } from './reports.js'

const server = fileURLToPath(new URL('../../../', import.meta.url))
export const root = () => path.resolve(process.env.FNIRS_ROOT || path.join(server, '.fnirs'))
const bridge = path.resolve(server, '../integrations/fnirs/bridge.py')
const python = () =>
  process.env.FNIRS_PYTHON || path.resolve(server, '../.tools/fnirs-lab/venv/Scripts/python.exe')
export const installed = () =>
  existsSync(path.join(root(), 'classes/fnirs/Receiver.class')) && existsSync(bridge) && existsSync(python())
// Windows 上 detached 进程会拥有独立控制台，windowsHide 无法隐藏 Python 控制台窗口。
// 作业本身无窗口，改用 pythonw.exe 启动以保留独立于服务的生命周期。
function jobPython() {
  const executable = python()
  if (process.platform !== 'win32') return executable
  const windowless = path.join(path.dirname(executable), 'pythonw.exe')
  return existsSync(windowless) ? windowless : executable
}
export function replayEndpoint() {
  const host = process.env.FNIRS_DEVICE_HOST
  const port = process.env.FNIRS_DEVICE_PORT
  if (
    !lab() || process.env.FNIRS_ISOLATED_DB !== 'true' || process.env.FNIRS_DEVICE_REPLAY !== 'true' ||
    host !== '127.0.0.1' || !port || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535
  ) return null
  return { FNIRS_DEVICE_HOST: host, FNIRS_DEVICE_PORT: port, FNIRS_DEVICE_REPLAY: 'true' }
}
export const jobPath = (s: FnirsSession, id: string) => path.join(root(), 'synthetic', s.id, id)
export const read = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8'))
export type LayoutTemplate = {
  file?: string
  digest?: string
  wavelengths: number[]
  dataWavelengths: number[]
  mismatch?: boolean
  geometryMatch?: boolean
  channels?: number
  warning?: string | null
}
export async function templateInfo(): Promise<LayoutTemplate | null> {
  try {
    return await read<LayoutTemplate>(path.join(root(), 'template.json'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
export const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
export const pairs = () => read<string[]>(path.join(root(), 'pairs.json'))
type Phase = 'PREVIEW' | 'FORMAL' | 'ANALYSIS'
export async function start(
  db: PrismaClient,
  s: FnirsSession,
  phase: Phase,
  options: {
    bytes?: Buffer
    bad?: number[]
    protocol?: Protocol
    cut?: number
  } = {},
) {
  if (!installed()) throw conflict('请先完成本机近红外环境自检')
  if (s.source === memberSimulation && phase === 'FORMAL' && !options.bytes)
    throw conflict('缺少模拟 BIN')
  const replay = s.source === huichuangReplay && phase !== 'ANALYSIS'
  const deviceEnv = replay ? replayEndpoint() : null
  if (replay && !deviceEnv) throw conflict('慧创设备回放未配置')
  const p = options.protocol ?? (s.protocol as unknown as Protocol)
  const id = randomUUID()
  const folder = jobPath(s, id)
  let extra: Record<string, unknown> = {}
  if (phase === 'ANALYSIS') {
    const capture = await db.fnirsCapture.findFirstOrThrow({ where: { sessionId: s.id, phase: 'FORMAL' } })
    const events = await db.fnirsEvent.findMany({ where: { sessionId: s.id }, orderBy: { sequence: 'asc' } })
    extra = {
      capture: capture.id,
      manifest: capture.manifest,
      events: events.map((e) => e.payload),
      exclusions: s.exclusions,
      verified: s.source !== huichuangReplay && s.mode !== 'UNKNOWN' && (capture.manifest as unknown as Capture).complete,
      revision: s.revision,
      protocol: p,
    }
  }
  const spec = JSON.stringify({
    phase,
    source: s.source,
    mode: s.mode,
    baseline: p.baseline,
    seconds: p.duration,
    seed: randomInt(1, 0x7fffffff),
    speed: p.realtime ? 1 : 0,
    bad: options.bad ?? [],
    cut: options.cut ?? 0,
    items: p.items,
    executed: p.executed,
    ...extra,
  })
  const changed = await db.fnirsSession.updateMany({
    where: { id: s.id, state: s.state, revision: s.revision, activeJob: null, updatedAt: s.updatedAt },
    data: {
      activeJob: id,
      protocol: json(p),
      state: phase === 'ANALYSIS' ? 'ANALYZING' : phase,
      error: null,
    },
  })
  if (!changed.count) throw conflict('已启动或测评状态已变化')
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    if (options.bytes) await writeFile(path.join(folder, 'input.bin'), options.bytes, { flag: 'wx' })
    await writeFile(path.join(folder, 'request.json'), spec, { flag: 'wx' })
    const log = await open(path.join(folder, 'process.log'), 'wx')
    try {
      const env: NodeJS.ProcessEnv = {
        FNIRS_ROOT: root(),
        PYTHONUTF8: '1',
        OPENBLAS_NUM_THREADS: '1',
        ...deviceEnv,
      }
      for (const k of [
        'Path',
        'PATH',
        'JAVA_HOME',
        'SystemRoot',
        'TEMP',
        'TMP',
        'HOME',
        'USERPROFILE',
        'FNIRS_TOOLKIT',
      ])
        if (process.env[k]) env[k] = process.env[k]
      const child = spawn(jobPython(), ['-B', bridge, 'job'], {
        cwd: folder,
        env,
        detached: true,
        windowsHide: true,
        stdio: ['pipe', log.fd, log.fd],
      })
      await new Promise<void>((resolve, reject) => {
        child.once('error', reject)
        child.once('spawn', () => resolve())
      })
      child
        .stdin!.on('error', () => {})
        .end(JSON.stringify({ session: s.id, job: id, digest: sha(spec), expires: Date.now() / 1000 + 30 }))
      child.unref()
    } finally {
      await log.close()
    }
  } catch {
    await db.fnirsSession.updateMany({
      where: { id: s.id, activeJob: id },
      data: { activeJob: null, state: s.state, error: '接收进程启动失败' },
    })
    throw conflict('接收进程启动失败')
  }
  return { job: id }
}

async function saveCapture(db: PrismaClient, s: FnirsSession, c: Capture) {
  const p = s.protocol as unknown as Protocol
  const preview = c.phase === 'PREVIEW'
  const checks = checkItems(p, c.quality ?? [])
  const failed = !c.segments.length || ([huichuangReplay, memberSimulation].includes(s.source) && !c.complete)
  const state = preview ? 'REVIEW' : failed ? 'INTERRUPTED' : 'SEALED'
  const events =
    preview || !c.complete || s.source === 'HUICHUANG' || s.source === huichuangReplay ||
    (p.realtime && p.mode === 'TASK') ? [] : schedule(p)
  await db.$transaction(async (tx) => {
    const change = await tx.fnirsSession.updateMany({
      where: { id: s.id, activeJob: s.activeJob },
      data: {
        activeJob: null,
        state,
        deviceLock: preview ? s.deviceLock : null,
        rawDigest: preview || failed ? null : c.sha256,
        error: c.complete ? null : '接收不完整或布局不受支持，原始字节已保留',
      },
    })
    if (!change.count) return
    await tx.fnirsCapture.create({
      data: { id: s.activeJob!, sessionId: s.id, phase: c.phase, manifest: json(c), checks: json(checks) },
    })
    const last = await tx.fnirsEvent.aggregate({ where: { sessionId: s.id }, _max: { sequence: true } })
    if (events.length)
      await tx.fnirsEvent.createMany({
        data: events.map((e, i) => ({
          sessionId: s.id,
          sequence: (last._max.sequence ?? 0) + i + 1,
          actorId: s.operatorId,
          payload: json(e),
        })),
      })
  })
}
async function saveAnalysis(db: PrismaClient, s: FnirsSession, summary: Summary, folder: string) {
  const input = await readFile(path.join(folder, 'request.json'), 'utf8')
  const snapshot = JSON.parse(input)
  snapshot.behavior = behavior(snapshot.events, snapshot.protocol.realtime)
  const report = await makeReport(db, s, summary)
  await db.$transaction(async (tx) => {
    const change = await tx.fnirsSession.updateMany({
      where: { id: s.id, activeJob: s.activeJob },
      data: {
        state: 'COMPLETE',
        activeJob: null,
        error: null,
      },
    })
    if (!change.count) return
    const version = 1 + (await tx.fnirsAnalysis.count({ where: { sessionId: s.id } }))
    await tx.fnirsAnalysis.create({
      data: {
        id: s.activeJob!,
        sessionId: s.id,
        version,
        revision: snapshot.revision,
        snapshot: json({ ...snapshot, digest: sha(input) }),
        summary: json(summary),
        report: json(report),
      },
    })
  })
}
// 本机作业通过原子完成文件交接。服务重启后重复扫描不会二次入档。
export async function reconcile(db: PrismaClient, s: FnirsSession) {
  if (!s.activeJob) return
  const folder = jobPath(s, s.activeJob)
  const file = path.join(folder, 'done.json')
  let message: string | undefined
  if (!existsSync(file)) {
    if (Date.now() - s.updatedAt.getTime() < 45000) return
    try {
      const pid = await read<{ pid: number }>(path.join(folder, 'pid.json'))
      process.kill(pid.pid, 0)
      return
    } catch {
      message = '进程已退出，未封存文件保留待核查'
    }
  } else {
    const done = await read<{ error?: string; result: unknown }>(file)
    message = done.error
    if (!message)
      try {
        if (s.state === 'ANALYZING') await saveAnalysis(db, s, done.result as Summary, folder)
        else await saveCapture(db, s, done.result as Capture)
        return
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
          message = '重复来源，暂停入档'
        else throw e
      }
  }
  await db.fnirsSession.updateMany({
    where: { id: s.id, activeJob: s.activeJob },
    data: {
      activeJob: null,
      deviceLock: null,
      error: message,
      state: s.state === 'ANALYZING' ? 'FAILED' : 'INTERRUPTED',
    },
  })
}

async function latestWindow(folder: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const names = await readdir(folder)
    const index = names.reduce(
      (last, name) => Math.max(last, Number(/^live-(\d+)\.dat$/.exec(name)?.[1] ?? 0)),
      0,
    )
    if (!index && !names.includes('live.dat')) return null
    try {
      return await readFile(path.join(folder, index ? 'live-' + index + '.dat' : 'live.dat'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
  return null
}
export async function live(s: FnirsSession, id: string, channel: number, wave: number) {
  const folder = jobPath(s, id)
  if (!existsSync(folder)) return null
  const snapshot = await latestWindow(folder)
  type Header = {
    points: unknown[]
    traces: unknown[]
    [key: string]: unknown
  }
  let header: Header
  let data: Buffer
  if (snapshot) {
    const end = 4 + snapshot.readUInt32BE()
    header = JSON.parse(snapshot.toString('utf8', 4, end))
    data = snapshot.subarray(end)
  } else {
    // 兼容升级前已完成的预采集，首次发布之前继续等待。
    if (!existsSync(path.join(folder, 'window.dat'))) return null
    header = await read<Header>(path.join(folder, 'live.json'))
    data = await readFile(path.join(folder, 'window.dat'))
  }
  const { points, traces, ...info } = header
  const size = 48 * 12 * 8
  const frames = data.length / size
  if (!Number.isInteger(frames) || frames < 1 || frames > 220) throw conflict('实时波形快照不完整')
  const value = (i: number, c: number, k: number) => data.readDoubleBE(i * size + c * 96 + k * 8)
  const selected = [730, 808, 850].indexOf(wave)
  return {
    ...info,
    traces: traces.map((trace, c) => ({
      ...(trace as object),
      values: Array.from({ length: Math.min(110, frames) }, (_, i) =>
        value(Math.max(0, frames - 110) + i, c, selected),
      ),
    })),
    point: points[channel - 1],
    detail: Array.from({ length: frames }, (_, i) =>
      Array.from({ length: 12 }, (_, k) => value(i, channel - 1, k)),
    ),
  }
}
