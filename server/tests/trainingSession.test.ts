import { describe, expect, it } from 'vitest'
import { buildInteractionInput, buildSessionSummary } from '../../src/training/session'
import type { PromptLevel, SceneTrainingPlan, TrainingStepResult } from '../../src/types/training'
import { interactionEvidenceCreateSchema } from '../src/schemas/index.js'

describe('训练播放器与交互证据接口', () => {
  it('2 至 5 步的全部 9324 种有序组合均可通过校验，保留平均值', () => {
    let checked = 0
    const now = new Date().toISOString()
    for (let n = 2; n <= 5; n++) {
      for (let code = 0; code < 6 ** n; code++) {
        const results = Array.from({ length: n }, (_, index): TrainingStepResult => {
          const helpLevel = Math.floor(code / 6 ** index) % 6 as PromptLevel
          return {
            stepId: String(index), stepTitle: '观察', startedAt: now, endedAt: now, latencyMs: 1000,
            result: helpLevel ? 'prompted' : 'independent', helpLevel, note: '',
          }
        })
        const summary = buildSessionSummary({
          id: 'test', scriptId: 'script', assetId: 'asset', learnerId: 'learner',
          startedAt: now, endedAt: now, status: 'completed', results, totalSteps: n, durationMs: n * 1000,
        })
        const plan = { steps: results.map(({ stepId }) => ({ stepId })) } as SceneTrainingPlan
        const input = interactionEvidenceCreateSchema.parse(buildInteractionInput(summary, plan))
        const sum = results.reduce((total, item) => total + item.helpLevel, 0)
        expect(input.metrics.helpLevel).toBe(Math.round(sum * 10 / n) / 10)
        checked++
      }
    }
    expect(checked).toBe(9324)
  })

  it('拒绝单步小数等级、无会话编号的小数、越界和超出一位小数的均值', () => {
    const valid = { learnerId: 'a', sessionId: 's', metrics: { helpLevel: 0.7 } }
    for (const patch of [
      { eventType: 'step_completed' }, { eventType: 'prompt_used' }, { stepId: '1' },
      { sessionId: undefined }, ...[-0.1, 5.1, 0.71].map(helpLevel => ({ metrics: { helpLevel } })),
    ]) {
      expect(interactionEvidenceCreateSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
    }
    expect(interactionEvidenceCreateSchema.safeParse({
      ...valid, eventType: 'step_completed', metrics: { helpLevel: 5 },
    }).success).toBe(true)
  })
})
