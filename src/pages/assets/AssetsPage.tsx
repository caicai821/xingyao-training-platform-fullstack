import { useLearnerFilter } from '@/hooks/useLearnerFilter'
import { SceneArchive } from '@/components/scenes/SceneArchive'
import { useContentChange } from '@/hooks/useMotion'
import { dateCutoff } from '@/lib/selectors'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, Image as ImageIcon, LayoutGrid, List, Plus, Trash2 } from 'lucide-react'
import { useAppData, useGoalMap, useLearnerMap } from '@/context/AppDataContext'
import {
  AnimatedNumber,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Pagination,
  SearchInput,
  Select,
  StatStrip,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@/components/ui'
import { BulkRemoval } from '@/components/domain/BulkRemoval'
import { SceneAssetRemovalDialog } from '@/components/domain/SceneAssetRemovalDialog'
import { SourceTypeBadge } from '@/components/domain/StatusBadges'
import { WorkspaceHero } from '@/components/domain/WorkspaceHero'
import { SceneAssetPreview } from '@/components/scenes/SceneAssetPreview'
import { getProjectionSource } from '@/components/scenes/sceneProjection'
import { SOURCE_TYPE_LABELS, TASK_STATUS_LABELS } from '@/lib/constants'
import { formatDate, relativeTime } from '@/lib/utils'
import type { SceneAsset, SceneSourceType, SceneTask, SceneTaskStatus } from '@/types'

type AssetSourceFilter = 'all' | 'import' | SceneSourceType
type AssetPurpose = '' | 'projection' | 'walk'

const purposeLabels = {
  projection: '可投影',
  walk: '可同步漫游',
} as const

const purposeOptions: Array<{ value: AssetPurpose; label: string }> = [
  { value: '', label: '全部用途' },
  { value: 'projection', label: purposeLabels.projection },
  { value: 'walk', label: purposeLabels.walk },
]

function normalizeTag(value: string) {
  return value.normalize('NFKC').trim().toLowerCase()
}

function assetPurpose(asset: SceneAsset, task?: SceneTask): string | undefined {
  if (getProjectionSource(asset, task, 'walk')) return purposeLabels.walk
  if (getProjectionSource(asset, task)) return purposeLabels.projection
  return undefined
}

function TagChips({
  tags,
  selected,
  onSelect,
}: {
  tags: string[]
  selected: string
  onSelect: (tag: string) => void
}) {
  const deduped = [...new Map(tags.map((tag) => [normalizeTag(tag), tag.trim()])).entries()]
    .filter(([key]) => key.length > 0)
  const current = deduped.find(([key]) => key === selected)
  const visible = (current ? [current, ...deduped.filter(([key]) => key !== selected)] : deduped).slice(0, 3)
  if (!visible.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {visible.map(([key, label]) => (
        <button
          key={key}
          type="button"
          title={`按标签筛选 ${label}`}
          aria-label={`按标签筛选 ${label}`}
          aria-pressed={key === selected}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onSelect(key === selected ? '' : key)
          }}
          className="relative z-10 max-w-full truncate rounded-md border border-transparent bg-ink-50 px-1.5 py-0.5 text-caption text-ink-600 transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500 aria-pressed:border-brand-200 aria-pressed:bg-brand-100 aria-pressed:text-brand-700"
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export default function AssetsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { assets: allAssets, learners, goals, tasks, services, removeAsset, refreshAll } = useAppData()
  const tagFilter = normalizeTag(params.get('tag') ?? '')
  const rawPurpose = params.get('purpose')
  const purposeFilter: AssetPurpose =
    rawPurpose === 'projection' || rawPurpose === 'walk' ? rawPurpose : ''
  const filtersRef = useRef<HTMLDivElement>(null)
  const lastParams = useRef<{ from: URLSearchParams; to: URLSearchParams } | null>(null)
  const [query, setQuery] = useState('')
  const [learnerFilter, setLearnerFilter, assets] = useLearnerFilter(allAssets)
  const [goalFilter, setGoalFilter] = useState('all')
  const [sourceFilter, setSourceFilter] = useState<AssetSourceFilter>('all')
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | SceneTaskStatus>('all')
  const [dateFilter, setDateFilter] = useState('all')
  const [view, setView] = useState<'grid' | 'table'>('grid')
  const [page, setPage] = useState(1)
  const [removing, setRemoving] = useState<SceneAsset | null>(null)

  const learnerMap = useLearnerMap()
  const goalMap = useGoalMap()
  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks])
  const pageSize = view === 'grid' ? 9 : 10

  const allTags = useMemo(() => {
    const map = new Map<string, string>()
    for (const { tags } of assets) {
      for (const tag of tags) {
        const key = normalizeTag(tag)
        if (key && !map.has(key)) map.set(key, tag.trim())
      }
    }
    return [...map].sort(([, a], [, b]) => a.localeCompare(b, 'zh-CN'))
  }, [assets])

  const rows = useMemo(() => {
    const keyword = normalizeTag(query)
    const cutoff = dateCutoff(dateFilter)
    return assets
      .filter((asset) => {
        if (goalFilter !== 'all' && asset.trainingGoalId !== goalFilter) return false
        if (cutoff !== null && !(Date.parse(asset.createdAt) >= cutoff)) return false
        const task = tasksById.get(asset.taskId)
        const source = task?.result?.roamPreview ? 'import' : asset.sourceType
        if (sourceFilter !== 'all' && source !== sourceFilter) return false
        if (taskStatusFilter !== 'all' && task?.status !== taskStatusFilter) return false
        if (tagFilter && !asset.tags.some((tag) => normalizeTag(tag) === tagFilter)) return false
        if (purposeFilter && !getProjectionSource(asset, task, purposeFilter === 'walk' ? 'walk' : undefined)) return false
        if (!keyword) return true
        return [asset.name, asset.sceneType, asset.description, ...asset.tags].some((value) =>
          normalizeTag(value).includes(keyword),
        )
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }, [
    assets,
    dateFilter,
    goalFilter,
    purposeFilter,
    query,
    sourceFilter,
    tagFilter,
    taskStatusFilter,
    tasksById,
  ])

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const changeRef = useContentChange<HTMLDivElement>(currentPage)
  const paged = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const resetPage = () => setPage(1)
  const advancedFilterCount = [learnerFilter, goalFilter, sourceFilter, taskStatusFilter, dateFilter]
    .filter((value) => value !== 'all').length
  const hasFilters = Boolean(query.trim() || tagFilter || purposeFilter || advancedFilterCount)

  const updateQuery = (next: { tag?: string; purpose?: string; clearLearner?: boolean }) => {
    const base = lastParams.current?.from === params ? lastParams.current.to : params
    const updated = new URLSearchParams(base)
    if (next.clearLearner) updated.delete('learner')
    if (next.tag === '') updated.delete('tag')
    else if (next.tag !== undefined) updated.set('tag', next.tag)
    if (next.purpose === '') updated.delete('purpose')
    else if (next.purpose !== undefined) updated.set('purpose', next.purpose)
    lastParams.current = { from: params, to: updated }
    setParams(updated, { replace: true, preventScrollReset: true })
    resetPage()
  }

  const selectTag = (tag: string) => {
    updateQuery({ tag })
    filtersRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }

  const clearFilters = () => {
    setQuery('')
    setGoalFilter('all')
    setSourceFilter('all')
    setTaskStatusFilter('all')
    setDateFilter('all')
    updateQuery({ tag: '', purpose: '', clearLearner: true })
  }

  const scriptAssets = assets.filter((asset) => asset.sourceType === 'script').length
  const recentAssets = assets.filter(
    (asset) => Date.now() - new Date(asset.createdAt).getTime() <= 30 * 24 * 3600 * 1000,
  ).length

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <WorkspaceHero
        title="场景资产库"
        description="按标签和用途查找训练场景。"
        actions={(
          <>
            <Link to="/scenes" className="studio-button ui-action" data-variant="primary">
              <Plus aria-hidden="true" /> 创建场景
            </Link>
            <Link to="/scenes/tasks" className="studio-button ui-action" data-variant="outline">
              生成任务
            </Link>
            <SceneArchive kind="assets" />
            <BulkRemoval action="归档" subject="资产"
              items={rows}
              description="所选场景将从资产库和投影选择中移除。模型文件和生成记录保留。"
              onRemove={async (id) => {
                await services.assets.archive(id)
                removeAsset(id)
              }}
              onFinished={() => refreshAll(true)}
            />
          </>
        )}
      />

      <StatStrip
        className="studio-library-stats"
        items={[
          { label: '场景资产', value: assets.length, hint: '可查看场景' },
          { label: '脚本关联资产', value: scriptAssets, hint: '由脚本生成' },
          { label: '近 30 天新增', value: recentAssets, hint: '最近归档' },
        ]}
      />

      <Card>
        <div
          ref={filtersRef}
          className="studio-library-filters scroll-mt-20 space-y-2 border-b border-line px-4 py-3.5 sm:px-5"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value)
                resetPage()
              }}
              placeholder="搜索名称、类型、标签或描述"
              className="w-full sm:min-w-52 sm:max-w-xs sm:flex-1"
            />
            <Select
              value={tagFilter}
              onChange={(event) => updateQuery({ tag: event.target.value })}
              className="w-36"
              aria-label="按标签筛选"
            >
              <option value="">全部标签</option>
              {tagFilter && !allTags.some(([key]) => key === tagFilter) && (
                <option value={tagFilter}>{tagFilter}</option>
              )}
              {allTags.map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </Select>
            <div role="group" aria-label="按用途筛选" className="studio-library-choice">
              {purposeOptions.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={purposeFilter === value}
                  className="ui-action h-8 whitespace-nowrap px-2.5 text-caption font-medium text-ink-600 hover:bg-brand-50"
                  onClick={() => updateQuery({ purpose: value })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 sm:ml-auto">
              <span className="text-label text-ink-600">
                <AnimatedNumber value={rows.length} /> 个资产
              </span>
              <div role="group" aria-label="资产显示方式" className="studio-library-choice">
                <button
                  type="button"
                  onClick={() => {
                    setView('grid')
                    resetPage()
                  }}
                  className="ui-action inline-flex size-8 items-center justify-center text-ink-600 hover:bg-brand-50"
                  aria-label="卡片视图"
                  aria-pressed={view === 'grid'}
                >
                  <LayoutGrid className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setView('table')
                    resetPage()
                  }}
                  className="ui-action inline-flex size-8 items-center justify-center text-ink-600 hover:bg-brand-50"
                  aria-label="表格视图"
                  aria-pressed={view === 'table'}
                >
                  <List className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="relative">
          <details open={learnerFilter !== 'all'} className="group/asset-filters">
            <summary className="flex h-8 w-fit cursor-pointer list-none items-center gap-1.5 rounded-md px-2 text-caption font-medium text-ink-600 hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500 [&::-webkit-details-marker]:hidden">
              更多筛选
              {advancedFilterCount > 0 && <Badge tone="brand">{advancedFilterCount}</Badge>}
              <ChevronDown
                className="size-3.5 group-open/asset-filters:rotate-180 motion-safe:transition-transform"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2 flex flex-wrap items-center gap-2 px-4 sm:px-5">
              <Select
                value={learnerFilter}
                onChange={(event) => {
                  setLearnerFilter(event.target.value)
                  resetPage()
                }}
                className="w-32"
                aria-label="按学员筛选"
              >
                <option value="all">全部学员</option>
                {learners.map((learner) => (
                  <option key={learner.id} value={learner.id}>{learner.name}</option>
                ))}
              </Select>
              <Select
                value={goalFilter}
                onChange={(event) => {
                  setGoalFilter(event.target.value)
                  resetPage()
                }}
                className="w-36"
                aria-label="按训练目标筛选"
              >
                <option value="all">全部目标</option>
                {goals.map((goal) => (
                  <option key={goal.id} value={goal.id}>{goal.title}</option>
                ))}
              </Select>
              <Select
                value={sourceFilter}
                onChange={(event) => {
                  setSourceFilter(event.target.value as AssetSourceFilter)
                  resetPage()
                }}
                className="w-28"
                aria-label="按场景方式筛选"
              >
                <option value="all">全部方式</option>
                <option value="import">自由漫游</option>
                {Object.entries(SOURCE_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
              <Select
                value={taskStatusFilter}
                onChange={(event) => {
                  setTaskStatusFilter(event.target.value as 'all' | SceneTaskStatus)
                  resetPage()
                }}
                className="w-28"
                aria-label="按任务状态筛选"
              >
                <option value="all">任务状态</option>
                {Object.entries(TASK_STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
              <Select
                value={dateFilter}
                onChange={(event) => {
                  setDateFilter(event.target.value)
                  resetPage()
                }}
                className="w-28"
                aria-label="按创建时间筛选"
              >
                <option value="all">全部时间</option>
                <option value="7">最近 7 天</option>
                <option value="30">最近 30 天</option>
              </Select>
            </div>
          </details>
          {hasFilters && rows.length > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="absolute right-4 top-2 h-8 rounded-md px-2 text-caption font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-500 sm:right-5"
            >
              清除筛选
            </button>
          )}
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={<ImageIcon />}
            title={assets.length === 0 ? '还没有场景资产' : '没有符合条件的场景资产'}
            description={
              assets.length === 0
                ? '完成一次场景生成任务后，结果会自动归入资产库。'
                : '尝试调整搜索关键词或筛选条件。'
            }
            action={
              assets.length === 0 ? (
                <Link to="/scenes">
                  <Button icon={<Plus />}>前往场景生成中心</Button>
                </Link>
              ) : (
                <Button variant="outline" onClick={clearFilters}>清除筛选</Button>
              )
            }
          />
        ) : view === 'grid' ? (
          <>
            <div ref={changeRef} className="motion-feedback grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
              {paged.map((asset) => {
                const learner = asset.learnerId ? learnerMap.get(asset.learnerId) : undefined
                const goal = asset.trainingGoalId ? goalMap.get(asset.trainingGoalId) : undefined
                const task = tasksById.get(asset.taskId)
                const imported = Boolean(task?.result?.roamPreview)
                const purpose = assetPurpose(asset, task)
                return (
                  <article
                    key={asset.id}
                    className="studio-library-card card-tactile group relative isolate flex h-full flex-col overflow-hidden border border-line hover:border-brand-200"
                  >
                    <div className="relative">
                      <SceneAssetPreview
                        asset={asset}
                        task={task}
                        className="aspect-[16/10] w-full"
                      />
                      {asset.representation === '3dgs' && (
                        <span className="absolute right-2 top-2 rounded-full bg-ink-950/70 px-2 py-0.5 text-[10px] font-medium text-white/80 backdrop-blur">
                          3DGS
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="min-w-0 flex-1 text-balance text-title font-semibold leading-6 text-ink-900">
                          <Link
                            to={`/assets/${asset.id}`}
                            className="after:absolute after:inset-0 after:rounded-panel after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-brand-500 focus-visible:after:ring-inset"
                          >
                            {asset.name}
                          </Link>
                        </h3>
                        <Badge tone="neutral" className="shrink-0">{asset.sceneType}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2-safe text-caption leading-5 text-ink-500">
                        {asset.description}
                      </p>
                      <TagChips tags={asset.tags} selected={tagFilter} onSelect={selectTag} />
                      <div className="mt-auto pt-3">
                        <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5 text-caption text-ink-400">
                          <span className="truncate">
                            {imported ? '自由漫游' : learner?.name ?? '未关联学员'}
                            {goal ? ` · ${goal.category}` : ''}
                          </span>
                          {purpose && <Badge tone="brand" className="shrink-0">{purpose}</Badge>}
                          <span className="shrink-0">{relativeTime(asset.createdAt)}</span>
                          <Button
                            className="relative z-10 shrink-0 text-danger-600"
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 />}
                            aria-label={`归档场景 ${asset.name}`}
                            onClick={() => setRemoving(asset)}
                          >
                            归档
                          </Button>
                        </div>
                      </div>
                      {task && !imported && (
                        <p className="mt-1 text-caption text-ink-300">
                          来源任务 {task.code} · {SOURCE_TYPE_LABELS[asset.sourceType]}
                        </p>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
            <Pagination page={currentPage} pageSize={pageSize} total={rows.length} onChange={setPage} />
          </>
        ) : (
          <>
            <DataTable className="motion-feedback" minWidth={1000}>
              <THead>
                <TH className="w-[280px]">场景资产</TH>
                <TH>场景类型</TH>
                <TH>关联学员</TH>
                <TH>训练目标</TH>
                <TH>场景方式</TH>
                <TH>创建时间</TH>
                <TH className="text-right">操作</TH>
              </THead>
              <TBody page={currentPage}>
                {paged.map((asset) => {
                  const learner = asset.learnerId ? learnerMap.get(asset.learnerId) : undefined
                  const goal = asset.trainingGoalId ? goalMap.get(asset.trainingGoalId) : undefined
                  const task = tasksById.get(asset.taskId)
                  const purpose = assetPurpose(asset, task)
                  return (
                    <TR key={asset.id} onClick={() => navigate(`/assets/${asset.id}`)}>
                      <TD>
                        <div className="flex items-center gap-2.5">
                          <SceneAssetPreview
                            asset={asset}
                            task={task}
                            className="size-10 shrink-0 rounded-md"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-label font-medium text-ink-800">{asset.name}</p>
                            <p className="text-caption text-ink-400">{asset.description.slice(0, 30)}</p>
                            <TagChips tags={asset.tags} selected={tagFilter} onSelect={selectTag} />
                          </div>
                        </div>
                      </TD>
                      <TD><Badge tone="neutral">{asset.sceneType}</Badge></TD>
                      <TD>{learner?.name ?? '—'}</TD>
                      <TD>
                        <p className="max-w-[200px] truncate text-label text-ink-600">
                          {goal?.title ?? '—'}
                        </p>
                      </TD>
                      <TD>
                        <div className="flex flex-wrap items-center gap-1">
                          {task?.result?.roamPreview
                            ? <Badge tone="neutral">自由漫游</Badge>
                            : <SourceTypeBadge sourceType={asset.sourceType} />}
                          {purpose && <Badge tone="brand">{purpose}</Badge>}
                        </div>
                      </TD>
                      <TD>{formatDate(asset.createdAt)}</TD>
                      <TD>
                        <div
                          className="flex items-center justify-end gap-1"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <Link
                            to={`/assets/${asset.id}`}
                            className="inline-flex h-8 items-center whitespace-nowrap rounded-md px-2 text-label font-medium text-brand-600 hover:bg-brand-50 hover:text-brand-700"
                          >
                            查看详情
                          </Link>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-danger-600"
                            icon={<Trash2 />}
                            aria-label={`归档场景 ${asset.name}`}
                            onClick={() => setRemoving(asset)}
                          >
                            归档
                          </Button>
                        </div>
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </DataTable>
            <Pagination page={currentPage} pageSize={pageSize} total={rows.length} onChange={setPage} />
          </>
        )}
      </Card>
      <SceneAssetRemovalDialog asset={removing} onClose={() => setRemoving(null)} />
    </div>
  )
}
