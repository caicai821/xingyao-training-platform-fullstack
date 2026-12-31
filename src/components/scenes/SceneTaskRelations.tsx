import { useMemo } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { readDraft, useDraftKey, writeDraft } from '@/hooks/useDraftKey'
import { Button, Field, Select } from '@/components/ui'
import type { Learner, TrainingGoal, TrainingScript } from '@/types'

export interface SceneTaskRelationsState {
  learner?: Learner
  goal?: TrainingGoal
  script?: TrainingScript
  invalid: boolean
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
  const [, setSearch] = useSearchParams()
  const { pathname } = useLocation()
  const key = useDraftKey('scene-relations', pathname)
  const scriptId = searchParams.get('script')
  const goalId = searchParams.get('goal')
  const script = scriptId ? scripts.find(item => item.id === scriptId && item.status === 'confirmed') : undefined
  const queryGoal = goalId ? goals.find(item => item.id === goalId && item.status !== 'archived') : undefined
  const learnerId = searchParams.get('learner') || queryGoal?.learnerId || script?.learnerId
  const learner = useMemo(
    () => learnerId ? learners.find((item) => item.id === learnerId && item.status !== 'archived') : undefined,
    [learners, learnerId],
  )
  const goalOptions = useMemo(
    () => learner ? goals.filter((item) => item.learnerId === learner.id && item.status !== 'archived') : [],
    [goals, learner],
  )
  const goal = goalOptions.find((item) => item.id === (queryGoal?.id ?? script?.goalId))
  const relatedScript =
    script && script.learnerId === learner?.id && script.goalId === goal?.id ? script : undefined
  const choose = (id: string, goalId?: string) => {
    const next = new URLSearchParams(searchParams)
    for (const field of ['learner', 'goal', 'script']) next.delete(field)
    if (learner) writeDraft(key + learner.id, { goal: goal?.id, script: relatedScript?.id })
    if (id) {
      next.set('learner', id)
      const previous = goalId === undefined ? readDraft<{ goal?: string; script?: string }>(key + id) : undefined
      const target = goalId ?? previous?.goal
      if (target && goals.some(row => row.id === target && row.learnerId === id && row.status !== 'archived')) next.set('goal', target)
      if (previous?.script && scripts.some(row => row.id === previous.script && row.learnerId === id && row.status === 'confirmed')) {
        next.set('script', previous.script)
      }
    }
    setSearch(next, { replace: true })
  }
  return {
    learner, goal, script: relatedScript, goalOptions,
    invalid: Boolean((learnerId && !learner) || (goalId && !goal) || (scriptId && !relatedScript)),
    setLearnerId: id => choose(id),
    setGoalId: id => choose(learner?.id ?? '', id),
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
      {relations.invalid && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-label text-warning-700 sm:col-span-2">
          原关联不可用，请重新选择或恢复档案
          <Button size="sm" variant="outline" onClick={() => setLearnerId('')}>解除关联</Button>
        </div>
      )}
      {script && (
        <p className="text-caption text-ink-500 sm:col-span-2">关联脚本 {script.name}</p>
      )}
    </fieldset>
  )
}
