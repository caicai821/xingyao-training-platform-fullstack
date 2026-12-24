const DAY = 86_400_000

/** 每个日期只解析一次，按左闭右开的区间计数。 */
function countSeries(values: (string | undefined)[], count: number, start: number, step: number) {
  const result = Array<number>(count).fill(0)
  for (const value of values) {
    if (!value) continue
    const index = Math.floor((Date.parse(value) - start) / step)
    if (index >= 0 && index < count) result[index]++
  }
  return result
}

export function dailySeries(values: (string | undefined)[], days = 7, now = Date.now()) {
  const today = new Date(now)
  const start = today.setHours(0, 0, 0, 0) - (days - 1) * DAY
  return countSeries(values, days, start, DAY)
}

export function weeklySeries(values: (string | undefined)[], weeks = 8, now = Date.now()) {
  return countSeries(values, weeks, now - weeks * 7 * DAY, 7 * DAY)
}
