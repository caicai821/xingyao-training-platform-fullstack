import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { ABILITY_DIMENSIONS, LEGACY_DIMENSION_KEYS } from '@/lib/constants'
import type { PsychTestResult } from '@/lib/psychTest'
import { listPsychTestResults } from '@/lib/psychTestStore'
import { latestAssessmentFor, latestProfileFor } from '@/lib/selectors'
import type {
  AbilityDimensionKey,
  AbilityEvidence,
  AbilityScores,
  ObservationSample,
  ProfileFeedback,
  ProfileRevision,
} from '@/types'

const emptyEntry = () => ({ description: '', strengths: '', concerns: '', observation: '' })

function scoresFromRatings(ratings: Record<AbilityDimensionKey, number>): AbilityScores {
  const result = {} as AbilityScores
  for (const key of LEGACY_DIMENSION_KEYS) {
    result[key] = { score: ratings[key] ?? 3, ...emptyEntry() }
  }
  return result
}

export function useAbilityWorkspace() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { learners, assessments, profiles, scripts, services, refreshAll } = useAppData()
  const { toast } = useToast()

  const learnerParam = searchParams.get('learner')
  const learnerId = learners.find((item) => item.id === learnerParam)?.id ?? learners[0]?.id ?? ''
  const learner = learners.find((item) => item.id === learnerId)

  const latestAssessment = useMemo(
    () => (learnerId ? latestAssessmentFor(assessments, learnerId) : undefined),
    [assessments, learnerId],
  )
  const latestProfile = useMemo(
    () => (learnerId ? latestProfileFor(profiles, learnerId) : undefined),
    [profiles, learnerId],
  )
  const learnerScripts = useMemo(
    () => scripts.filter((item) => item.learnerId === learnerId),
    [scripts, learnerId],
  )

  const [evidences, setEvidences] = useState<AbilityEvidence[]>([])
  const [samples, setSamples] = useState<ObservationSample[]>([])
  const [feedbacks, setFeedbacks] = useState<ProfileFeedback[]>([])
  const [revisions, setRevisions] = useState<ProfileRevision[]>([])
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((value) => value + 1), [])

  const [savingReference, setSavingReference] = useState(false)
  const [ratings, setRatings] = useState<Record<AbilityDimensionKey, number>>(() => {
    const base = {} as Record<AbilityDimensionKey, number>
    for (const dimension of ABILITY_DIMENSIONS) base[dimension.key] = 3
    return base
  })

  // 仅依赖派生的 profileId：refreshAll 替换 profiles 数组但画像未变时不重复拉取
  const profileId = latestProfile?.id
  useEffect(() => {
    if (!learnerId) return
    let alive = true
    void Promise.all([
      services.evidence.listByLearner(learnerId),
      services.evidence.listSamples(learnerId),
      services.evidence.listFeedbacks(learnerId),
      profileId
        ? services.profiles.listHistory(profileId)
        : Promise.resolve([] as ProfileRevision[]),
    ])
      .then(([nextEvidences, nextSamples, nextFeedbacks, nextRevisions]) => {
        if (!alive) return
        setEvidences(nextEvidences)
        setSamples(nextSamples)
        setFeedbacks(nextFeedbacks)
        setRevisions(nextRevisions)
      })
      .catch((cause) => {
        if (!alive) return
        toast({ tone: 'error', title: '能力数据加载失败', description: errorMessage(cause) })
      })
    return () => {
      alive = false
    }
  }, [learnerId, profileId, services, tick, toast])

  // 参考评分默认跟随最近一次人工记录，仅用于对照
  useEffect(() => {
    const next = {} as Record<AbilityDimensionKey, number>
    for (const dimension of ABILITY_DIMENSIONS) {
      const raw = latestAssessment?.scores[dimension.key]?.score
      next[dimension.key] = raw && raw >= 1 ? Math.min(5, Math.max(1, Math.round(raw))) : 3
    }
    setRatings(next)
  }, [learnerId, latestAssessment?.id])

  const activeEvidenceCount = evidences.filter((item) => item.status === 'active').length
  const psychTests = useMemo(
    () => (learnerId ? listPsychTestResults(learnerId) : []),
    [learnerId, tick],
  )
  const questionnaireEvidences = useMemo(
    () =>
      evidences.filter(
        (item) => item.source === 'questionnaire' && item.status === 'active',
      ),
    [evidences],
  )
  const syncedPsychResultIds = useMemo(() => {
    const ids = new Set<string>()
    for (const item of questionnaireEvidences) {
      const resultId = item.features?.resultId
      if (typeof resultId === 'string') ids.add(resultId)
    }
    return ids
  }, [questionnaireEvidences])

  const handleChanged = useCallback(() => {
    bump()
    void refreshAll(true)
  }, [bump, refreshAll])

  const changeLearner = (value: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('learner', value)
    setSearchParams(next)
  }

  /** 把本机保存的问卷结果补同步到十二维画像（用于历史结果或失败重试）。 */
  const syncPsychTest = useCallback(
    async (result: PsychTestResult) => {
      const outcome = await services.evidence.submitQuestionnaire({
        learnerId: result.learnerId,
        resultId: result.id,
        mode: result.mode,
        createdAt: result.createdAt,
        totalPercent: result.totalPercent,
        dimensions: result.domains.map((domain) => ({
          key: domain.key,
          percent: domain.percent,
          rating: domain.rating,
        })),
      })
      await refreshAll(true)
      bump()
      return outcome
    },
    [services, refreshAll, bump],
  )

  const saveReference = async () => {
    if (!learnerId || savingReference) return
    setSavingReference(true)
    try {
      await services.assessments.save({
        learnerId,
        scores: scoresFromRatings(ratings),
        generalNotes: '人工参考评分',
      })
      await refreshAll(true)
      bump()
      toast({
        title: '参考评分已保存',
        description: '仅作为人工参考，不参与自动画像生成。',
      })
    } catch (cause) {
      toast({ tone: 'error', title: '保存失败', description: errorMessage(cause) })
    } finally {
      setSavingReference(false)
    }
  }

  return {
    learners,
    learnerId,
    learner,
    learnerScripts,
    latestAssessment,
    latestProfile,
    evidences,
    samples,
    feedbacks,
    revisions,
    activeEvidenceCount,
    psychTests,
    questionnaireEvidences,
    syncedPsychResultIds,
    syncPsychTest,
    ratings,
    setRatings,
    savingReference,
    saveReference,
    handleChanged,
    changeLearner,
  }
}
