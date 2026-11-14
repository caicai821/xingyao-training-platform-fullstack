export function nextCode(codes: string[], prefix: string, pad = 3): string {
  // 只解析同前缀（含年份）的编号，避免 RW-2026 续接 RW-2025 的序号。
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`)
  const max = codes.reduce((current, code) => {
    const match = pattern.exec(code)
    if (!match) return current
    const sequence = Number(match[1])
    return Number.isFinite(sequence) ? Math.max(current, sequence) : current
  }, 0)
  return `${prefix}-${String(max + 1).padStart(pad, '0')}`
}

export function yearPrefix(base: string, date = new Date()): string {
  return `${base}-${date.getFullYear()}`
}

interface CodeDelegate {
  findFirst(args: {
    where: { code: { startsWith: string } }
    orderBy: { code: 'desc' }
    select: { code: true }
  }): Promise<{ code: string } | null>
}

/**
 * 生成下一个顺序编号：只按前缀扫描唯一索引取最大 code，不再全表拉取。
 * 依赖编号定长零填充（pad=3，即同前缀每年 < 1000 条）保证字典序 = 数值序；
 * 并发冲突仍由调用方的 P2002 重试兜底。
 */
export async function nextSequentialCode(
  delegate: CodeDelegate,
  prefix: string,
  pad = 3,
): Promise<string> {
  const latest = await delegate.findFirst({
    where: { code: { startsWith: `${prefix}-` } },
    orderBy: { code: 'desc' },
    select: { code: true },
  })
  return nextCode(latest ? [latest.code] : [], prefix, pad)
}