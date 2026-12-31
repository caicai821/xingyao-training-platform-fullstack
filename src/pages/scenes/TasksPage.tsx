import { useLearnerFilter } from '@/hooks/useLearnerFilter'
import { isTaskActive } from '@/lib/selectors'
import { SceneArchive } from '@/components/scenes/SceneArchive'
import { dateCutoff, matchesTask } from '@/lib/selectors'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Box, Image as ImageIcon, Plus, RefreshCw } from 'lucide-react'
import { useAppData, useLearnerMap } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  AnimatedNumber,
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
  Tabs,
} from '@/components/ui'
import { Alert, Badge, ProgressBar } from '@/components/ui/feedback'
import { BulkRemoval } from '@/components/domain/BulkRemoval'
import { SourceTypeBadge, TaskStatusBadge } from '@/components/domain/StatusBadges'
import { ScenePreview } from '@/components/domain/ScenePreview'
import { TaskBoard } from '@/components/scenes/TaskBoard'
import { ArchiveSceneTaskDialog, canArchiveSceneTask } from '@/components/scenes/ArchiveSceneTaskDialog'
import {
  SOURCE_TYPE_LABELS,
  TASK_STATUS_LABELS,
} from '@/lib/constants'
import { relativeTime } from '@/lib/utils'
import type { SceneSourceType, SceneTask, SceneTaskStatus } from '@/types'

const PAGE_SIZE = 10
const RESULT_PAGE_SIZE = 12

export default function TasksPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { tasks: allTasks, learners, assets, services, refreshTasks, taskRefreshError } = useAppData()
  const { toast } = useToast()
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | SceneTaskStatus>('all')
  const [sourceFilter, setSourceFilter] = useState<'all' | SceneSourceType>('all')
  const [learnerFilter, setLearnerFilter, tasks] = useLearnerFilter(allTasks)
  const [dateFilter, setDateFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [refreshing, setRefreshing] = useState(false)
  const [taskToArchive, setTaskToArchive] = useState<SceneTask | null>(null)
  const assetTaskIds = useMemo(() => new Set(assets.map((asset) => asset.taskId)), [assets])
  const refreshTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
    },
    [],
  )

  const viewParam = searchParams.get('view')
  const view = viewParam === 'results' ? 'results' : viewParam === 'board' ? 'board' : 'list'
  const changeView = (next: string) => {
    const params = new URLSearchParams(searchParams)
    if (next === 'list') params.delete('view')
    else params.set('view', next)
    setSearchParams(params, { replace: true })
    setPage(1)
  }

  const learnerMap = useLearnerMap()
  const succeededTasks = useMemo(
    () =>
      tasks
        .filter((task) => task.status === 'succeeded')
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
    [tasks],
  )

  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const cutoff = dateCutoff(dateFilter)
    return tasks.filter((task) =>
      (statusFilter === 'all' || task.status === statusFilter) &&
      (sourceFilter === 'all' || task.sourceType === sourceFilter) &&
      (cutoff === null || Date.parse(task.createdAt) >= cutoff) &&
      matchesTask(task, keyword),
    ).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  }, [dateFilter, query, sourceFilter, statusFilter, tasks])

  const paged = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  // 结果预览分页：每个卡片含一幅 SVG 预览，全量渲染会让任务多时明显卡顿
  const resultPage = Math.min(page, Math.max(1, Math.ceil(succeededTasks.length / RESULT_PAGE_SIZE)))
  const pagedResults = succeededTasks.slice(
    (resultPage - 1) * RESULT_PAGE_SIZE,
    resultPage * RESULT_PAGE_SIZE,
  )

  const counts = {
    total: tasks.length,
    active: tasks.filter(isTaskActive).length,
    succeeded: succeededTasks.length,
    failed: tasks.filter((task) => task.status === 'failed').length,
    draft: tasks.filter((task) => task.status === 'draft').length,
  }

  const resetPage = () => setPage(1)

  const refresh = async () => {
    setRefreshing(true)
    try {
      await refreshTasks()
      toast({ tone: 'info', title: '任务状态已刷新' })
    } catch (cause) {
      toast({ tone: 'error', title: '刷新失败', description: errorMessage(cause, '请稍后重试') })
    } finally {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null
        setRefreshing(false)
      }, 500)
    }
  }

  const filterBar = (
    <div className="flex flex-col gap-3 border-b border-line p-5">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <SearchInput
          value={query}
          onChange={(value) => {
            setQuery(value)
            resetPage()
          }}
          placeholder="搜索场景名称或任务编号"
          className="w-full lg:max-w-xs"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as 'all' | SceneTaskStatus)
              resetPage()
            }}
            className="w-28"
            aria-label="按任务状态筛选"
          >
            <option value="all">全部状态</option>
            {Object.entries(TASK_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select
            value={sourceFilter}
            onChange={(event) => {
              setSourceFilter(event.target.value as 'all' | SceneSourceType)
              resetPage()
            }}
            className="w-28"
            aria-label="按来源筛选"
          >
            <option value="all">全部来源</option>
            {Object.entries(SOURCE_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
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
              <option key={learner.id} value={learner.id}>
                {learner.name}
              </option>
            ))}
          </Select>
          <Select
            value={dateFilter}
            onChange={(event) => {
              setDateFilter(event.target.value)
              resetPage()
            }}
            className="w-32"
            aria-label="按创建时间筛选"
          >
            <option value="all">全部时间</option>
            <option value="7">最近 7 天</option>
            <option value="30">最近 30 天</option>
          </Select>
        </div>
        <p className="text-label text-ink-400 lg:ml-auto">
          共 <span className="font-medium text-ink-700"><AnimatedNumber value={rows.length} /></span> 个任务
        </p>
      </div>
      {counts.active > 0 && (
        <div className="flex items-center gap-2">
          <Badge tone="brand" dot>
            <AnimatedNumber value={counts.active} /> 个任务正在处理，状态每 1.6 秒自动刷新
          </Badge>
        </div>
      )}
    </div>
  )

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title="场景生成任务"
        description="跟踪所有场景生成任务的状态、进度与结果，并可切换到已完成结果的预览。"
        actions={
          <>
            <SceneArchive kind="tasks" />
            <BulkRemoval action="归档" subject="任务"
              items={(view === 'results' ? succeededTasks : rows)
                .filter((task) => canArchiveSceneTask(task, assetTaskIds.has(task.id)))
                .map(({ id, sceneName, code }) => ({ id, name: sceneName, detail: code }))}
              description="正在排队或生成的任务请先取消。任务关联的场景仍在资产库时，请先归档资产。"
              onRemove={services.tasks.archive}
              onFinished={() => refreshTasks()}
            />
            <Button
              variant="outline"
              icon={<RefreshCw />}
              onClick={refresh}
              loading={refreshing}
            >
              刷新状态
            </Button>
            <Link to="/scenes/text">
              <Button icon={<Plus />}>创建场景任务</Button>
            </Link>
          </>
        }
      />

      {taskRefreshError && (
        <Alert tone="warning" title="暂时无法刷新任务状态" description={`${taskRefreshError}。当前显示的是上次获取的状态。`} />
      )}

      <Tabs
        items={[
          { key: 'list', label: '任务列表', count: counts.total },
          { key: 'board', label: '看板', count: counts.total },
          { key: 'results', label: '结果预览', count: counts.succeeded },
        ]}
        value={view}
        onChange={changeView}
      />

      {view === 'results' ? (
        succeededTasks.length === 0 ? (
          <Card>
            <EmptyState
              icon={<ImageIcon />}
              title="还没有已完成的结果"
              description="场景生成任务完成后，结果会汇总在此处。"
              action={
                <Link to="/scenes/tasks">
                  <Button variant="outline">返回任务列表</Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="motion-feedback grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {pagedResults.map((task) => {
              const learner = task.learnerId ? learnerMap.get(task.learnerId) : undefined
              return (
                <Card key={task.id} hoverable className="overflow-hidden">
                  <div className="relative">
                    <ScenePreview
                      seed={task.result?.previewSeed ?? task.id}
                      sceneType={task.sceneConfig.sceneType}
                      colorKey={task.id}
                      className="aspect-[16/10] w-full"
                    />
                    {task.result?.resolution === '3DGS' && (
                      <span className="absolute right-2 top-2 rounded-full bg-ink-950/70 px-2 py-0.5 text-[10px] font-medium text-white/80 backdrop-blur">
                        3DGS
                      </span>
                    )}
                  </div>
                  <div className="p-5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-label font-medium text-ink-800">{task.sceneName}</p>
                      <TaskStatusBadge task={task} />
                    </div>
                    <p className="mt-1 text-caption text-ink-400">
                      {task.code} · {learner?.name ?? '未关联学员'}
                    </p>
                    <p className="mt-0.5 text-caption text-ink-300">
                      完成于 {relativeTime(task.completedAt)}
                    </p>
                    <Link to={`/scenes/tasks/${task.id}/result`}>
                      <Button size="sm" className="mt-3" icon={<ImageIcon />}>
                        查看结果
                      </Button>
                    </Link>
                  </div>
                </Card>
              )
            })}
            </div>
            {succeededTasks.length > RESULT_PAGE_SIZE && (
              <Pagination
                page={resultPage}
                pageSize={RESULT_PAGE_SIZE}
                total={succeededTasks.length}
                onChange={setPage}
              />
            )}
          </div>
        )
      ) : (
        <>
          <StatStrip
            items={[
              { label: '全部任务', value: counts.total, hint: '含草稿与历史' },
              { label: '进行中', value: counts.active, hint: '排队、生成或停止中' },
              { label: '生成成功', value: counts.succeeded, hint: '结果已返回' },
              { label: '生成失败', value: counts.failed, hint: '可重新提交' },
              { label: '草稿', value: counts.draft, hint: '尚未提交' },
            ]}
          />

          <Card>
            {filterBar}

            {rows.length === 0 ? (
              <EmptyState
                icon={<Box />}
                title="没有符合条件的场景任务"
                description={
                  tasks.length === 0
                    ? '可以通过文本描述、图像上传或训练脚本创建第一个 3D 场景任务。'
                    : '尝试调整搜索关键词或筛选条件。'
                }
                action={
                  tasks.length === 0 ? (
                    <Link to="/scenes">
                      <Button icon={<Plus />}>前往场景生成中心</Button>
                    </Link>
                  ) : (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setQuery('')
                        setStatusFilter('all')
                        setSourceFilter('all')
                        setLearnerFilter('all')
                        setDateFilter('all')
                      }}
                    >
                      清除筛选
                    </Button>
                  )
                }
              />
            ) : view === 'board' ? (
              <div className="motion-feedback p-4 sm:p-5">
                <TaskBoard
                  rows={rows}
                  learnerMap={learnerMap}
                  onShowList={() => changeView('list')}
                />
              </div>
            ) : (
              <>
                <div className="motion-feedback hidden lg:block">
                <DataTable minWidth={1080}>
                  <THead>
                    <TH className="w-[280px]">场景任务</TH>
                    <TH>输入来源</TH>
                    <TH>场景类型</TH>
                    <TH>关联学员</TH>
                    <TH>状态</TH>
                    <TH className="w-[150px]">进度</TH>
                    <TH>创建时间</TH>
                    <TH className="w-[130px] text-right">操作</TH>
                  </THead>
                  <TBody page={page}>
                    {paged.map((task) => {
                      const learner = task.learnerId ? learnerMap.get(task.learnerId) : null
                      const active = ['pending', 'queued', 'generating'].includes(task.status)
                      return (
                        <TR key={task.id} onClick={() => navigate(`/scenes/tasks/${task.id}`)}>
                          <TD>
                            <div className="flex items-start gap-2.5">
                              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[4px] border border-line text-ink-400">
                                <Box className="size-3.5" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-label font-medium text-ink-800">
                                  {task.sceneName}
                                </p>
                                <p className="mt-0.5 text-caption text-ink-400">{task.code}</p>
                              </div>
                            </div>
                          </TD>
                          <TD className="whitespace-nowrap">
                            <SourceTypeBadge sourceType={task.sourceType} />
                          </TD>
                          <TD className="whitespace-nowrap">
                            <span className="text-label text-ink-600">{task.sceneConfig.sceneType}</span>
                          </TD>
                          <TD className="whitespace-nowrap">
                            <span className="whitespace-nowrap text-label text-ink-600">{learner?.name ?? '—'}</span>
                          </TD>
                          <TD className="whitespace-nowrap">
                            <TaskStatusBadge task={task} />
                          </TD>
                          <TD className="whitespace-nowrap">
                            {task.status === 'pending' ? (
                              <span className="text-caption text-ink-500">等待接单</span>
                            ) : active ? (
                              <div className="flex items-center gap-2">
                                <ProgressBar value={task.progress} size="sm" animated className="w-16" />
                                <span className="tnum text-caption text-ink-500"><AnimatedNumber value={task.progress} />%</span>
                              </div>
                            ) : task.status === 'succeeded' ? (
                              <span className="inline-flex items-center gap-1 text-caption text-success-600">
                                <span className="size-1.5 rounded-full bg-success-500" />
                                已完成
                              </span>
                            ) : task.status === 'failed' ? (
                              <span className="block max-w-[240px] whitespace-normal text-caption text-danger-500">
                                {task.error?.message ?? '任务未能完成，请查看详情。'}
                              </span>
                            ) : (
                              <span className="text-caption text-ink-300">—</span>
                            )}
                            {task.notice && (
                              <p className="mt-1 max-w-[240px] whitespace-normal text-caption text-ink-500">
                                {task.notice.message}
                              </p>
                            )}
                          </TD>
                          <TD className="whitespace-nowrap">
                            <span className="text-label text-ink-400">{relativeTime(task.createdAt)}</span>
                          </TD>
                          <TD>
                            <div
                              className="flex items-center justify-end whitespace-nowrap"
                              onClick={(event) => event.stopPropagation()}
                            >
                              {task.status === 'succeeded' && (
                                <Link
                                  to={`/scenes/tasks/${task.id}/result`}
                                  className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[4px] px-2 text-label text-ink-500 transition-colors hover:bg-ink-50 hover:text-brand-700"
                                >
                                  查看结果
                                </Link>
                              )}
                              <Link
                                to={`/scenes/tasks/${task.id}`}
                                className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-[4px] px-2 text-label font-medium text-brand-700 transition-colors hover:bg-brand-50 hover:text-brand-800"
                              >
                                详情
                              </Link>
                              {canArchiveSceneTask(task, assetTaskIds.has(task.id)) && (
                                <Button size="sm" variant="ghost" onClick={() => setTaskToArchive(task)}>
                                  归档
                                </Button>
                              )}
                            </div>
                          </TD>
                        </TR>
                      )
                    })}
                  </TBody>
                </DataTable>
                </div>

                <div className="lg:hidden">
                  {paged.map((task) => {
                    const learner = task.learnerId ? learnerMap.get(task.learnerId) : null
                    const active = ['pending', 'queued', 'generating'].includes(task.status)
                    return (
                      <Link
                        key={task.id}
                        to={`/scenes/tasks/${task.id}`}
                        className="block border-b border-line/70 px-4 py-3 transition-colors last:border-0 hover:bg-warm"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="flex size-6 shrink-0 items-center justify-center rounded-[4px] border border-line text-ink-400">
                              <Box className="size-3" />
                            </span>
                            <span className="truncate text-label font-medium text-ink-900">{task.sceneName}</span>
                          </span>
                          <TaskStatusBadge task={task} />
                        </div>
                        <p className="mt-1 pl-8 text-caption text-ink-400">
                          {task.code} · {learner?.name ?? '未关联'} · {relativeTime(task.createdAt)}
                        </p>
                        {active && task.status !== 'pending' && (
                          <div className="mt-2 flex items-center gap-2 pl-8">
                            <ProgressBar value={task.progress} size="sm" animated className="max-w-[180px]" />
                            <span className="tnum text-caption text-ink-400"><AnimatedNumber value={task.progress} />%</span>
                          </div>
                        )}
                        {(task.error || task.notice) && (
                          <p className="mt-2 pl-8 text-caption text-ink-600">
                            {task.error?.message ?? task.notice?.message}
                          </p>
                        )}
                      </Link>
                    )
                  })}
                </div>

                <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} onChange={setPage} />
              </>
            )}
          </Card>
        </>
      )}
      <ArchiveSceneTaskDialog task={taskToArchive} onClose={() => setTaskToArchive(null)} />
    </div>
  )
}
