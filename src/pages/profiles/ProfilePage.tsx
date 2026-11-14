import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ClipboardList, Sparkles, UserRound } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SectionCard,
} from '@/components/ui'
import { RadarChart } from '@/components/charts'
import { ABILITY_DIMENSIONS, FUSION_DIMENSIONS } from '@/lib/constants'
import { fusionRadarData } from '@/lib/fusion'
import {
  assessmentAverage,
  latestAssessmentFor,
  latestProfileFor,
  radarData,
} from '@/lib/selectors'
import { formatDate, formatDateTime } from '@/lib/utils'
import type { AbilityDimensionKey, AssessmentFusion } from '@/types'

export default function ProfilePage() {
  const { learnerId } = useParams()
  const { learners, assessments, profiles, services } = useAppData()

  const learner = learners.find((item) => item.id === learnerId)
  const latestAssessment = useMemo(
    () => (learnerId ? latestAssessmentFor(assessments, learnerId) : undefined),
    [assessments, learnerId],
  )
  const latestProfile = useMemo(
    () => (learnerId ? latestProfileFor(profiles, learnerId) : undefined),
    [profiles, learnerId],
  )

  const [fusions, setFusions] = useState<AssessmentFusion[]>([])
  useEffect(() => {
    if (!learnerId) return
    let alive = true
    void services.evidence
      .listFusions(learnerId)
      .then((items) => {
        if (alive) setFusions(items)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [learnerId, services, latestProfile?.id])

  if (!learner) {
    return (
      <EmptyState
        icon={<UserRound />}
        title="未找到对应学员"
        description="学员档案可能已被移除，或链接地址不正确。"
        action={
          <Link to="/profiles">
            <Button variant="outline">返回能力画像列表</Button>
          </Link>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  if (!latestProfile) {
    return (
      <div className="animate-fade-up">
        <PageHeader
          title={`${learner.name} · 能力画像`}
          breadcrumbs={[{ label: '画像总览', to: '/profiles' }, { label: learner.name }]}
        />
        <Card>
          <EmptyState
            icon={<Sparkles />}
            title="暂无自动能力画像"
            description="完成样本采集或场景交互后，系统会自动生成十二维画像。"
            action={
              <Link to={`/profiles/collect?learner=${learner.id}`}>
                <Button icon={<ClipboardList />}>前往采集与交互</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  const fusionData = latestProfile.fusionSnapshot ?? fusions[0]
  const fusionDimensions = fusionData?.dimensions ?? []
  const radarPoints = fusionData
    ? fusionRadarData(fusionData)
    : latestAssessment
      ? radarData(latestAssessment.scores)
      : []
  const secondaryPoints =
    fusionData && latestAssessment
      ? FUSION_DIMENSIONS.map((dimension) => ({
          label: dimension.shortName,
          value:
            latestAssessment.scores[dimension.key as AbilityDimensionKey]?.score ??
            fusionDimensions.find((item) => item.key === dimension.key)?.score ??
            3,
        }))
      : undefined
  const overallScore = fusionDimensions.length
    ? fusionDimensions.reduce((sum, item) => sum + item.score, 0) / fusionDimensions.length
    : latestAssessment
      ? assessmentAverage(latestAssessment)
      : 0
  const insightEntries = ABILITY_DIMENSIONS.map((dimension) => ({
    key: dimension.key,
    name: dimension.shortName,
    text: latestProfile.dimensionInsights[dimension.key] ?? '',
  })).filter((item) => item.text)

  return (
    <div className="animate-fade-up">
      <PageHeader
        title={`${learner.name} · 能力画像`}
        description={`基于样本采集与场景交互自动生成，更新于 ${formatDateTime(latestProfile.updatedAt)}。`}
        breadcrumbs={[{ label: '画像总览', to: '/profiles' }, { label: learner.name }]}
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] xl:items-stretch">
        <SectionCard
          title="十二维能力画像"
          icon={<Sparkles />}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand" className="tnum">
                综合 {overallScore.toFixed(1)}
              </Badge>
              {fusionData ? (
                <Badge tone="success">已自动确认</Badge>
              ) : (
                <Badge tone="neutral">旧版 8 维</Badge>
              )}
            </div>
          }
          className="flex h-full min-w-0 flex-col"
          contentClassName="flex flex-1 flex-col p-0"
        >
          <div className="px-3 pb-2 pt-4 sm:px-6 sm:pt-6">
            {radarPoints.length ? (
              <RadarChart
                data={radarPoints}
                secondary={secondaryPoints}
                legend={
                  secondaryPoints
                    ? { primary: '十二维融合', secondary: '人工参考' }
                    : undefined
                }
                maxWidth={760}
              />
            ) : (
              <EmptyState
                compact
                icon={<Sparkles />}
                title="暂无融合结果"
                description="完成样本采集或场景交互后会自动生成。"
              />
            )}
            {latestAssessment && secondaryPoints && (
              <p className="mt-2 text-center text-caption text-ink-400">
                人工参考评分记录于 {formatDate(latestAssessment.createdAt)}
              </p>
            )}
          </div>

          {insightEntries.length > 0 && (
            <div className="mt-4 flex-1 border-t border-line px-4 py-4 sm:px-6 sm:py-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-label font-semibold text-ink-800">维度说明</h3>
                <span className="tnum text-caption text-ink-400">
                  共 {insightEntries.length} 条说明
                </span>
              </div>
              <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-x-6 gap-y-4">
                {insightEntries.map((item) => (
                  <div key={item.key} className="min-w-0">
                    <p className="flex items-center gap-2 text-label font-semibold text-ink-800">
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-brand-500"
                        aria-hidden="true"
                      />
                      {item.name}
                    </p>
                    <p className="mt-1 text-caption leading-6 text-ink-500">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="文字解读"
          icon={<ClipboardList />}
          className="flex h-full min-w-0 flex-col"
          contentClassName="flex flex-1 flex-col p-4 sm:p-5"
        >
          <div className="flex flex-1 flex-col gap-5 xl:justify-between">
            {latestProfile.summary && (
              <p className="text-body leading-7 text-ink-700">{latestProfile.summary}</p>
            )}

            {latestProfile.strengths.length > 0 && (
              <div>
                <p className="mb-2 text-label font-semibold text-success-600">已有优势</p>
                <div className="flex flex-wrap gap-1.5">
                  {latestProfile.strengths.map((item) => (
                    <span
                      key={item}
                      className="rounded-md bg-success-50 px-2 py-1 text-caption text-success-600"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {latestProfile.developmentAreas.length > 0 && (
              <div>
                <p className="mb-2 text-label font-semibold text-warning-600">
                  值得关注的发展方向
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {latestProfile.developmentAreas.map((item) => (
                    <span
                      key={item}
                      className="rounded-md bg-warning-50 px-2 py-1 text-caption text-warning-600"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {latestProfile.recommendations.length > 0 && (
              <div>
                <p className="mb-2 text-label font-semibold text-ink-700">建议的下一步</p>
                <ul className="space-y-2">
                  {latestProfile.recommendations.map((item, index) => (
                    <li key={item} className="flex gap-2 text-caption leading-6 text-ink-600">
                      <span className="tnum shrink-0 font-semibold text-brand-600">
                        {index + 1}.
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!latestProfile.summary &&
              latestProfile.strengths.length === 0 &&
              latestProfile.developmentAreas.length === 0 &&
              latestProfile.recommendations.length === 0 && (
                <p className="text-caption text-ink-400">暂无文字解读。</p>
              )}

            {latestProfile.observationSnapshot && (
              <div className="border-t border-line pt-4">
                <p className="text-caption font-semibold text-ink-700">观察快照</p>
                <p className="mt-1 text-caption leading-6 text-ink-500">
                  {latestProfile.observationSnapshot}
                </p>
              </div>
            )}
          </div>
        </SectionCard>
      </div>
    </div>
  )
}
