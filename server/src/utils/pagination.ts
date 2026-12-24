const DEFAULT_PAGE_SIZE = 200
const MAX_PAGE_SIZE = 200

export interface PageParams {
  page: number
  pageSize: number
}

export interface PaginationMeta extends PageParams {
  total: number
  totalPages: number
}

export function resolvePagination(input: { page?: number; pageSize?: number }) {
  const page = Math.max(1, Math.floor(input.page ?? 1))
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(input.pageSize ?? DEFAULT_PAGE_SIZE)),
  )
  return { page, pageSize }
}

export function buildPaginationMeta(
  total: number,
  { page, pageSize }: PageParams,
) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  }
}

/** 首页或非空末页不足一页时，返回行数足以确定总数。越界空页仍要查总数。 */
export async function readPage<T>(
  { page, pageSize }: PageParams,
  find: (range: { skip: number; take: number }) => Promise<T[]>,
  count: () => Promise<number>,
) {
  const skip = (page - 1) * pageSize
  const items = await find({ skip, take: pageSize })
  const needsCount = items.length === pageSize || (skip > 0 && items.length === 0)
  return { items, total: needsCount ? await count() : skip + items.length }
}
