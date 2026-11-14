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

function observationText(result: TrainingStepResult): string {
  const seconds = Math.round(result.latencyMs / 1000)
  if (result.result === 'independent') {
    return `「${result.stepTitle}」独立完成，用时 ${seconds} 秒。`
  }
  if (result.result === 'prompted') {
    return `「${result.stepTitle}」在第 ${result.helpLevel} 级提示下完成，用时 ${seconds} 秒。`
  }
  if (result.result === 'abandoned') {
    return `「${result.stepTitle}」中途退出。`
  }
  return `「${result.stepTitle}」未完成，用时 ${seconds} 秒。`
}

export function buildObservationScores(
  plan: SceneTrainingPlan,
  results: TrainingStepResult[],
) {
  const byStep = new Map(results.map((result) => [result.stepId, result]))
  const buckets = new Map<
    string,
    {
      scores: number[]
      texts: string[]
      promptCount: number
      latencyMs: number
      steps: number
    }
  >()

  for (const step of plan.steps) {
    const result = byStep.get(step.stepId)
    if (!result) continue
    const score = resultScore(result)
    for (const key of step.observationKeys) {
      const bucket = buckets.get(key) ?? {
        scores: [],
        texts: [],
        promptCount: 0,
        latencyMs: 0,
        steps: 0,
      }
      bucket.scores.push(score)
      bucket.texts.push(observationText(result))
      bucket.promptCount += result.helpLevel > 0 ? 1 : 0
      bucket.latencyMs += result.latencyMs
      bucket.steps += 1
      buckets.set(key, bucket)
    }
  }

  return Array.from(buckets.entries())
    .slice(0, 30)
    .map(([key, bucket]) => ({
      key,
      score: clampScore(
        bucket.scores.reduce((sum, value) => sum + value, 0) / bucket.scores.length,
      ),
      confidence: Math.min(0.85, 0.55 + bucket.steps * 0.06),
      indicators: {
        steps: bucket.steps,
        promptCount: bucket.promptCount,
        latencyMs: Math.round(bucket.latencyMs / Math.max(bucket.steps, 1)),
      },
      evidenceText: bucket.texts.slice(0, 3).join(' '),
    }))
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
