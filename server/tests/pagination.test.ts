import { describe, expect, it, vi } from 'vitest'
import { readPage } from '../src/utils/pagination.js'

describe('列表总数', () => {
  it.each([
    { total: 0, page: 1, items: [], counts: 0 },
    { total: 1, page: 1, items: [1], counts: 0 },
    { total: 2, page: 1, items: [1, 2], counts: 1 },
    { total: 3, page: 1, items: [1, 2], counts: 1 },
    { total: 3, page: 2, items: [3], counts: 0 },
    { total: 3, page: 3, items: [], counts: 1 },
  ])('共 $total 条时读取第 $page 页', async ({ total, page, items, counts }) => {
    const rows = Array.from({ length: total }, (_, i) => i + 1)
    const count = vi.fn(async () => rows.length)
    const result = await readPage(
      { page, pageSize: 2 },
      async ({ skip, take }) => rows.slice(skip, skip + take),
      count,
    )
    expect(result).toEqual({ items, total })
    expect(count).toHaveBeenCalledTimes(counts)
  })
})
