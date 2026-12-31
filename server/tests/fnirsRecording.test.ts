import { createHash } from 'node:crypto'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { recordingIndex, recordingPage, recordingRows } from '../src/services/fnirs/recording.js'

const header = '\uFEFFsegment,channel,frame,device_ms,elapsed_s,gap_before,source,detector,phase,received_epoch_ms,' +
  'raw730,raw808,raw850,quality730,quality808,quality850\r\n'
function csv(frames: number) {
  const rows = []
  for (let i = 0; i < frames; i++) {
    const tick = i < 50 ? i : i + 3
    for (let ch = 1; ch <= 48; ch++) {
      rows.push([2, ch, 800 + tick, 1000 + tick * 1000 / 11, tick / 11, Number(i === 50), 2, 3,
        'FORMAL', i ? 1700000000000 + i : 0, i, ch === 48 ? '' : ch, i + ch, 'GOOD', '', '复核'].join(','))
    }
  }
  return header + rows.join('\n')
}
const manifest = (frames: number, text: string) => ({
  segment: 2, frames, signalsHash: createHash('sha256').update(text).digest('hex'),
})
async function fixture(text: string) {
  const dir = await mkdtemp(join(tmpdir(), 'fnirs-recording-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'signals.csv')
  await writeFile(file, text)
  return file
}

describe('近红外封存帧索引', () => {
  it('并发复用索引，跨块、换通道和不足一页的末帧均与完整顺序读取一致', async () => {
    const text = csv(157)
    expect(Buffer.byteLength(text)).toBeGreaterThan(512 * 1024)
    const file = await fixture(text)
    const seg = manifest(157, text)
    const [index, other] = await Promise.all([recordingIndex(file, seg), recordingIndex(file, seg)])
    expect(index).toBeDefined()
    expect(index).toBe(other)
    const rows = []
    for await (const row of recordingRows(file, 2)) rows.push(row)
    for (const [skip, take, channel] of [[0, 1, 1], [50, 50, 1], [50, 50, 48], [97, 20, 24], [150, 50, 48], [157, 1, 1]]) {
      const expected = rows.filter((r) => r.channel === channel).slice(skip, skip + take)
      expect(await recordingPage(file, 2, channel, skip, take, index)).toEqual(expected)
    }
    expect(await recordingPage(file, 2, 48, 50, 1, index)).toMatchObject([{
      frame: 853, gapBefore: true, intensity: [50, null, 98], quality: ['GOOD', null, '复核'],
    }])
    expect(await recordingPage(file, 2, 48, 156, 1, index)).toMatchObject([{ frame: 959 }])
  })

  it('无摘要时按列筛选旧文件，即使通道排列不同也能分页', async () => {
    const rows = csv(2).slice(header.length).split('\n')
    const file = await fixture(header + [rows[1], rows[0], rows[49], rows[48]].join('\r\n') + '\r\n')
    const index = await recordingIndex(file, { segment: 2, frames: 2 })
    expect(index).toBeUndefined()
    expect(await recordingPage(file, 2, 2, 1, 2, index)).toMatchObject([{ frame: 801, channel: 2 }])
  })

  it('同路径等长替换使旧索引失效，摘要校验失败后可用正确清单重建', async () => {
    const text = csv(2) + '\n'
    const file = await fixture(text)
    const seg = manifest(2, text)
    const index = await recordingIndex(file, seg)
    const changed = text.replaceAll(',800,', ',700,')
    await writeFile(file + '.new', changed)
    await rename(file + '.new', file)
    await expect(recordingPage(file, 2, 1, 0, 1, index)).rejects.toMatchObject({ statusCode: 409 })
    await expect(recordingIndex(file, seg)).rejects.toThrow('摘要')
    const rebuilt = await recordingIndex(file, manifest(2, changed))
    expect(await recordingPage(file, 2, 1, 0, 1, rebuilt)).toMatchObject([{ frame: 700, receivedEpochMs: null }])
  })

  it.each(['', '\n'])('缺最后一行不得误判为完整末帧，尾换行 %j', async (ending) => {
    const text = csv(2).split('\n').slice(0, -1).join('\n') + ending
    await expect(recordingIndex(await fixture(text), manifest(2, text))).rejects.toMatchObject({ statusCode: 409 })
  })

  it('行数正确但目标通道被重复通道替代时拒绝错位数据', async () => {
    const text = csv(2).replace('2,48,801,', '2,47,801,')
    const file = await fixture(text)
    const index = await recordingIndex(file, manifest(2, text))
    await expect(recordingPage(file, 2, 48, 1, 1, index)).rejects.toMatchObject({ statusCode: 409 })
  })
})
