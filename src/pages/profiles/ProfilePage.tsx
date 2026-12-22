import { isRecordedScore, PROFILE_BASIS } from '../../../server/src/config/profileBasis'
import { MONTHLY_DIMENSION_INSIGHT_VERSION, monthlyObservationStart } from '../../../server/src/config/monthlyDimensionInsights'
import { sampleEvidenceSections } from '../../../server/src/config/sampleEvidenceText'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ClipboardList, Sparkles, UserRound } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  SectionCard,
} from '@/components/ui'
import { RadarChart } from '@/components/charts'
import { FUSION_DIMENSIONS } from '@/lib/constants'
import { currentProfileFusion, fusionRadarData } from '@/lib/fusion'
import {
  assessmentAverage,
  latestAssessmentFor,
  latestProfileFor,
  profileSummaryText,
  radarData,
} from '@/lib/selectors'
import { formatDate, formatDateTime } from '@/lib/utils'
import type { AbilityDimensionKey, AbilityProfile } from '@/types'

function ProfileDimensionDescriptions({ profile }: { profile?: AbilityProfile }) {
  const stored = profile?.monthlyDimensionInsights
  const monthly = stored?.version === MONTHLY_DIMENSION_INSIGHT_VERSION &&
    stored.sourceFusionId === profile?.fusionId ? stored : undefined
  const cutoff = monthlyObservationStart(new Date()).toISOString()
  const scored = new Set(
    currentProfileFusion(profile)?.dimensions.filter(({ score }) => isRecordedScore(score)).map(({ key }) => key),
  )
  const dimensions = FUSION_DIMENSIONS.map(({ key, shortName }) => {
    const insight = monthly?.dimensions[key]
    const recent = insight && insight.oldestObservationAt >= cutoff ? insight.text : undefined
    const stored = scored.has(key) ? profile?.dimensionInsights[key]?.trim() : undefined
    const observation = stored?.startsWith('本次观察：') ? sampleEvidenceSections(stored).description : stored
    const text = recent?.trim() || observation
    return { key, shortName, text, recent: Boolean(recent) }
  })
  const visible = profile ? dimensions.filter(({ text }) => text) : dimensions
  const pending = profile ? dimensions.filter(({ text }) => !text) : []
  const grid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-x-6 gap-y-5'

  function renderDimension({ key, shortName, text, recent }: typeof dimensions[number]) {
    const description = (
      <p className="mt-1 text-caption leading-6 text-ink-600">{PROFILE_BASIS[key].description}</p>
    )
    return (
      <section key={key} className="min-w-0">
        <h4 className="flex items-center gap-2 text-label font-semibold text-ink-800">
          <span className="size-1.5 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />
          {shortName}
        </h4>
        {text ? (
          <>
            <p className="mt-1 text-caption text-ink-500">{recent ? '近一个月' : '已有记录'}</p>
            <p className="mt-0.5 whitespace-pre-line break-words text-caption leading-6 text-ink-800">{text}</p>
            <details className="mt-1">
              <summary className="cursor-pointer text-caption text-ink-500 hover:text-brand-600">维度说明</summary>
              {description}
            </details>
          </>
        ) : description}
      </section>
    )
  }

  return (
    <div className="border-t border-line px-4 py-4 sm:px-6 sm:py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-label font-semibold text-ink-800">{profile ? '各维度的表现' : '维度说明'}</h3>
        {monthly && visible.some(({ recent }) => recent) && (
          <p className="text-caption text-ink-500">
            近一个月的记录 · 整理于 {formatDateTime(monthly.generatedAt)}
          </p>
        )}
      </div>
      {visible.length > 0 && <div className={`mt-3 ${grid}`}>{visible.map(renderDimension)}</div>}
      {pending.length > 0 && (
        <details className="mt-4 border-t border-line pt-3">
          <summary className="cursor-pointer text-caption text-ink-500 hover:text-brand-600">
            {pending.length} 个维度暂无表现记录
          </summary>
          <div className={`mt-3 ${grid}`}>{pending.map(renderDimension)}</div>
        </details>
      )}
    </div>
  )
}

export default function ProfilePage() {
  const { learnerId } = useParams()
  const { learners, assessments, profiles, services, refreshAll } = useAppData()
  const { toast } = useToast()
  const [profileToDelete, setProfileToDelete] = useState<AbilityProfile>()
  const deletion = useAsyncAction()

  const learner = learners.find((item) => item.id === learnerId)
  const latestAssessment = useMemo(
    () => (learnerId ? latestAssessmentFor(assessments, learnerId) : undefined),
    [assessments, learnerId],
  )
  const latestProfile = useMemo(
    () => (learnerId ? latestProfileFor(profiles, learnerId) : undefined),
    [profiles, learnerId],
  )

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
            title="还没有能力画像"
            description="上传样本或记录一次场景交互。有可评分的观察时，就会生成画像。"
            action={
              <Link to={`/profiles/collect?learner=${learner.id}`}>
                <Button icon={<ClipboardList />}>前往采集与交互</Button>
              </Link>
            }
          />
        </Card>
        <Card className="mt-5 p-0">
          <ProfileDimensionDescriptions />
        </Card>
      </div>
    )
  }

  const fusionData = currentProfileFusion(latestProfile)
  const summary = profileSummaryText(latestProfile)
  const radarPoints = fusionData
    ? fusionRadarData(fusionData)
    : latestAssessment
      ? radarData(latestAssessment.scores)
      : []
  const secondaryPoints =
    fusionData && latestAssessment
      ? FUSION_DIMENSIONS.map((dimension) => {
          const entry = latestAssessment.scores[dimension.key as AbilityDimensionKey]
          return { label: dimension.shortName, value: isRecordedScore(entry?.score) ? entry.score : null }
        })
      : undefined
  const overallScore = fusionData
    ? fusionData.overallScore
    : latestAssessment
      ? assessmentAverage(latestAssessment)
      : 0
  return (
    <div className="animate-fade-up">
      <PageHeader
        title={`${learner.name} · 能力画像`}
        description={`最近更新于 ${formatDateTime(latestProfile.updatedAt)}`}
        breadcrumbs={[{ label: '画像总览', to: '/profiles' }, { label: learner.name }]}
        actions={<>
          <Button variant="outline" onClick={() => setProfileToDelete(latestProfile)}>删除画像</Button>
          <Link to={`/scripts/new?learner=${learner.id}`}><Button>生成训练脚本</Button></Link>
        </>}
      />
      <ConfirmDialog
        open={Boolean(profileToDelete)}
        title="删除能力画像"
        description={`将永久删除「${learner.name}」的本次画像和修订历史。学员档案、采集样本、评分和训练脚本会保留。`}
        confirmLabel="删除画像"
        tone="danger"
        loading={deletion.pending}
        onClose={() => { if (!deletion.pending) setProfileToDelete(undefined) }}
        onConfirm={() => {
          if (!profileToDelete || deletion.pending) return
          void deletion.run(() => services.profiles.delete(profileToDelete.id)).then(async () => {
            setProfileToDelete(undefined)
            await refreshAll(true)
            toast({ title: '能力画像已删除' })
          }).catch((cause) => toast({ tone: 'error', title: '删除画像失败', description: errorMessage(cause) }))
        }}
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] xl:items-start">
        <SectionCard
          title="十二维能力画像"
          icon={<Sparkles />}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand" className="tnum">
                综合 {overallScore ? overallScore.toFixed(1) : '—'}
              </Badge>
              {fusionData ? (
                <Badge tone={latestProfile.status === 'confirmed' ? 'success' : 'neutral'}>
                  {latestProfile.status === 'confirmed' ? '已确认' : '待确认'}
                </Badge>
              ) : (
                <Badge tone="neutral">{latestAssessment ? '人工参考' : '待观察'}</Badge>
              )}
            </div>
          }
          className="min-w-0"
          contentClassName="p-0"
        >
          <div className="px-3 pb-2 pt-4 sm:px-6 sm:pt-6">
            {radarPoints.length ? (
              <RadarChart
                data={radarPoints}
                secondary={secondaryPoints}
                connectMissingAsZero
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
                title="还没有维度评分"
                description="有可评分的样本或训练观察后，就能看到各维度的分数。"
              />
            )}
            {latestAssessment && secondaryPoints && (
              <p className="mt-2 text-center text-caption text-ink-400">
                人工参考评分记录于 {formatDate(latestAssessment.createdAt)}
              </p>
            )}
          </div>

          <ProfileDimensionDescriptions profile={latestProfile} />
        </SectionCard>

        <SectionCard
          title="画像要点"
          icon={<ClipboardList />}
          className="order-first min-w-0 xl:order-none"
          actions={
            <Link to={`/profiles/analysis?learner=${encodeURIComponent(learner.id)}`} className="text-caption font-medium text-brand-600">
              查看依据和更新记录
            </Link>
          }
        >
          <div className="flex flex-col gap-5">
            {summary && (
              <p className="whitespace-pre-line break-words text-body leading-7 text-ink-800">{summary}</p>
            )}

            {latestProfile.strengths.length > 0 && (
              <div>
                <p className="mb-2 text-label font-semibold text-success-600">做得好的地方</p>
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
                  还需要支持的地方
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
                <p className="mb-2 text-label font-semibold text-ink-700">下一步可以怎么练</p>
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

            {!summary &&
              latestProfile.strengths.length === 0 &&
              latestProfile.developmentAreas.length === 0 &&
              latestProfile.recommendations.length === 0 && (
                <p className="text-caption text-ink-500">有具体表现的维度会显示在「各维度的表现」里。</p>
              )}

            {latestProfile.observationSnapshot && (
              <details className="border-t border-line pt-4">
                <summary className="cursor-pointer text-caption font-semibold text-ink-700">补充观察记录</summary>
                <p className="mt-1 whitespace-pre-line break-words text-caption leading-6 text-ink-500">
                  {latestProfile.observationSnapshot}
                </p>
              </details>
            )}
          </div>
        </SectionCard>
      </div>
    </div>
  )
}
