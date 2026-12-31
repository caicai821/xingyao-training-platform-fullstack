import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ClipboardList, Sparkles, Trash2, Users } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  SearchInput,
  Select,
} from '@/components/ui'
import { AbilityProfileRemovalDialog } from '@/components/domain/AbilityProfileRemovalDialog'
import { BulkRemoval } from '@/components/domain/BulkRemoval'
import { ProfileStatusBadge } from '@/components/domain/StatusBadges'
import { RadarChart } from '@/components/charts'
import { currentProfileFusion, fusionRadarData } from '@/lib/fusion'
import {
  assessmentAverage,
  learnerSummaries,
  profileSummaryText,
  radarData,
} from '@/lib/selectors'
import { formatDate } from '@/lib/utils'

type Filter = 'all' | 'generated' | 'none'

export default function ProfilesPage() {
  const navigate = useNavigate()
  const { learners, assessments, profiles, services, removeProfile, refreshAll } = useAppData()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [profileToDelete, setProfileToDelete] = useState<{ id: string; name: string } | null>(null)

  const entries = useMemo(
    () => learnerSummaries(learners, assessments, profiles),
    [assessments, learners, profiles],
  )

  const keyword = query.trim().toLowerCase()
  const filtered = entries.filter(({ learner, profile }) => {
    const matchesQuery =
      !keyword ||
      [learner.name, learner.code, learner.currentGoalText, ...learner.traits]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword))
    const status = profile ? 'generated' : 'none'
    const matchesFilter = filter === 'all' || status === filter
    return matchesQuery && matchesFilter
  })

  const generatedCount = entries.filter((entry) => entry.profile).length
  const noneCount = entries.length - generatedCount

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="画像总览"
        description="查看每位学员的十二维能力画像、生成状态与最近评估。"
        breadcrumbs={[{ label: '能力画像' }, { label: '画像总览' }]}
        actions={
          <>
            <BulkRemoval action="永久删除" subject="画像"
              items={entries.flatMap(({ learner, profile }) =>
                profile ? [{ id: profile.id, name: learner.name, detail: learner.code }] : [],
              )}
              description="永久删除所选学员当前显示的画像及修订历史。学员档案和原始采集记录保留。"
              onRemove={async (id) => {
                await services.profiles.delete(id)
                removeProfile(id)
              }}
              onFinished={() => refreshAll(true)}
            />
            <Link to="/learners">
              <Button variant="outline" icon={<Users />}>
                前往学员档案
              </Button>
            </Link>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[
          { label: '已生成画像', value: generatedCount, hint: '自动确认，可用于训练方案', tone: 'success' as const },
          { label: '待补充画像', value: noneCount, hint: '采集样本或记录交互后自动生成', tone: 'neutral' as const },
          { label: '参考评分记录', value: assessments.length, hint: '人工评分仅作对照', tone: 'brand' as const },
        ].map((item) => (
          <Card key={item.label} className="px-5 py-4 sm:px-6">
            <p className="text-xs text-ink-400">{item.label}</p>
            <div className="mt-1 flex items-end justify-between gap-2">
              <p className="tnum text-2xl font-semibold text-ink-900">{item.value}</p>
              <span className="text-caption text-ink-300">{item.hint}</span>
            </div>
          </Card>
        ))}
      </div>

      <Card className="mb-5 flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:px-6">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="搜索学员姓名、编号或特点"
          className="w-full sm:max-w-xs"
        />
        <Select
          value={filter}
          onChange={(event) => setFilter(event.target.value as Filter)}
          className="w-full sm:w-36"
          aria-label="筛选画像状态"
        >
          <option value="all">全部状态</option>
          <option value="generated">已生成</option>
          <option value="none">未生成</option>
        </Select>
        <p className="text-xs text-ink-400 sm:ml-auto">
          {filtered.length} 位学员
        </p>
      </Card>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Sparkles />}
            title="没有符合条件的画像"
            description="尝试调整搜索关键词或筛选状态。"
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQuery('')
                  setFilter('all')
                }}
              >
                清除筛选
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map(({ learner, assessment, profile }) => {
            const fusion = currentProfileFusion(profile)
            const radarPoints = fusion
              ? fusionRadarData(fusion)
              : assessment
                ? radarData(assessment.scores)
                : []
            const overall = fusion
              ? fusion.overallScore
              : assessment
                ? assessmentAverage(assessment)
                : null
            return (
            <Card key={learner.id} className="flex flex-col p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <Avatar name={learner.name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/learners/${learner.id}`}
                      className="truncate text-label font-semibold text-ink-900 hover:text-brand-700"
                    >
                      {learner.name}
                    </Link>
                    <ProfileStatusBadge status={profile?.status ?? 'none'} />
                  </div>
                  <p className="mt-0.5 text-caption text-ink-400">
                    {learner.code} · {learner.ageGroup}
                  </p>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-line/80 bg-ink-50/30 px-3 pb-1 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-caption font-medium text-ink-500">十二维能力画像</span>
                  <span className="flex items-center gap-1.5">
                    {!fusion && assessment && (
                      <span className="rounded-full bg-ink-100 px-1.5 py-0.5 text-[0.625rem] text-ink-500">
                        旧版 8 维
                      </span>
                    )}
                    {overall !== null && overall > 0 && (
                      <span className="tnum text-caption text-ink-400">
                        综合 {overall.toFixed(1)}
                      </span>
                    )}
                  </span>
                </div>
                {radarPoints.length ? (
                  <RadarChart data={radarPoints} connectMissingAsZero compact maxWidth={240} />
                ) : (
                  <div className="flex h-[150px] flex-col items-center justify-center gap-1 text-caption text-ink-300">
                    <Sparkles className="size-4" />
                    待生成十二维画像
                  </div>
                )}
              </div>

              <div className="mt-3 min-h-[64px]">
                {profile ? (
                  <p className="line-clamp-2-safe whitespace-pre-line break-words text-xs leading-6 text-ink-500">{profileSummaryText(profile)}</p>
                ) : assessment ? (
                  <p className="text-xs leading-6 text-ink-400">
                    已有 {formatDate(assessment.createdAt)} 的参考评分，尚未生成画像分析。
                  </p>
                ) : (
                  <p className="text-xs leading-6 text-ink-400">
                    尚未录入采集或交互证据。完成采集后即可生成能力画像。
                  </p>
                )}
              </div>

              {profile && profile.strengths.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {profile.strengths.slice(0, 2).map((item) => (
                    <span
                      key={item}
                      className="max-w-full truncate rounded-md bg-success-50 px-2 py-0.5 text-caption text-success-600"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-auto">
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 tnum text-caption text-ink-400">
                  <span>
                    最近评估：
                    {assessment ? `${formatDate(assessment.createdAt)} · ${assessmentAverage(assessment).toFixed(1)}` : '—'}
                  </span>
                  {profile && <span>画像更新：{formatDate(profile.updatedAt)}</span>}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {profile ? (
                    <>
                      <Button
                        size="sm"
                        variant={profile.status === 'unconfirmed' ? 'primary' : 'outline'}
                        icon={<Sparkles />}
                        onClick={() => navigate(`/profiles/${learner.id}`)}
                      >
                        {profile.status === 'unconfirmed' ? '查看并确认' : '查看能力画像'}
                      </Button>
                      <Link to={`/scripts/new?learner=${learner.id}`}>
                        <Button size="sm" variant="secondary">
                          生成场景描述
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger-600"
                        icon={<Trash2 />}
                        onClick={() => setProfileToDelete({ id: profile.id, name: learner.name })}
                      >
                        删除画像
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      icon={<ClipboardList />}
                      onClick={() => navigate(`/profiles/collect?learner=${learner.id}`)}
                    >
                      前往采集与交互
                    </Button>
                  )}
                </div>
              </div>
            </Card>
            )
          })}
        </div>
      )}
      <AbilityProfileRemovalDialog
        profile={profileToDelete}
        onClose={() => setProfileToDelete(null)}
      />
    </div>
  )
}
