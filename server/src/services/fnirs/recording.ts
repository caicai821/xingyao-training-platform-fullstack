import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { badRequest } from '../../utils/errors.js'
import type { Summary } from './protocol.js'

export const wavelengths = [730, 808, 850] as const

function numberOrNull(value: string | undefined) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export async function* recordingRows(file: string, segment: number, onlyChannel?: number) {
  const input = createReadStream(file, { encoding: 'utf8' })
  const lines = createInterface({ input, crlfDelay: Infinity })
  const header = [
    'segment', 'frame', 'device_ms', 'elapsed_s', 'gap_before', 'channel', 'source', 'detector',
    'received_epoch_ms', 'phase',
    ...wavelengths.map((wave) => 'raw' + wave),
    ...wavelengths.map((wave) => 'quality' + wave),
  ]
  let indexes: number[] | undefined
  try {
    for await (const line of lines) {
      const columns = line.split(',')
      if (!indexes) {
        columns[0] = columns[0].replace(/^\uFEFF/u, '')
        indexes = header.map((field) => columns.indexOf(field))
        if (indexes.some((index) => index < 0)) throw badRequest('无法识别封存信号表头')
        continue
      }
      if (onlyChannel !== undefined && Number(columns[indexes[5]]) !== onlyChannel) continue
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
  file: string, segment: number, channel: number, skip: number, take: number,
) {
  const frames = []
  let seen = 0
  for await (const row of recordingRows(file, segment, channel)) {
    if (seen++ < skip) continue
    frames.push(row)
    if (frames.length === take) break
  }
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
