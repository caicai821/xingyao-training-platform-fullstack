import { describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { signalPage, windowIssue } from '../../src/pages/fnirs/signalWindow.js'
import type { Summary } from '../src/services/fnirs/protocol.js'
import { query, series, statistics } from '../src/services/fnirs/signals.js'

function samples(seconds: number) {
  const data = new Float64Array(22 * 11 * seconds)
  for (let i = 0; i < data.length / 22; i++) {
    data[22 * i] = i / 11
    data[22 * i + 14] = i
  }
  return data
}

describe('近红外自定义分析窗', () => {
  it('细查分页完整覆盖原始分析窗，尾页不越界，亚秒窗不扩展', () => {
    expect(signalPage(60, 360, 0)).toEqual({ from: 60, to: 180, count: 3 })
    expect(signalPage(60, 360, 1)).toEqual({ from: 180, to: 300, count: 3 })
    expect(signalPage(60, 360, 2)).toEqual({ from: 300, to: 360, count: 3 })
    expect(signalPage(3599.5, 3600, 0)).toEqual({ from: 3599.5, to: 3600, count: 1 })
    expect(signalPage(10.2, 130.2, 0).count).toBe(1)
    expect(windowIssue(3599.5, 3600)).toBe('')
    expect(windowIssue(0, 1200)).toBe('')
    for (const [a, b] of [[0, 1200.01], [-1, 10], [3599, 3601], [1, 1], [2, 1], [NaN, 2]]) {
      expect(windowIssue(a, b)).not.toBe('')
    }
  })

  it('小数起点逐页读取波形，所有时间戳和数值与一次取窗逐点一致', async () => {
    const data = samples(361)
    const dir = await mkdtemp(join(tmpdir(), 'fnirs-detail-'))
    const summary = { segments: [{ segment: 1 }] } as Summary
    try {
      await writeFile(join(dir, '1-1.dat'), Buffer.from(data.buffer))
      const points = []
      const start = 60.01, end = 360.51
      for (let i = 0; i < 3; i++) {
        const { from, to } = signalPage(start, end, i)
        const page = await series(dir, summary, query.parse({ start: from, end: to }))
        points.push(...page.points.map((p) => p.slice(0, 2)))
      }
      const result = statistics(data, 14, start, end)
      expect(points).toHaveLength(result.expected)
      expect(points).toEqual(Array.from({ length: result.n }, (_, i) => [(661 + i) / 11, 661 + i]))
      await expect(series(dir, summary, query.parse({ start: 60, end: 180.01 }))).rejects.toThrow('120')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('按起止时刻分别定位采样点，相同窗长可以包含不同点数', () => {
    const data = samples(61)
    const a = statistics(data, 14, 60, 60.5)
    const b = statistics(data, 14, 60.01, 60.51)
    expect(a).toMatchObject({ n: 6, expected: 6, stats: { min: 660, max: 665 } })
    expect(b).toMatchObject({ n: 5, expected: 5, stats: { min: 661, max: 665, mean: 663 } })
    expect(statistics(data, 14, 60.51, 61)).toMatchObject({
      n: 5, expected: 5, stats: { min: 666, max: 670 },
    })
  })

  it('恰在采样点处分窗不重叠，保留左端，排除右端', () => {
    const data = samples(2)
    for (const t of [6 / 11, 6 / 11 + 1e-9]) {
      expect(statistics(data, 14, 0, t)).toMatchObject({ n: 6, expected: 6, stats: { max: 5 } })
      expect(statistics(data, 14, t, 1)).toMatchObject({ n: 5, expected: 5, stats: { min: 6 } })
    }
    expect(statistics(data, 14, 0.01, 0.02)).toMatchObject({ n: 0, expected: 0, stats: null })
    expect(statistics(data, 14, 0, 0.05)).toMatchObject({ n: 1, expected: 1, stats: null })
  })

  it('不能用实际点数代替应有点数，截断、非有限值与窗内断点仍使统计无效', () => {
    const data = samples(1)
    expect(statistics(data, 14, 0.5, 1.2)).toMatchObject({ n: 5, expected: 8, stats: null })
    data[22 * 6 + 1] = 1
    expect(statistics(data, 14, 0.5, 1).stats).not.toBeNull()
    expect(statistics(data, 14, 0.4, 1).stats).toBeNull()
    data[22 * 8 + 14] = NaN
    expect(statistics(data, 14, 0.5, 1)).toMatchObject({ n: 4, expected: 5, stats: null })
  })
})
