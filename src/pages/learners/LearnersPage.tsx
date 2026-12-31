import { readDraft, useDraftKey, writeDraft } from '@/hooks/useDraftKey'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Plus, Users } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
import { BulkRemoval } from '@/components/domain/BulkRemoval'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  AnimatedNumber,
  Avatar,
  Card,
  DataTable,
  EmptyState,
  Pagination,
  SearchInput,
  Select,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@/components/ui'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/feedback'
import { LearnerStatusBadge, ProfileStatusBadge } from '@/components/domain/StatusBadges'
import { assessmentAverage, learnerSummaries } from '@/lib/selectors'
import { formatDate, relativeTime } from '@/lib/utils'
import type { LearnerStatus } from '@/types'

interface ListState {
  query: string
  status: 'all' | LearnerStatus
  sort: 'updated' | 'assessment' | 'name'
  page: number
  top: number
}

const PAGE_SIZE = 8

export default function LearnersPage() {
  const navigate = useNavigate()
  const { learners, assessments, profiles, services, refreshAll } = useAppData()
  const { status: authStatus, user } = useAuth()
  const canArchive = user?.role === 'ADMIN' || authStatus === 'disabled'
  const location = useLocation()
  const key = useDraftKey('learners', location.key)
  const [saved] = useState(() => readDraft<ListState>(key))
  const [query, setQuery] = useState(saved?.query ?? '')
  const [status, setStatus] = useState<ListState['status']>(saved?.status ?? 'all')
  const [sort, setSort] = useState<ListState['sort']>(saved?.sort ?? 'updated')
  const [requestedPage, setPage] = useState(saved?.page ?? 1)

  useEffect(() => {
    const frame = requestAnimationFrame(() => window.scrollTo({ top: saved?.top ?? 0, behavior: 'instant' }))
    return () => cancelAnimationFrame(frame)
  }, [saved])

  useEffect(() => {
    const remember = () => writeDraft(key, { query, status, sort, page: requestedPage, top: window.scrollY })
    remember()
    window.addEventListener('scrollend', remember)
    window.addEventListener('pointerdown', remember)
    return () => {
      window.removeEventListener('scrollend', remember)
      window.removeEventListener('pointerdown', remember)
    }
  }, [key, query, status, sort, requestedPage])

  const entries = useMemo(
    () => learnerSummaries(learners, assessments, profiles),
    [learners, assessments, profiles],
  )
  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const filtered = entries.filter(({ learner }) =>
      (status === 'all' || learner.status === status) &&
      (!keyword || learner.name.toLowerCase().includes(keyword) || learner.code.toLowerCase().includes(keyword)),
    )
    return filtered.sort((a, b) => {
      if (sort === 'name') return a.learner.name.localeCompare(b.learner.name, 'zh-CN')
      if (sort === 'assessment') {
        return (
          new Date(b.assessment?.createdAt ?? 0).getTime() -
          new Date(a.assessment?.createdAt ?? 0).getTime()
        )
      }
      return new Date(b.learner.updatedAt).getTime() - new Date(a.learner.updatedAt).getTime()
    })
  }, [entries, query, sort, status])

  const page = Math.min(requestedPage, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)))
  const paged = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const activeCount = learners.filter((learner) => learner.status === 'active').length
  const generatedProfiles = entries.filter((entry) => entry.profile).length

  const lastUpdate = useMemo(() => learners.reduce<string | undefined>(
    (last, learner) => !last || Date.parse(learner.updatedAt) > Date.parse(last) ? learner.updatedAt : last,
    undefined,
  ), [learners])
  const hasFilters = Boolean(query || status !== 'all')

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title="学员档案"
        description="集中管理学员档案，个性化适配信息由能力画像分析生成。"
        actions={
          <>
            {canArchive && (
              <BulkRemoval
                action="归档" subject="学员"
                items={rows
                  .filter(({ learner }) => learner.status !== 'archived')
                  .map(({ learner }) => ({ id: learner.id, name: learner.name, detail: learner.code }))}
                description="归档所选学员档案及其在训状态，保留已有训练与评估记录。"
                onRemove={services.learners.archive}
                onFinished={() => refreshAll(true)}
              />
            )}
            <Button icon={<Plus />} onClick={() => navigate('/learners/new')}>
              新增学员
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: '学员档案', value: learners.length, hint: '累计建立档案', tone: 'brand' as const, badge: '档案' },
          { label: '在训学员', value: activeCount, hint: '当前状态为在训', tone: 'success' as const, badge: '在训' },
          { label: '已生成画像', value: generatedProfiles, hint: '自动生成并确认', tone: 'success' as const, badge: '画像' },
        ].map((item) => (
          <Card key={item.label} hoverable className="flex items-center justify-between p-5">
            <div>
              <p className="text-label text-ink-400">{item.label}</p>
              <p className="tnum mt-1 text-section font-semibold text-ink-900">
                <AnimatedNumber value={item.value} />
              </p>
              <p className="mt-0.5 text-caption text-ink-300">{item.hint}</p>
            </div>
            <Badge tone={item.tone} dot>
              {item.badge}
            </Badge>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-5 lg:flex-row lg:items-center">
          <SearchInput
            value={query}
            onChange={text => { setPage(1); setQuery(text) }}
            placeholder="搜索姓名或编号"
            className="w-full lg:max-w-xs"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={status}
              onChange={(event) => { setPage(1); setStatus(event.target.value as ListState['status']) }}
              className="w-32"
              aria-label="筛选学员状态"
            >
              <option value="all">全部状态</option>
              <option value="active">在训</option>
              <option value="paused">暂缓</option>
              <option value="archived">已归档</option>
            </Select>
            <Select
              value={sort}
              onChange={(event) => { setPage(1); setSort(event.target.value as typeof sort) }}
              className="w-36"
              aria-label="排序方式"
            >
              <option value="updated">最近更新</option>
              <option value="assessment">最近评估</option>
              <option value="name">姓名排序</option>
            </Select>
          </div>
          <p className="text-label text-ink-400 lg:ml-auto">
            共 <span className="font-medium text-ink-700">{rows.length}</span> 位学员
          </p>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={hasFilters ? '没有符合条件的学员' : '还没有学员档案'}
            description={
              hasFilters
                ? '尝试调整搜索关键词或筛选条件。'
                : '建立学员档案是训练业务链路的起点。'
            }
            action={
              hasFilters ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setPage(1)
                    setQuery('')
                    setStatus('all')
                  }}
                >
                  清除筛选
                </Button>
              ) : (
                <Button icon={<Plus />} onClick={() => navigate('/learners/new')}>
                  新增学员
                </Button>
              )
            }
          />
        ) : (
          <>
            <DataTable minWidth={760}>
              <THead>
                <TH className="w-[220px]">学员</TH>
                <TH>年龄段</TH>
                <TH>最近评估</TH>
                <TH>能力画像</TH>
                <TH>状态</TH>
                <TH className="w-[96px] text-right">操作</TH>
              </THead>
              <TBody page={page}>
                {paged.map(({ learner, assessment, profile }) => (
                  <TR key={learner.id} onClick={() => navigate(`/learners/${learner.id}`)}>
                    <TD>
                      <div className="flex items-center gap-3">
                        <Avatar name={learner.name} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-label font-medium text-ink-800">
                            {learner.name}
                          </p>
                          <p className="text-caption text-ink-400">{learner.code}</p>
                        </div>
                      </div>
                    </TD>
                    <TD className="whitespace-nowrap">{learner.ageGroup}</TD>
                    <TD>
                      {assessment ? (
                        <div className="whitespace-nowrap">
                          <p className="text-ink-600">{formatDate(assessment.createdAt)}</p>
                          <p className="text-caption text-ink-400">
                            综合 {assessmentAverage(assessment).toFixed(1)} / 5
                          </p>
                        </div>
                      ) : (
                        <span className="text-ink-300">尚未评估</span>
                      )}
                    </TD>
                    <TD>
                      <ProfileStatusBadge status={profile?.status ?? 'none'} />
                    </TD>
                    <TD>
                      <LearnerStatusBadge status={learner.status} />
                    </TD>
                    <TD>
                      <div
                        className="flex items-center justify-end gap-1 whitespace-nowrap"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Link
                          to={`/learners/${learner.id}`}
                          className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-label font-medium text-brand-600 transition hover:bg-brand-50 hover:text-brand-700"
                        >
                          查看
                        </Link>
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </DataTable>
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={rows.length}
              onChange={setPage}
            />
          </>
        )}
      </Card>

      <p className="text-caption text-ink-300">
        档案更新时间：
        {lastUpdate ? '最近一次为 ' + relativeTime(lastUpdate) : '—'}
      </p>
    </div>
  )
}
