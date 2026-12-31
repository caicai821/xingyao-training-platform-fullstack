import { useLearnerFilter } from '@/hooks/useLearnerFilter'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FileText, Plus, Trash2 } from 'lucide-react'
import { useAppData, useGoalMap, useLearnerMap } from '@/context/AppDataContext'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  IconButton,
  Pagination,
  SearchInput,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@/components/ui'
import { Badge } from '@/components/ui/feedback'
import { BulkRemoval } from '@/components/domain/BulkRemoval'
import { ScriptStatusBadge } from '@/components/domain/StatusBadges'
import { DeleteTrainingScriptDialog } from '@/components/domain/DeleteTrainingScriptDialog'
import { SCRIPT_STATUS_LABELS } from '@/lib/constants'
import { formatDate, groupById, relativeTime } from '@/lib/utils'
import { isSceneOnlyScript, matchesScript } from '@/lib/selectors'
import type { ScriptStatus, TrainingScript } from '@/types'

const PAGE_SIZE = 8

export default function ScriptsPage() {
  const navigate = useNavigate()
  const { scripts: allScripts, learners, tasks, services, removeScript, refreshAll } = useAppData()
  const [query, setQuery] = useState('')
  const [learnerFilter, setLearnerFilter, scripts] = useLearnerFilter(allScripts)
  const [statusFilter, setStatusFilter] = useState<'all' | ScriptStatus>('all')
  const [page, setPage] = useState(1)
  const [scriptToDelete, setScriptToDelete] = useState<TrainingScript | null>(null)

  const learnerMap = useLearnerMap()
  const goalMap = useGoalMap()

  const tasksByScript = useMemo(() => groupById(tasks, (task) => task.scriptId), [tasks])
  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return scripts.filter((script) =>
      (statusFilter === 'all' || script.status === statusFilter) &&
      matchesScript(script, keyword),
    ).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  }, [query, scripts, statusFilter])

  const visiblePage = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)))
  const paged = rows.slice((visiblePage - 1) * PAGE_SIZE, visiblePage * PAGE_SIZE)

  const canCreate = learnerFilter === 'all' || learners.some(item => item.id === learnerFilter && item.status !== 'archived')
  const createPath = learnerFilter === 'all' ? '/scripts/new' : '/scripts/new?learner=' + encodeURIComponent(learnerFilter)
  const counts = {
    total: scripts.length,
    confirmed: scripts.filter((script) => script.status === 'confirmed').length,
    generated: scripts.filter((script) => script.status === 'generated').length,
    draft: scripts.filter((script) => script.status === 'draft').length,
  }

  const resetPage = () => setPage(1)

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="训练脚本"
        description="根据近一个月的能力画像或训练目标生成场景描述，用于创建 3D 场景。"
        actions={
          <>
            <BulkRemoval action="永久删除" subject="脚本"
              items={rows.map(({ id, name, code }) => ({ id, name, detail: code }))}
              description="删除所选脚本及全部历史版本，场景任务和资产将解除脚本关联。"
              onRemove={async (id) => {
                await services.scripts.delete(id)
                removeScript(id)
              }}
              onFinished={() => refreshAll(true)}
            />
            {canCreate && <Link to={createPath}>
              <Button icon={<Plus />}>生成场景描述</Button>
            </Link>}
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: '全部脚本', value: counts.total, hint: '含草稿与历史版本脚本' },
          { label: '可生成场景', value: counts.confirmed, hint: '可创建关联 3D 场景' },
          { label: '待确认', value: counts.generated, hint: '需要检查脚本内容' },
          { label: '草稿', value: counts.draft, hint: '尚未完成的脚本' },
        ].map((item) => (
          <Card key={item.label} className="px-5 py-4">
            <p className="text-xs text-ink-400">{item.label}</p>
            <p className="tnum mt-1 text-2xl font-semibold text-ink-900">{item.value}</p>
            <p className="mt-0.5 text-[10px] text-ink-300">{item.hint}</p>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center">
          <SearchInput
            value={query}
            onChange={(value) => {
              setQuery(value)
              resetPage()
            }}
            placeholder="搜索脚本名称或编号"
            className="w-full lg:max-w-xs"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={learnerFilter}
              onChange={(event) => {
                setLearnerFilter(event.target.value)
                resetPage()
              }}
              className="w-36"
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
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as 'all' | ScriptStatus)
                resetPage()
              }}
              className="w-32"
              aria-label="按状态筛选"
            >
              <option value="all">全部状态</option>
              {Object.entries(SCRIPT_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          <p className="text-xs text-ink-400 lg:ml-auto">
            共 <span className="font-medium text-ink-700">{rows.length}</span> 份脚本
          </p>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={<FileText />}
            title="没有符合条件的训练脚本"
            description={
              scripts.length === 0
                ? '选择学员和生成方式，开始生成场景描述。'
                : '尝试调整搜索关键词或筛选条件。'
            }
            action={
              scripts.length === 0 && canCreate ? (
                <Link to={createPath}>
                  <Button icon={<Plus />}>生成场景描述</Button>
                </Link>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => {
                    setQuery('')
                    setLearnerFilter('all')
                    setStatusFilter('all')
                  }}
                >
                  清除筛选
                </Button>
              )
            }
          />
        ) : (
          <>
            <DataTable minWidth={1120}>
              <THead>
                <TH className="w-[320px]">脚本名称</TH>
                <TH>关联学员</TH>
                <TH className="w-[220px]">生成来源</TH>
                <TH>版本</TH>
                <TH>状态</TH>
                <TH>关联场景</TH>
                <TH>时间</TH>
                <TH className="w-[130px] text-right">操作</TH>
              </THead>
              <TBody page={visiblePage}>
                {paged.map((script) => {
                  const learner = learnerMap.get(script.learnerId)
                  const goal = script.goalId ? goalMap.get(script.goalId) : undefined
                  const taskCount = tasksByScript.get(script.id)?.length ?? 0
                  return (
                    <TR key={script.id} onClick={() => navigate(`/scripts/${script.id}`)}>
                      <TD>
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-600">
                            <FileText className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-ink-800">
                              {script.name}
                            </p>
                            <p className="mt-0.5 text-[11px] text-ink-400">
                              {script.code}{!isSceneOnlyScript(script) && ` · ${script.steps.length} 个步骤`}
                            </p>
                          </div>
                        </div>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <span className="text-ink-700">{learner?.name ?? '—'}</span>
                        <p className="text-[10px] text-ink-300">{learner?.code}</p>
                      </TD>
                      <TD>
                        <p className="max-w-[210px] truncate text-xs text-ink-600">
                          {script.source === 'profile' ? '能力画像' : goal?.title ?? '—'}
                          {script.source === 'profile' && (
                            <span className="mt-1 block text-[10px] text-ink-500">
                              {formatDate(script.profileWindowStart)} 至 {formatDate(script.profileWindowEnd)}
                            </span>
                          )}
                        </p>
                      </TD>
                      <TD>
                        {isSceneOnlyScript(script) ? <span className="text-ink-400">—</span> : <Badge tone="neutral">v{script.version}</Badge>}
                      </TD>
                      <TD>
                        {isSceneOnlyScript(script) && script.status === 'confirmed' ? <Badge tone="success">可生成场景</Badge> : <ScriptStatusBadge status={script.status} />}
                      </TD>
                      <TD className="whitespace-nowrap">
                        {taskCount ? (
                          <span className="text-xs text-ink-600">{taskCount} 个</span>
                        ) : (
                          <span className="text-xs text-ink-300">—</span>
                        )}
                      </TD>
                      <TD className="whitespace-nowrap">
                        <span className="text-xs text-ink-400">{relativeTime(isSceneOnlyScript(script) ? script.createdAt : script.updatedAt)}</span>
                      </TD>
                      <TD>
                        <div
                          className="flex items-center justify-end gap-1"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {script.status === 'confirmed' ? (
                            <Link
                              to={`/scenes/script/${script.id}`}
                              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs text-ink-500 transition hover:bg-brand-50 hover:text-brand-700"
                            >
                              创建场景
                            </Link>
                          ) : (
                            <span className="px-2 text-[10px] text-ink-300">待确认</span>
                          )}
                          <Link
                            to={`/scripts/${script.id}`}
                            className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium text-brand-600 transition hover:bg-brand-50 hover:text-brand-700"
                          >
                            查看
                          </Link>
                          <IconButton label={`删除${script.name}`} onClick={() => setScriptToDelete(script)}>
                            <Trash2 />
                          </IconButton>
                        </div>
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </DataTable>
            <Pagination page={visiblePage} pageSize={PAGE_SIZE} total={rows.length} onChange={setPage} />
          </>
        )}
      </Card>
      <DeleteTrainingScriptDialog script={scriptToDelete} onClose={() => setScriptToDelete(null)} />
    </div>
  )
}
