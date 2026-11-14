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

export function latestAssessmentFor(
  assessments: AbilityAssessment[],
  learnerId: string,
): AbilityAssessment | undefined {
  return assessments
    .filter((item) => item.learnerId === learnerId)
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

/** 一次遍历建立 learnerId → 最新评估的 Map，供列表页批量查询，避免逐行 filter+sort。 */
export function latestAssessmentsByLearner(
  assessments: AbilityAssessment[],
): Map<string, AbilityAssessment> {
  const map = new Map<string, AbilityAssessment>()
  for (const item of assessments) {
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
  if (!assessment) return 0
  return averageScore(ABILITY_DIMENSIONS.map((dimension) => assessment.scores[dimension.key].score))
}

export function radarData(scores: AbilityScores) {
  return ABILITY_DIMENSIONS.map((dimension) => ({
    label: dimension.shortName,
    value: scores[dimension.key].score,
  }))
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
    .filter((item) => item.learnerId === learnerId)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-6)
}

export function latestTaskStatus(tasks: SceneTask[]) {
  if (!tasks.length) return null
  return [...tasks].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )[0]
}
