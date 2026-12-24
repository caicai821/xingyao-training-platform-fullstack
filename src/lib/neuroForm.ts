import type {
  BciRecordContent,
  FnirsReportContent,
  NeuroRecordContent,
} from '@/types'

/** 深度去除字符串首尾空白，保持对象和数组结构不变。 */
function trimDeep<T>(value: T): T {
  if (typeof value === 'string') return value.trim() as T
  if (Array.isArray(value)) return value.map((item) => trimDeep(item)) as T
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      result[key] = trimDeep(item)
    }
    return result as T
  }
  return value
}

function prepareFnirs(content: FnirsReportContent): FnirsReportContent {
  const next = trimDeep(structuredClone(content))
  next.snapshot.scales = next.snapshot.scales.filter((item) => item.name || item.value || item.unit || item.note)
  for (const scale of next.snapshot.scales) {
    if (!scale.name) throw new Error('请填写量表名称，或删除空白的量表行')
  }
  next.snapshot.symptoms = next.snapshot.symptoms.filter(Boolean)

  next.evaluation.items = next.evaluation.items.filter((item) => item.label || item.note)
  for (const item of next.evaluation.items) {
    if (!item.label) throw new Error('请填写评估项名称，或删除空白的评估项')
  }

  const hasModuleContent = (item: FnirsReportContent['modules'][number]) =>
    Boolean(
      item.name || item.paradigm || item.frequency || item.startLevel || item.startTask
      || item.supportLevel || item.peerStrategy || item.durationNote || item.note
      || item.targets.some(Boolean) || item.abnormalities.some(Boolean) || item.progression.some(Boolean)
      || item.goals.short || item.goals.mid || item.goals.long,
    )
  next.modules = next.modules.filter(hasModuleContent)
  for (const module of next.modules) {
    if (!module.name) throw new Error('请填写训练模块名称，或删除空白的训练模块')
    module.targets = module.targets.filter(Boolean)
    module.abnormalities = module.abnormalities.filter(Boolean)
    module.progression = module.progression.filter(Boolean)
  }

  next.nftPlan.targets = next.nftPlan.targets.filter((item) => item.target || item.brainRegion || item.rationale)
  for (const target of next.nftPlan.targets) {
    if (!target.target) throw new Error('请填写 fNIRS-NFT 靶点名称，或删除空白的靶点行')
    if (!target.brainRegion) throw new Error(`请填写靶点「${target.target}」对应的脑区，或删除该行`)
  }
  next.nftPlan.monitoringIndicators = next.nftPlan.monitoringIndicators.filter(Boolean)

  next.schedule.rows = next.schedule.rows
    .map((row) => ({
      ...row,
      days: Array.from({ length: 5 }, (_, index) => (row.days[index] ?? '').trim()),
    }))
    .filter((row) => row.timeSlot || row.days.some(Boolean))
  for (const row of next.schedule.rows) {
    if (!row.timeSlot) throw new Error('请填写课表时段，或删除空白的时段行')
  }

  next.family.suggestions = next.family.suggestions.filter(Boolean)
  next.followUps = next.followUps
    .map((item) => ({ ...item, items: item.items.filter(Boolean) }))
    .filter((item) => item.timepoint || item.items.length || item.note)
  for (const followUp of next.followUps) {
    if (!followUp.timepoint) throw new Error('请填写复评时间点，或删除空白的复评行')
  }
  next.efficacy.indicators = next.efficacy.indicators.filter(Boolean)
  next.efficacy.criteria = next.efficacy.criteria.filter((item) => item.level || item.criteria)
  for (const criterion of next.efficacy.criteria) {
    if (!criterion.level) throw new Error('请填写疗效判定等级，或删除空白的判定行')
    if (!criterion.criteria) throw new Error(`请填写「${criterion.level}」对应的判定标准`)
  }
  return next
}

function prepareBci(content: BciRecordContent): BciRecordContent {
  const next = trimDeep(structuredClone(content))
  next.metrics = next.metrics.filter((item) => item.name || item.value || item.unit || item.note || item.findingKey)
  for (const metric of next.metrics) {
    if (!metric.name) throw new Error('请填写指标名称，或删除空白的指标行')
    if (metric.valueType === 'number' && metric.value && !Number.isFinite(Number(metric.value))) {
      throw new Error(`指标「${metric.name}」的数值格式不正确，请输入数字或改为文本型`)
    }
  }
  return next
}

/** 提交前清理空行、补齐空课表格并校验半填写的行，避免无效数据进入草稿或生效记录。 */
export function prepareNeuroContent(content: NeuroRecordContent): NeuroRecordContent {
  return content.kind === 'fnirs' ? prepareFnirs(content) : prepareBci(content)
}

export function formatNeuroFileSize(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return ''
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(size / 1024))} KB`
}
