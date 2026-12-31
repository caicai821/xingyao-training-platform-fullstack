const detailSeconds = 120
export const maxWindowSeconds = 1200
export const maxTime = 3600
// 与后端左闭右开的采样边界一致，避免小数运算多出一页。
const tolerance = 1e-7

export function windowIssue(start: number, end: number) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return '终点须大于起点'
  if (start < 0 || end > maxTime) return '起止时间须在 0–3600 秒内'
  if (end - start > maxWindowSeconds + tolerance) return '分析窗最长为 1200 秒'
  return ''
}

// 仅切分波形请求，分析窗和各通道特征始终使用原始起止时间。
export function signalPage(start: number, end: number, index: number) {
  const count = Math.max(1, Math.ceil((end - start - tolerance) / detailSeconds))
  const boundary = (page: number) => Number((start + page * detailSeconds).toFixed(9))
  return {
    count,
    from: index === 0 ? start : boundary(index),
    to: index === count - 1 ? end : boundary(index + 1),
  }
}
