import { useMemo, useState } from 'react'
import { Field, Select } from '@/components/ui'
import type { Learner, TrainingGoal, TrainingScript } from '@/types'

export interface SceneTaskRelationsState {
  learner?: Learner
  goal?: TrainingGoal
  script?: TrainingScript
  goalOptions: TrainingGoal[]
  setLearnerId: (id: string) => void
  setGoalId: (id: string) => void
}

export function useSceneTaskRelations(
  searchParams: URLSearchParams,
  learners: Learner[],
  goals: TrainingGoal[],
  scripts: TrainingScript[],
): SceneTaskRelationsState {
  const [override, setOverride] = useState<{ learnerId?: string; goalId?: string }>()
  const scriptId = !override && searchParams.get('script')
  const goalId = !override && searchParams.get('goal')
  const script = scriptId ? scripts.find((item) => item.id === scriptId && item.status === 'confirmed') : undefined
  const queryGoal = goalId ? goals.find((item) => item.id === goalId && item.status !== 'archived') : undefined
  const learnerId =
    override?.learnerId ??
    (searchParams.get('learner') || queryGoal?.learnerId || script?.learnerId)
  const learner = useMemo(
    () => learnerId ? learners.find((item) => item.id === learnerId && item.status !== 'archived') : undefined,
    [learners, learnerId],
  )
  const goalOptions = useMemo(
    () => learner ? goals.filter((item) => item.learnerId === learner.id && item.status !== 'archived') : [],
    [goals, learner],
  )
  const goal = goalOptions.find((item) => item.id === (override?.goalId ?? queryGoal?.id ?? script?.goalId))
  const relatedScript =
    script && script.learnerId === learner?.id && script.goalId === goal?.id ? script : undefined
  return {
    learner,
    goal,
    script: relatedScript,
    goalOptions,
    setLearnerId: (learnerId) => setOverride({ learnerId, goalId: '' }),
    setGoalId: (goalId) => setOverride({ learnerId: learner?.id ?? '', goalId }),
  }
}

export function SceneTaskRelations({
  learners,
  relations,
  disabled,
}: {
  learners: Learner[]
  relations: SceneTaskRelationsState
  disabled?: boolean
}) {
  const { learner, goal, script, goalOptions, setLearnerId, setGoalId } = relations
  return (
    <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-2">
      <Field label="关联学员">
        <Select
          value={learner?.id ?? ''}
          onChange={(event) => setLearnerId(event.target.value)}
        >
          <option value="">不关联学员</option>
          {learners
            .filter((item) => item.status !== 'archived')
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}（{item.code}）
              </option>
            ))}
        </Select>
      </Field>
      <Field label="训练目标">
        <Select
          value={goal?.id ?? ''}
          disabled={!learner}
          onChange={(event) => setGoalId(event.target.value)}
        >
          <option value="">不关联训练目标</option>
          {goalOptions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </Select>
      </Field>
      {script && (
        <p className="text-caption text-ink-500 sm:col-span-2">关联脚本 {script.name}</p>
      )}
    </fieldset>
  )
}
