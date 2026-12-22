import { PROFILE_BASIS, type ProfileBasisKey } from './profileBasis.js'

export const MONTHLY_DIMENSION_INSIGHT_VERSION = 'monthly-observation-v1'

export interface MonthlyDimensionInsights {
  version: typeof MONTHLY_DIMENSION_INSIGHT_VERSION
  generatedAt: string
  sourceFusionId?: string
  dimensions: Partial<Record<ProfileBasisKey, { text: string; oldestObservationAt: string }>>
}

/** 按滚动日历月计算，月末夹到目标月的最后一天。 */
export function monthlyObservationStart(asOf: Date): Date {
  const start = new Date(asOf)
  const originalDay = start.getUTCDate()
  start.setUTCDate(1)
  start.setUTCMonth(start.getUTCMonth() - 1)
  const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
  start.setUTCDate(Math.min(originalDay, lastDay))
  return start
}

/** 过期维度的整段描述可能含有窗口外观察，直接跳过。 */
export function currentMonthlyDescriptions(value: unknown, asOf: Date) {
  const insights = value as Partial<MonthlyDimensionInsights> | null | undefined
  if (insights?.version !== MONTHLY_DIMENSION_INSIGHT_VERSION || !insights.dimensions) return []
  const generated = Date.parse(insights.generatedAt ?? '')
  const start = monthlyObservationStart(asOf).getTime()
  if (!(generated >= start && generated <= asOf.getTime())) return []

  return (Object.keys(PROFILE_BASIS) as ProfileBasisKey[]).flatMap((key) => {
    const insight = insights.dimensions?.[key]
    const oldest = Date.parse(insight?.oldestObservationAt ?? '')
    const text = typeof insight?.text === 'string' ? insight.text.trim() : ''
    if (!text || !(oldest >= start && oldest <= generated)) return []
    return [{ name: PROFILE_BASIS[key].name, text }]
  })
}

export function monthlyDescriptionsNeedRefresh(value: unknown, asOf: Date, fusionId: string | null) {
  const insights = value as Partial<MonthlyDimensionInsights> | null | undefined
  if (insights?.version !== MONTHLY_DIMENSION_INSIGHT_VERSION || !insights.dimensions) return true
  const generated = Date.parse(insights.generatedAt ?? '')
  const start = monthlyObservationStart(asOf).getTime()
  return (insights.sourceFusionId ?? null) !== fusionId ||
    !(generated >= start && generated <= asOf.getTime()) ||
    Object.keys(insights.dimensions).length !== currentMonthlyDescriptions(insights, asOf).length
}
