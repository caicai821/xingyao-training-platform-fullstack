import { isCurrentProfileEvidence } from '../../server/src/config/profileBasis'
import { evidenceSourceWeight } from '../../server/src/config/fusionConfig'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import type { PsychTestResult } from '@/lib/psychTest'
import { listPsychTestResults } from '@/lib/psychTestStore'
import { latestAssessmentFor, latestProfileFor } from '@/lib/selectors'
import type {
  AbilityEvidence,
  ObservationSample,
  ProfileFeedback,
  ProfileRevision,
} from '@/types'

export interface AbilityWorkspaceOptions {
  /** 采集页只需要学员与刷新回调时传 false，跳过证据、反馈和修订列表请求 */
  includeEvidence?: boolean
  includeSamples?: boolean
}

export function useAbilityWorkspace(options: AbilityWorkspaceOptions = {}) {
  const { includeEvidence = true, includeSamples = false } = options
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
  const [sampleHistory, setSampleHistory] = useState<{
    learnerId: string
    items: ObservationSample[]
    error?: string
  }>()
  const [feedbacks, setFeedbacks] = useState<ProfileFeedback[]>([])
  const [revisions, setRevisions] = useState<ProfileRevision[]>([])
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((value) => value + 1), [])

  // 仅依赖派生的 profileId：refreshAll 替换 profiles 数组但画像未变时不重复拉取
  const profileId = latestProfile?.id
  const loadedLearnerRef = useRef<string | null>(null)
  useEffect(() => {
    if (!learnerId || !includeEvidence) return
    let alive = true
    // 切换学员时先清空旧学员数据，避免新请求返回前（或失败时）继续展示串数据
    if (loadedLearnerRef.current !== learnerId) {
      loadedLearnerRef.current = learnerId
      setEvidences([])
      setFeedbacks([])
      setRevisions([])
    }
    void Promise.all([
      services.evidence.listByLearner(learnerId),
      services.evidence.listFeedbacks(learnerId),
      profileId
        ? services.profiles.listHistory(profileId)
        : Promise.resolve([] as ProfileRevision[]),
    ])
      .then(([nextEvidences, nextFeedbacks, nextRevisions]) => {
        if (!alive) return
        setEvidences(nextEvidences.filter((row) =>
          isCurrentProfileEvidence(row) && evidenceSourceWeight(row.dimensionKey, row.source, row.features) > 0,
        ))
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
  }, [learnerId, profileId, services, tick, toast, includeEvidence])

  useEffect(() => {
    if (!includeSamples || !learnerId) return
    let alive = true
    void services.evidence.listSamples(learnerId)
      .then((items) => {
        if (alive) setSampleHistory({ learnerId, items })
      })
      .catch((cause) => {
        if (alive) setSampleHistory({ learnerId, items: [], error: errorMessage(cause) })
      })
    return () => {
      alive = false
    }
  }, [includeSamples, learnerId, services, tick])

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

  return {
    learners,
    learnerId,
    learner,
    learnerScripts,
    latestAssessment,
    latestProfile,
    evidences,
    sampleHistory: sampleHistory?.learnerId === learnerId ? sampleHistory : undefined,
    feedbacks,
    revisions,
    activeEvidenceCount,
    psychTests,
    questionnaireEvidences,
    syncedPsychResultIds,
    syncPsychTest,
    handleChanged,
    changeLearner,
  }
}
