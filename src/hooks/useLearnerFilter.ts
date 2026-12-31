import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

export function useLearnerFilter<T extends { learnerId?: string }>(items: T[]) {
  const [params, setParams] = useSearchParams()
  const learner = params.get('learner') || 'all'
  const records = useMemo(() => learner === 'all' ? items : items.filter(item => item.learnerId === learner), [items, learner])
  function setLearner(value: string) {
    const next = new URLSearchParams(params)
    if (value === 'all') next.delete('learner')
    else next.set('learner', value)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  return [learner, setLearner, records] as const
}
