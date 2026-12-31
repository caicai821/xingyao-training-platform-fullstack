import type { InteractionInput } from '@/services/contracts'
import type {
  PromptLevel,
  SceneTrainingPlan,
  TrainingSessionStatus,
  TrainingSessionSummary,
  TrainingStepResult,
} from '@/types/training'

const clampScore = (value: number) => Math.min(5, Math.max(1, Math.round(value * 10) / 10))

export function buildSessionSummary(input: {
  id: string
  scriptId: string
  assetId: string
  learnerId: string
  startedAt: string
  endedAt: string
  status: TrainingSessionStatus
  results: TrainingStepResult[]
  totalSteps: number
  durationMs: number
}): TrainingSessionSummary {
  const completed = input.results.filter((result) => result.result !== 'not_completed' && result.result !== 'abandoned')
  const independent = input.results.filter((result) => result.result === 'independent').length
  const total = Math.max(input.totalSteps, input.results.length || 1)
  return {
    id: input.id,
    scriptId: input.scriptId,
    assetId: input.assetId,
    learnerId: input.learnerId,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    status: input.status,
    results: input.results,
    completedSteps: completed.length,
    totalSteps: total,
    independentRate: Math.round((independent / total) * 100) / 100,
    averageHelpLevel:
      Math.round(
        (input.results.reduce((sum, result) => sum + result.helpLevel, 0) /
          Math.max(input.results.length, 1)) *
          10,
      ) / 10,
    durationMs: Math.max(0, input.durationMs),
  }
}

function resultScore(result: TrainingStepResult): number {
  let score = 5 - result.helpLevel
  if (result.result === 'not_completed') score -= 1
  if (result.result === 'abandoned') score -= 2
  return clampScore(score)
}

export function buildObservationScores(
  plan: SceneTrainingPlan,
  results: TrainingStepResult[],
) {
  const plannedIds = new Set(plan.steps.map((step) => step.stepId))
  const completed = results.filter((result) =>
    plannedIds.has(result.stepId) && (result.result === 'independent' || result.result === 'prompted'),
  )
  if (!completed.length) return []
  const independent = completed.filter((result) => result.result === 'independent').length
  const score = clampScore(completed.reduce((sum, result) =>
    sum + (result.result === 'independent' ? 5 : Math.max(3, resultScore(result))), 0) / completed.length)
  return [{
    key: '学习活动参与',
    score,
    confidence: 0.5,
    indicators: { observationCode: 'participation', completed: completed.length, independent },
    evidenceText: `本次场景学习活动记录完成 ${completed.length} 个步骤，其中独立完成 ${independent} 个，提示下完成 ${completed.length - independent} 个。`,
  }]
}

/** 训练会话 → 交互证据（现有 /interaction-evidence 契约）。 */
export function buildInteractionInput(
  summary: TrainingSessionSummary,
  plan: SceneTrainingPlan,
  taskId?: string,
): InteractionInput {
  const promptCount = summary.results.filter((result) => result.helpLevel > 0).length
  const averageLatency =
    summary.results.reduce((sum, result) => sum + result.latencyMs, 0) /
    Math.max(summary.results.length, 1)
  return {
    learnerId: summary.learnerId,
    sessionId: summary.id,
    scriptId: summary.scriptId,
    taskId,
    eventType: summary.status === 'completed' ? 'task_completed' : 'abandoned',
    metrics: {
      steps: summary.results,
      completed: summary.status === 'completed',
      attempts: summary.results.length,
      promptCount,
      durationMs: summary.durationMs,
      accuracy: summary.independentRate,
      latencyMs: Math.round(averageLatency),
      helpLevel: summary.averageHelpLevel,
      abandoned: summary.status === 'abandoned',
      emotionEvents: [],
    },
    observationScores: buildObservationScores(plan, summary.results),
    idempotencyKey: `training:${summary.id}`,
  }
}

export function helpLevelLabel(level: PromptLevel): string {
  const labels = ['独立完成', '视觉提示', '手势指向', '口头提示', '成人示范', '身体辅助']
  return labels[level] ?? '独立完成'
}
