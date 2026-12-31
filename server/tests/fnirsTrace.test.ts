import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import type { Summary } from '../src/services/fnirs/protocol.js'
import { query, trace } from '../src/services/fnirs/signals.js'

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }))

async function overview(frames: number, edits: [frame: number, col: number, value: number][]) {
  const data = new Float64Array(frames * 22)
  for (let i = 0; i < frames; i++) {
    data[i * 22] = i / 11
    for (let col = 2; col < 17; col++) data[i * 22 + col] = i + col
  }
  for (const [i, col, value] of edits) data[i * 22 + col] = value
  vi.mocked(readFile).mockResolvedValueOnce(Buffer.from(data.buffer))
  const summary = {
    version: 'test',
    segments: [{ segment: 1, frames, elapsed: (frames - 1) / 11 }],
  } as Summary
  return trace('fixture', summary, query.parse({}))
}

describe('近红外全段轨迹断点', () => {
  it('抽稀间隔内的非有限值仅中断对应波长或分量，下一采样点保留原值', async () => {
    const result = await overview(4070, [
      [2, 3, NaN], [3, 3, NaN], [1, 5, Infinity], [4, 10, -Infinity],
      [1, 14, NaN], [4, 16, NaN],
    ])
    expect(result.downsample).toBe(5)
    expect(result.raw[1]).toEqual([5 / 11, 7, 8, 9, 0, 2])
    expect(result.od[1]).toEqual([5 / 11, 10, 11, 12, 0, 1])
    expect(result.corrected[1]).toEqual([5 / 11, 13, 14, 15, 0, 4])
    expect(result.final[1]).toEqual([5 / 11, 19, 20, 21, 0, 5])
    expect(result.raw[2]).toEqual([10 / 11, 12, 13, 14])
  })

  it('整帧缺口仍中断全部曲线，末尾不足一个步长也检查缺测', async () => {
    const result = await overview(4070, [[2, 1, 1], [3, 3, NaN], [4068, 16, NaN]])
    for (const rows of [result.raw, result.od, result.corrected, result.final]) {
      expect(rows.length).toBeLessThanOrEqual(901)
      expect(rows[1].slice(4)).toEqual([1])
      expect(rows.at(-1)?.[0]).toBe(4069 / 11)
    }
    expect(result.raw.at(-1)).toHaveLength(4)
    expect(result.final.at(-1)?.slice(4)).toEqual([0, 4])
  })

  it('未抽稀时直接返回空值和原有缺帧标记', async () => {
    const result = await overview(4, [[1, 3, NaN], [3, 1, 1]])
    expect(result.raw).toEqual([
      [0, 2, 3, 4], [1 / 11, 3, null, 5], [2 / 11, 4, 5, 6], [3 / 11, 5, 6, 7, 1],
    ])
  })
})
