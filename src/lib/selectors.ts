import { isRecordedScore, PROFILE_BASIS } from '../../server/src/config/profileBasis'
import { sampleEvidenceSections } from '../../server/src/config/sampleEvidenceText'
import type {
  AbilityAssessment,
  AbilityProfile,
  AbilityScores,
  SceneAsset,
  SceneTask,
  TrainingScript,
} from '@/types'
import { ABILITY_DIMENSIONS } from '@/lib/constants'
import { averageScore } from '@/lib/utils'
import { currentProfileFusion } from '@/lib/fusion'

export function latestAssessmentFor(
  assessments: AbilityAssessment[],
  learnerId: string,
): AbilityAssessment | undefined {
  return assessments
    .filter((item) => item.learnerId === learnerId && !item.isDemo)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
}

export function latestProfileFor(
  profiles: AbilityProfile[],
  learnerId: string,
): AbilityProfile | undefined {
  return profiles
    .filter((item) => item.learnerId === learnerId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
}

export function profilesAwaitingConfirmation(profiles: AbilityProfile[]): AbilityProfile[] {
  const latest = new Map<string, AbilityProfile>()
  for (const profile of profiles) {
    const previous = latest.get(profile.learnerId)
    if (!previous || profile.createdAt > previous.createdAt ||
        (profile.createdAt === previous.createdAt && profile.id > previous.id)) {
      latest.set(profile.learnerId, profile)
    }
  }
  return [...latest.values()].filter((profile) => profile.status === 'unconfirmed')
}
export function profileSummaryText(profile: AbilityProfile): string {
  const summary = profile.summary?.trim() ?? ''
  const count = summary.match(/^当前画像汇总了 (\d+) 个维度的评分记录。$/u)?.[1]
  if (!count) {
    return summary === '暂无已评分的维度。' ? '有了可评分的记录后，这里会显示具体表现。' : summary
  }

  for (const { key, score, insufficient } of currentProfileFusion(profile)?.dimensions ?? []) {
    const insight = profile.dimensionInsights[key]?.trim()
    if (!insight || insufficient || !isRecordedScore(score) ||
      /^(测试题参考分|观察记录得分|暂无评分记录)/u.test(insight)) continue
    const { description, reason } = sampleEvidenceSections(insight.split('\n', 1)[0])
    if (description || reason) return `${PROFILE_BASIS[key].shortName} · 观察记录\n${description || reason}`
  }
  return `已有 ${count} 个维度记录了评分。`
}

/** 一次遍历建立 learnerId → 最新评估的 Map，供列表页批量查询，避免逐行 filter+sort。 */
export function latestAssessmentsByLearner(
  assessments: AbilityAssessment[],
): Map<string, AbilityAssessment> {
  const map = new Map<string, AbilityAssessment>()
  for (const item of assessments) {
    if (item.isDemo) continue
    const current = map.get(item.learnerId)
    if (!current || new Date(item.createdAt).getTime() > new Date(current.createdAt).getTime()) {
      map.set(item.learnerId, item)
    }
  }
  return map
}

/** 一次遍历建立 learnerId → 最新画像的 Map，供列表页批量查询，避免逐行 filter+sort。 */
export function latestProfilesByLearner(profiles: AbilityProfile[]): Map<string, AbilityProfile> {
  const map = new Map<string, AbilityProfile>()
  for (const item of profiles) {
    const current = map.get(item.learnerId)
    if (!current || new Date(item.createdAt).getTime() > new Date(current.createdAt).getTime()) {
      map.set(item.learnerId, item)
    }
  }
  return map
}

export function assessmentAverage(assessment?: AbilityAssessment) {
  if (!assessment || assessment.isDemo) return 0
  const scores = ABILITY_DIMENSIONS.map(({ key }) => assessment.scores[key]?.score).filter(isRecordedScore)
  return scores.length ? averageScore(scores) : 0
}

export function radarData(scores: AbilityScores) {
  return ABILITY_DIMENSIONS.map((dimension) => {
    const value = scores[dimension.key]?.score
    return { label: dimension.shortName, value: isRecordedScore(value) ? value : null }
  })
}

export function tasksForScript(tasks: SceneTask[], scriptId: string) {
  return tasks.filter((task) => task.scriptId === scriptId)
}

export function assetsForScript(assets: SceneAsset[], scriptId: string) {
  return assets.filter((asset) => asset.scriptId === scriptId)
}

export function scriptProgressLabel(script: TrainingScript) {
  return `v${script.version}`
}

export function assessmentTrend(assessments: AbilityAssessment[], learnerId: string) {
  return assessments
    .filter((item) => item.learnerId === learnerId && assessmentAverage(item) > 0)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-6)
}

export function latestTaskStatus(tasks: SceneTask[]) {
  if (!tasks.length) return null
  return [...tasks].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )[0]
}

export function isSceneOnlyScript(script?: TrainingScript): boolean {
  return script?.source === 'goal' || script?.source === 'profile'
}
