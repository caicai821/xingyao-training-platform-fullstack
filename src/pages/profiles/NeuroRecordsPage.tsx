import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  BarChart3,
  BrainCircuit,
  Building2,
  CalendarDays,
  ClipboardList,
  FileText,
  LineChart,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  type LucideIcon,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { WorkspaceHero } from '@/components/domain/WorkspaceHero'
import { NeuroGradeBadge } from '@/components/domain/neuro/NeuroGradeBadge'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  SearchInput,
  Select,
  Skeleton,
  StatStrip,
} from '@/components/ui'
import { neuroNewHref, neuroRecordHref } from '@/lib/neuroRoutes'
import neuroFnirsHero from '@/assets/neuro-fnirs-hero.webp'
import neuroBciHero from '@/assets/neuro-bci-hero.webp'
import {
  NEURO_RECORD_STATUS_LABELS,
  type BciRecordContent,
  type FnirsReportContent,
  type NeuroGrade,
  type NeuroModality,
  type NeuroRecord,
  type NeuroRecordStatus,
} from '@/types'

const STATUS_TONE: Record<NeuroRecordStatus, 'neutral' | 'warning' | 'success'> = {
  draft: 'warning',
  active: 'success',
  void: 'neutral',
}

const GRADE_ORDER: NeuroGrade[] = ['severe', 'moderate', 'mild', 'normal']

interface NeuroModuleConfig {
  label: string
  heroTitle: string
  heroDescription: string
  artwork: string
  createLabel: string
  listTitle: string
  searchPlaceholder: string
  emptyTitle: string
  emptyDescription: string
  Icon: LucideIcon
  steps: Array<{ title: string; description: string }>
  guideTitle: string
  guideDescription: string
  guideItems: Array<{ icon: LucideIcon; title: string; description: string }>
}

const MODULE_CONFIG: Record<NeuroModality, NeuroModuleConfig> = {
  fnirs: {
    label: '近红外神经功能评估',
    heroTitle: '近红外神经功能评估',
    heroDescription:
      '录入并查看机构出具的近红外评估与训练方案报告，发布生效后同步到学员能力画像。',
    artwork: neuroFnirsHero,
    createLabel: '录入评估报告',
    listTitle: '评估报告',
    searchPlaceholder: '搜索学员、报告或机构',
    emptyTitle: '还没有近红外评估记录',
    emptyDescription:
      '把机构出具的近红外神经功能评估与个性化训练方案整理进来，方便后续训练和复评时随时查看。',
    Icon: BrainCircuit,
    steps: [
      { title: '选择学员并上传原件', description: '在页面上方选择学员，上传机构出具的 PDF 或图片报告。' },
      { title: '录入评估与训练模块', description: '整理评估分级、训练模块、fNIRS-NFT 方案与课程安排。' },
      { title: '发布生效', description: '核对后发布，评估摘要与训练建议会同步到学员画像。' },
    ],
    guideTitle: '一份完整的评估方案',
    guideDescription: '机构报告通常包含以下内容，发布后可在报告详情中完整查看。',
    guideItems: [
      { icon: ClipboardList, title: '评估摘要', description: '诊断分层、严重程度、量表记录与合作表现。' },
      { icon: BarChart3, title: '神经功能分级', description: 'ASD 绑定维度或 ADHD 评估范式的分级结果。' },
      { icon: Target, title: '个性化训练方案', description: '训练模块、靶点、频次与 fNIRS-NFT 参数。' },
      { icon: CalendarDays, title: '课程与复评安排', description: '周课程编排、家庭建议和阶段复评节点。' },
    ],
  },
  bci: {
    label: '脑机接口训练',
    heroTitle: '脑机接口训练',
    heroDescription:
      '记录每次训练的范式、完成情况与核心指标，持续跟进学员的专注与配合表现。',
    artwork: neuroBciHero,
    createLabel: '录入训练记录',
    listTitle: '训练记录',
    searchPlaceholder: '搜索学员、范式或机构',
    emptyTitle: '还没有脑机接口训练记录',
    emptyDescription:
      '按机构出具的训练记录或阶段报告录入，让每次训练的参数和指标都能连续追踪。',
    Icon: Activity,
    steps: [
      { title: '选择学员并上传原件', description: '在页面上方选择学员，上传 PDF 或图片格式的训练报告。' },
      { title: '填写训练参数与指标', description: '记录训练范式、时长、完成情况和通用指标表。' },
      { title: '发布生效', description: '发布后最近一次训练会同步展示在学员能力画像中。' },
    ],
    guideTitle: '训练记录包含什么',
    guideDescription: '按机构出具的单次训练报告或阶段记录整理，适配不同设备与训练范式。',
    guideItems: [
      { icon: Activity, title: '训练设置', description: '训练范式、训练目标、单次时长与训练频次。' },
      { icon: BadgeCheck, title: '完成情况', description: '完成轮次、配合表现与治疗师训练结论。' },
      { icon: LineChart, title: '通用指标表', description: '完成率、持续注意时长、平均反应时等指标。' },
      { icon: CalendarDays, title: '安全与复评', description: '不适反应记录、签字日期与后续训练建议。' },
    ],
  },
}

function summarizeFnirs(content: FnirsReportContent) {
  const items = content.evaluation.items.filter((item) => item.label.trim())
  const gradeCounts = new Map<NeuroGrade, number>()
  for (const item of items) {
    if (item.grade === 'unknown') continue
    gradeCounts.set(item.grade, (gradeCounts.get(item.grade) ?? 0) + 1)
  }
  const gradeBadges = GRADE_ORDER
    .filter((grade) => (gradeCounts.get(grade) ?? 0) > 0)
    .map((grade) => ({ grade, count: gradeCounts.get(grade) ?? 0 }))
  const includedModules = content.modules.filter(
    (module) => module.included && (module.name.trim() || module.paradigm.trim()),
  ).length
  const namedModules = content.modules.filter(
    (module) => module.name.trim() || module.paradigm.trim(),
  ).length
  return {
    itemCount: items.length,
    gradeBadges,
    moduleCount: includedModules || namedModules,
    nftIncluded: content.nftPlan.included,
  }
}

function summarizeBci(content: BciRecordContent) {
  return {
    paradigm: content.training.paradigm.trim(),
    duration: content.training.duration.trim(),
    frequency: content.training.frequency.trim(),
    metrics: content.metrics.filter((metric) => metric.name.trim()).slice(0, 4),
  }
}

function RecordHighlights({ record }: { record: NeuroRecord }) {
  if (record.content.kind === 'fnirs') {
    const summary = summarizeFnirs(record.content)
    if (!summary.itemCount && !summary.moduleCount && !summary.nftIncluded) return null
    return (
      <div className="mt-3.5 flex flex-wrap items-center gap-2 sm:pl-[3.625rem]">
        {summary.itemCount > 0 && (
          <span className="neuro-chip">
            <ClipboardList aria-hidden="true" />
            评估维度 {summary.itemCount} 项
          </span>
        )}
        {summary.gradeBadges.map(({ grade, count }) => (
          <span
            key={grade}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-caption text-ink-500"
          >
            <NeuroGradeBadge grade={grade} />
            <span className="tnum">×{count}</span>
          </span>
        ))}
        {summary.moduleCount > 0 && (
          <span className="neuro-chip">
            <Target aria-hidden="true" />
            训练模块 {summary.moduleCount} 个
          </span>
        )}
        {summary.nftIncluded && (
          <span className="neuro-chip">
            <Sparkles aria-hidden="true" />
            含 fNIRS-NFT 方案
          </span>
        )}
      </div>
    )
  }

  const summary = summarizeBci(record.content)
  if (!summary.paradigm && !summary.duration && !summary.frequency && !summary.metrics.length) {
    return null
  }
  return (
    <div className="mt-3.5 space-y-2.5 sm:pl-[3.625rem]">
      {(summary.paradigm || summary.duration || summary.frequency) && (
        <div className="flex flex-wrap items-center gap-2">
          {summary.paradigm && (
            <span className="neuro-chip">
              <Activity aria-hidden="true" />
              {summary.paradigm}
            </span>
          )}
          {summary.duration && <span className="neuro-chip">{summary.duration}</span>}
          {summary.frequency && <span className="neuro-chip">{summary.frequency}</span>}
        </div>
      )}
      {summary.metrics.length > 0 && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]">
          {summary.metrics.map((metric, index) => (
            <div
              key={`${metric.name}-${index}`}
              className="min-w-0 rounded-tile border border-line bg-ink-50/50 px-3 py-2"
            >
              <dt className="truncate text-[11px] leading-4 text-ink-400" title={metric.name}>
                {metric.name}
              </dt>
              <dd
                className="tnum mt-0.5 truncate text-label font-semibold leading-5 text-ink-900"
                title={`${metric.value}${metric.unit ? ` ${metric.unit}` : ''}`}
              >
                {metric.value || '—'}
                {metric.unit && (
                  <span className="ml-0.5 text-caption font-normal text-ink-500">{metric.unit}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function NeuroRecordCard({
  record,
  learnerName,
  learnerCode,
}: {
  record: NeuroRecord
  learnerName: string
  learnerCode?: string
}) {
  const config = MODULE_CONFIG[record.modality]
  const Icon = config.Icon
  const href = neuroRecordHref(record.learnerId, record.id, record.modality)

  return (
    <Card hoverable className="neuro-record-card group">
      <Link to={href} className="neuro-record-card__link block rounded-card p-4 sm:p-5">
        <div className="flex items-start gap-3.5">
          <span className="neuro-icon-plate flex size-11 shrink-0 items-center justify-center rounded-[13px] [&>svg]:size-5">
            <Icon aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-label font-semibold text-ink-900">{learnerName}</span>
              {learnerCode && <span className="text-caption text-ink-400">{learnerCode}</span>}
              <Badge tone={STATUS_TONE[record.status]} dot>
                {NEURO_RECORD_STATUS_LABELS[record.status]}
              </Badge>
              {record.revision > 1 && (
                <span className="text-caption text-ink-400">第 {record.revision} 版</span>
              )}
            </div>
            <h3 className="mt-1 break-words text-[15px] font-semibold leading-6 text-ink-900 transition-colors group-hover:text-brand-700">
              {record.title}
            </h3>
            {record.summary && (
              <p className="mt-1 line-clamp-2 text-caption leading-5 text-ink-500">{record.summary}</p>
            )}
          </div>
          <span
            className="hidden size-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-400 transition group-hover:border-brand-200 group-hover:bg-brand-50 group-hover:text-brand-700 sm:inline-flex"
            aria-hidden="true"
          >
            <ArrowRight className="size-4" />
          </span>
        </div>

        <RecordHighlights record={record} />

        <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line/70 pt-3 text-caption text-ink-500">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-3.5 text-ink-400" aria-hidden="true" />
            <span className="tnum">{record.reportDate}</span>
          </span>
          {record.institutionName && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Building2 className="size-3.5 shrink-0 text-ink-400" aria-hidden="true" />
              <span className="max-w-[16rem] truncate">{record.institutionName}</span>
            </span>
          )}
          {record.sourceFile && (
            <span className="inline-flex items-center gap-1.5">
              <FileText className="size-3.5 text-ink-400" aria-hidden="true" />
              含报告原件
            </span>
          )}
        </div>
      </Link>
    </Card>
  )
}

export default function NeuroRecordsPage({ modality }: { modality: NeuroModality }) {
  const config = MODULE_CONFIG[modality]
  const Icon = config.Icon
  const { learners, services } = useAppData()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [createLearnerId, setCreateLearnerId] = useState('')
  const [state, setState] = useState<{
    records?: NeuroRecord[]
    error?: string
  }>({})
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setState({})
    void services.neuro
      .listAll()
      .then((records) => {
        if (alive) setState({ records })
      })
      .catch((cause) => {
        if (alive) setState({ error: errorMessage(cause) })
      })
    return () => {
      alive = false
    }
  }, [services, tick])

  const learnerById = useMemo(
    () => new Map(learners.map((learner) => [learner.id, learner])),
    [learners],
  )

  const loaded = Boolean(state.records)
  const modalityRecords = useMemo(
    () => (state.records ?? []).filter((record) => record.modality === modality),
    [modality, state.records],
  )

  const counts = useMemo(() => {
    const active = modalityRecords.filter((record) => record.status === 'active').length
    const draft = modalityRecords.filter((record) => record.status === 'draft').length
    const learnerIds = new Set(modalityRecords.map((record) => record.learnerId))
    return { total: modalityRecords.length, active, draft, learners: learnerIds.size }
  }, [modalityRecords])

  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return modalityRecords
      .filter((record) => {
        if (!keyword) return true
        const learner = learnerById.get(record.learnerId)
        return [
          learner?.name,
          learner?.code,
          record.title,
          record.institutionName,
          record.summary,
          record.reportDate,
        ].some((value) => value?.toLowerCase().includes(keyword))
      })
      .sort((left, right) => {
        if (left.reportDate !== right.reportDate) return left.reportDate < right.reportDate ? 1 : -1
        return left.createdAt < right.createdAt ? 1 : -1
      })
  }, [learnerById, modalityRecords, query])

  const canCreate = Boolean(createLearnerId && learnerById.has(createLearnerId) && learnerById.get(createLearnerId)?.status !== 'archived')
  const handleCreate = () => {
    if (!canCreate) return
    navigate(neuroNewHref(createLearnerId, modality))
  }

  const statValue = (value: number) =>
    loaded ? value : <span className="text-ink-300">—</span>
  const recordWord = modality === 'fnirs' ? '评估记录' : '训练记录'

  return (
    <div className="neuro-module-page mx-auto w-full max-w-page animate-fade-up pb-2" data-module={modality}>
      <WorkspaceHero
        title={config.heroTitle}
        description={config.heroDescription}
        artwork={config.artwork}
        actions={
          <>
            <Select
              value={canCreate ? createLearnerId : ''}
              onChange={(event) => setCreateLearnerId(event.target.value)}
              className="neuro-hero-select"
              aria-label="选择学员"
            >
              <option value="">先选择学员</option>
              {learners.filter(item => item.status !== 'archived').map((learner) => (
                <option key={learner.id} value={learner.id}>
                  {learner.name} · {learner.code}
                </option>
              ))}
            </Select>
            <Button
              size="lg"
              icon={<Plus />}
              className="neuro-hero-cta"
              disabled={!canCreate}
              title={!canCreate ? '请先选择学员' : undefined}
              onClick={handleCreate}
            >
              {config.createLabel}
            </Button>
          </>
        }
      />

      <StatStrip
        className="neuro-stat-strip mt-4"
        items={[
          { label: recordWord, value: statValue(counts.total), hint: '含草稿与已生效' },
          { label: '已生效', value: statValue(counts.active), hint: '同步至能力画像' },
          { label: '草稿待发布', value: statValue(counts.draft), hint: '核对后发布生效' },
          { label: '覆盖学员', value: statValue(counts.learners), hint: '已关联报告' },
        ]}
      />

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <section aria-label={`${config.label}记录列表`} className="min-w-0 space-y-3.5">
          {state.error && (
            <Alert
              tone="danger"
              title="记录加载失败"
              description={state.error}
              action={
                <Button
                  variant="outline"
                  size="sm"
                  icon={<RefreshCw />}
                  onClick={() => setTick((value) => value + 1)}
                >
                  重新加载
                </Button>
              }
            />
          )}

          {!state.error && (
            <Card className="neuro-list-toolbar px-4 py-3.5 sm:px-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="neuro-icon-plate flex size-9 shrink-0 items-center justify-center rounded-[11px] [&>svg]:size-4">
                    <Icon aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-title font-semibold text-ink-900">{config.listTitle}</h2>
                    <p className="text-caption text-ink-400">
                      {loaded
                        ? `共 ${modalityRecords.length} 条${query.trim() ? ` · 当前显示 ${rows.length} 条` : ''}`
                        : '正在加载记录…'}
                    </p>
                  </div>
                </div>
                {loaded && modalityRecords.length > 0 && (
                  <div className="w-full sm:ml-auto sm:w-72">
                    <SearchInput
                      value={query}
                      onChange={setQuery}
                      placeholder={config.searchPlaceholder}
                      className="w-full"
                    />
                  </div>
                )}
              </div>
            </Card>
          )}

          {!state.error && !loaded && (
            <div className="space-y-3" aria-label="正在加载记录">
              {[0, 1, 2].map((item) => (
                <Card key={item} className="p-4 sm:p-5">
                  <div className="flex items-start gap-3.5">
                    <Skeleton className="size-11 shrink-0 rounded-[13px]" />
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <Skeleton className="h-3.5 w-36" />
                      <Skeleton className="h-4 w-64 max-w-full" />
                      <Skeleton className="h-3 w-full max-w-md" />
                      <div className="flex gap-2 pt-1">
                        <Skeleton className="h-6 w-24 rounded-full" />
                        <Skeleton className="h-6 w-20 rounded-full" />
                      </div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {!state.error && loaded && modalityRecords.length === 0 && (
            <Card className="neuro-empty-card overflow-hidden">
              <div className="px-5 py-8 sm:px-8 sm:py-10">
                <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
                  <span className="neuro-empty-card__icon flex size-14 items-center justify-center rounded-[18px] [&>svg]:size-6">
                    <Icon aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-section font-semibold text-ink-900">{config.emptyTitle}</h3>
                  <p className="mt-1.5 max-w-lg text-label leading-6 text-ink-500">
                    {config.emptyDescription}
                  </p>
                  <ol className="mt-6 grid w-full gap-3 text-left sm:grid-cols-3">
                    {config.steps.map((step, index) => (
                      <li
                        key={step.title}
                        className="rounded-tile border border-line/80 bg-surface/75 p-3.5"
                      >
                        <span className="neuro-empty-step-index inline-flex size-6 items-center justify-center rounded-full text-[11px] font-semibold">
                          {index + 1}
                        </span>
                        <p className="mt-2 text-label font-semibold text-ink-800">{step.title}</p>
                        <p className="mt-1 text-caption leading-5 text-ink-500">{step.description}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </Card>
          )}

          {!state.error && loaded && modalityRecords.length > 0 && rows.length === 0 && (
            <Card>
              <EmptyState
                icon={<Search />}
                title="没有符合条件的记录"
                description={`没有找到与“${query.trim()}”匹配的${config.label}记录。`}
                action={
                  <Button variant="outline" size="sm" onClick={() => setQuery('')}>
                    清空搜索
                  </Button>
                }
              />
            </Card>
          )}

          {!state.error && loaded && rows.length > 0 && (
            <ul className="space-y-3">
              {rows.map((record) => {
                const learner = learnerById.get(record.learnerId)
                return (
                  <li key={record.id}>
                    <NeuroRecordCard
                      record={record}
                      learnerName={learner?.name ?? '未知学员'}
                      learnerCode={learner?.code}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <aside aria-label="模块说明" className="min-w-0 space-y-4">
          <Card className="p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="neuro-guide-icon flex size-9 shrink-0 items-center justify-center rounded-[11px]">
                <Sparkles className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-title font-semibold text-ink-900">{config.guideTitle}</h2>
                <p className="mt-1 text-caption leading-5 text-ink-500">{config.guideDescription}</p>
              </div>
            </div>
            <ul className="mt-4 space-y-3">
              {config.guideItems.map((item) => {
                const ItemIcon = item.icon
                return (
                  <li key={item.title} className="flex items-start gap-2.5">
                    <span className="neuro-icon-plate mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[9px]">
                      <ItemIcon className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-label font-medium text-ink-800">{item.title}</p>
                      <p className="mt-0.5 text-caption leading-5 text-ink-500">{item.description}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>
        </aside>
      </div>
    </div>
  )
}
