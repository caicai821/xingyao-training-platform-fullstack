import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { badRequest, conflict, notFound } from '../../utils/errors.js'
import type { Capture, Summary } from './protocol.js'

export const wavelengths = [730, 808, 850] as const

function numberOrNull(value: string | undefined) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function columnIndexes(line: string) {
  const columns = line.replace(/^\uFEFF/u, '').trimEnd().split(',')
  const header = [
    'segment', 'frame', 'device_ms', 'elapsed_s', 'gap_before', 'channel', 'source', 'detector',
    'received_epoch_ms', 'phase',
    ...wavelengths.map((wave) => 'raw' + wave),
    ...wavelengths.map((wave) => 'quality' + wave),
  ]
  const indexes = header.map((field) => columns.indexOf(field))
  if (indexes.some((index) => index < 0)) throw badRequest('无法识别封存信号表头')
  return indexes
}

type Segment = Pick<Capture['segments'][number], 'segment' | 'frames' | 'signalsHash'>
type FrameIndex = { offsets: number[]; columns: number[]; stamp: string }
const channels = 48
const maxCachedSegments = 12
const cache = new Map<string, { key: string; pending: Promise<FrameIndex> }>()

async function fileStamp(file: string) {
  const info = await stat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw notFound('封存信号文件缺失')
    throw error
  })
  if (!info.isFile()) throw notFound('封存信号文件缺失')
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
}

// NirScanCsv 按采集顺序写入，每帧 48 行。只记录帧首的字节位置，不把设备帧号当行号。
async function buildIndex(file: string, seg: Segment, stamp: string): Promise<FrameIndex> {
  const hash = createHash('sha256')
  const offsets: number[] = []
  let columns: number[] | undefined
  let bytes = 0
  let rows = 0
  let endsWithNewline = false
  const mismatch = () => conflict('封存信号行数与采集帧数不一致')
  for await (const chunk of createReadStream(file, { highWaterMark: 512 * 1024 })) {
    hash.update(chunk)
    let pos = 0
    if (!columns) {
      const headerEnd = chunk.indexOf(10)
      if (headerEnd === -1) throw badRequest('无法识别封存信号表头')
      columns = columnIndexes(chunk.toString('utf8', 0, headerEnd))
      pos = headerEnd + 1
      offsets.push(pos)
    }
    // Windows 表头可为 CRLF，数据行为 LF。按字节找换行，不解码整张表。
    for (let newline = chunk.indexOf(10, pos); newline !== -1; newline = chunk.indexOf(10, newline + 1)) {
      if (++rows > seg.frames * channels) throw mismatch()
      if (rows % channels === 0) offsets.push(bytes + newline + 1)
    }
    endsWithNewline = chunk[chunk.length - 1] === 10
    bytes += chunk.length
  }
  if (hash.digest('hex') !== seg.signalsHash || (await fileStamp(file)) !== stamp)
    throw conflict('封存信号与采集摘要不符，请核查原始记录')
  // 兼容文件末行没有换行符的记录。
  if (!endsWithNewline && rows === seg.frames * channels - 1) offsets.push(bytes)
  if (!columns || offsets.length !== seg.frames + 1 || offsets.at(-1) !== bytes) throw mismatch()
  return { offsets, columns, stamp }
}

// 仅缓存已授权后读到的文件位置，不缓存任何光强、质检值或学员信息。旧清单仍按列顺序读取。
export async function recordingIndex(file: string, seg: Segment) {
  const stamp = await fileStamp(file)
  if (seg.signalsHash == null) return undefined
  const key = [stamp, seg.segment, seg.frames, seg.signalsHash].join(':')
  const cached = cache.get(file)
  cache.delete(file)
  const pending = cached?.key === key ? cached.pending : buildIndex(file, seg, stamp)
  cache.set(file, { key, pending })
  if (cache.size > maxCachedSegments) cache.delete(cache.keys().next().value!)
  try {
    return await pending
  } catch (error) {
    if (cache.get(file)?.pending === pending) cache.delete(file)
    throw error
  }
}

type Range = { start: number; end: number; columns: number[] }
export async function* recordingRows(file: string, segment: number, onlyChannel?: number, range?: Range) {
  const input = createReadStream(file, { encoding: 'utf8', start: range?.start, end: range?.end })
  const lines = createInterface({ input, crlfDelay: Infinity })
  let indexes = range?.columns
  let row = 0
  try {
    for await (const line of lines) {
      if (!indexes) {
        indexes = columnIndexes(line)
        continue
      }
      if (range && row++ % channels + 1 !== onlyChannel) continue
      const columns = line.split(',')
      if (onlyChannel !== undefined && Number(columns[indexes[5]]) !== onlyChannel) {
        if (range) throw conflict('封存信号通道顺序与采集清单不符')
        continue
      }
      const [seg, frame, device, elapsed, gap, channel, source, detector, received, phase,
        raw730, raw808, raw850, quality730, quality808, quality850] = indexes.map((index) => columns[index])
      if (Number(seg) !== segment || !channel || !phase) throw badRequest('封存信号与采集段不符')
      yield {
        frame: numberOrNull(frame),
        deviceMs: numberOrNull(device),
        elapsed: numberOrNull(elapsed),
        gapBefore: gap === '1' ? true : gap === '0' ? false : null,
        channel: Number(channel),
        source: numberOrNull(source),
        detector: numberOrNull(detector),
        receivedEpochMs: numberOrNull(received) || null,
        phase,
        intensity: [raw730, raw808, raw850].map(numberOrNull),
        quality: [quality730, quality808, quality850].map((flag) => flag || null),
      }
    }
  } finally {
    lines.close()
    input.destroy()
  }
}

export async function recordingPage(
  file: string, segment: number, channel: number, skip: number, take: number, index?: FrameIndex,
) {
  if (take <= 0 || (index && skip >= index.offsets.length - 1)) return []
  const stop = index ? Math.min(skip + take, index.offsets.length - 1) : skip + take
  const range = index
    ? { start: index.offsets[skip], end: index.offsets[stop] - 1, columns: index.columns }
    : undefined
  const frames = []
  let seen = index ? skip : 0
  for await (const row of recordingRows(file, segment, channel, range)) {
    if (seen++ < skip) continue
    frames.push(row)
    if (frames.length === take) break
  }
  if (index && (frames.length !== stop - skip || (await fileStamp(file)) !== index.stamp))
    throw conflict('读取时封存信号发生变化，请重试')
  return frames
}

export function csvLine(values: readonly (string | number | boolean | null | undefined)[]) {
  return values.map((value) => {
    if (value == null) return ''
    if (typeof value === 'number' && !Number.isFinite(value)) return ''
    const cell = String(value)
    return /[",\r\n]/.test(cell) ? '"' + cell.replaceAll('"', '""') + '"' : cell
  }).join(',') + '\r\n'
}

export async function* recordingCsv(file: string, segment: number, source: string) {
  yield csvLine([
    'recording_source', 'segment', 'channel', 'source', 'detector', 'frame', 'device_ms', 'elapsed_s',
    'received_epoch_ms', 'gap_before', 'phase',
    ...wavelengths.map((wave) => 'raw' + wave), ...wavelengths.map((wave) => 'quality' + wave),
  ])
  for await (const row of recordingRows(file, segment)) {
    yield csvLine([
      source, segment, row.channel, row.source, row.detector, row.frame, row.deviceMs, row.elapsed,
      row.receivedEpochMs, row.gapBefore == null ? null : Number(row.gapBefore),
      row.phase, ...row.intensity, ...row.quality,
    ])
  }
}

export function qualityCsv(seg: Summary['segments'][number], source: string, version: number) {
  return csvLine([
    'recording_source', 'analysis_version', 'segment', 'channel', 'source', 'detector',
    'wavelength_nm', 'cv_percent', 'low_count', 'high_count', 'missing_count', 'jump_count',
    'reference_count', 'reference_intensity', 'wavelength_usable', 'channel_level', 'included',
  ]) + seg.channels.flatMap((channel) => channel.waves.map((wave) => csvLine([
    source, version, seg.segment, channel.channel, channel.source, channel.detector,
    wave.wave, wave.cv, wave.low, wave.high, wave.missing, wave.jumps, wave.referenceCount,
    wave.reference, wave.usable, channel.level, channel.included,
  ]))).join('')
}
