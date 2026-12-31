import { TASK_STATUS_LABELS } from './constants'
import { isRecordedScore, PROFILE_BASIS } from '../../server/src/config/profileBasis'
import { sampleEvidenceSections } from '../../server/src/config/sampleEvidenceText'
import type {
  AbilityAssessment,
  AbilityProfile,
  AbilityScores,
  Learner,
  SceneAsset,
  SceneTask,
  TrainingScript,
} from '@/types'
import { ABILITY_DIMENSIONS } from './constants'
import { averageScore } from './utils'
import { currentProfileFusion } from './fusion'

function latest<T extends { createdAt: string }>(items: T[], matches?: (item: T) => boolean) {
  let best: T | undefined
  for (const item of items) {
    if (matches && !matches(item)) continue
    if (!best || Date.parse(item.createdAt) > Date.parse(best.createdAt)) best = item
  }
  return best
}

export function latestAssessmentFor(assessments: AbilityAssessment[], learnerId: string) {
  return latest(assessments, (item) => item.learnerId === learnerId && !item.isDemo)
}

export function latestProfileFor(profiles: AbilityProfile[], learnerId: string) {
  return latest(profiles, (item) => item.learnerId === learnerId)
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

export function latestByLearner<T extends { learnerId: string; createdAt: string }>(
  items: T[],
  include?: (item: T) => boolean,
) {
  const map = new Map<string, T>()
  for (const item of items) {
    if (include && !include(item)) continue
    const current = map.get(item.learnerId)
    if (!current || Date.parse(item.createdAt) > Date.parse(current.createdAt)) map.set(item.learnerId, item)
  }
  return map
}

/** 档案与画像列表共用同一口径，演示评估不参与最近评估。 */
export function learnerSummaries(learners: Learner[], assessments: AbilityAssessment[], profiles: AbilityProfile[]) {
  const assessmentMap = latestByLearner(assessments, (item) => !item.isDemo)
  const profileMap = latestByLearner(profiles)
  return learners.map((learner) => ({
    learner,
    assessment: assessmentMap.get(learner.id),
    profile: profileMap.get(learner.id),
  }))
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

export function assessmentTrend(assessments: AbilityAssessment[], learnerId: string) {
  return assessments
    .filter((item) => item.learnerId === learnerId && assessmentAverage(item) > 0)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-6)
}

export function latestTaskStatus(tasks: SceneTask[]) {
  return latest(tasks) ?? null
}

export function matchesScript(script: TrainingScript, keyword: string) {
  return !keyword || script.name.toLowerCase().includes(keyword) ||
    script.code.toLowerCase().includes(keyword) || script.objective.toLowerCase().includes(keyword)
}

export function matchesTask(task: SceneTask, keyword: string) {
  return !keyword || task.sceneName.toLowerCase().includes(keyword) ||
    task.code.toLowerCase().includes(keyword) ||
    (task.sourceType !== 'script' && Boolean(task.prompt?.toLowerCase().includes(keyword)))
}

export function dateCutoff(filter: string) {
  return filter === '7' || filter === '30' ? Date.now() - Number(filter) * 86_400_000 : null
}

export function isSceneOnlyScript(script?: TrainingScript): boolean {
  return script?.source === 'goal' || script?.source === 'profile'
}

export function executableScript(script?: TrainingScript) {
  return !!script && !isSceneOnlyScript(script) && script.status === 'confirmed' && Array.isArray(script.steps) && script.steps.length > 0
}

/** 资产、结果页和播放器共用同一套开练条件。 */
export function trainingAction(asset: SceneAsset, script?: TrainingScript, learner?: Learner, task?: SceneTask) {
  if (task?.result?.roamPreview) return 'roam'
  if (isSceneOnlyScript(script) || asset.archivedAt || asset.representation === 'glb') return 'preview'
  if (!executableScript(script) || !learner || learner.status === 'archived' ||
    learner.id !== script?.learnerId || (asset.learnerId && asset.learnerId !== learner.id)) return 'observe'
  if (!asset.planJson?.steps?.length) return 'arrange'
  const file = asset.representation === '3dgs'
    ? [asset.sceneFileUrl, asset.sceneUrl, asset.previewUrl].some(url => url && /\.(spz|sog|ply|splat|ksplat)(?:[?#]|$)/i.test(url))
    : asset.previewUrl || (asset.isDemo && /教室|课堂/.test(asset.sceneType))
  if (!file) return 'preview'
  return asset.isDemo ? 'demo' : 'record'
}

export function pendingConfirmations(learners: Map<string, Learner>, profiles: AbilityProfile[], scripts: TrainingScript[]) {
  const available = (id: string) => {
    const learner = learners.get(id)
    return learner && learner.status !== 'archived'
  }
  return {
    pending: scripts.filter(script => script.status === 'generated' && available(script.learnerId)),
    unconfirmed: profilesAwaitingConfirmation(profiles).filter(profile => available(profile.learnerId)),
  }
}

export function isTaskActive(task: SceneTask) {
  return ['pending', 'queued', 'generating'].includes(task.status) || task.notice?.code === 'CANCEL_PENDING'
}

export function taskStatusLabel(task: SceneTask) {
  if (task.notice?.code === 'CANCEL_PENDING') return '正在停止'
  if (task.notice?.code === 'CANCEL_UNCONFIRMED') return '平台已取消，外部停止未确认'
  return task.status === 'cancelled' ? '已停止' : TASK_STATUS_LABELS[task.status]
}
