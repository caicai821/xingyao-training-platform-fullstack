import { useSceneDescription } from '@/hooks/useSceneDescription'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { TrainingGoalFields, newTrainingGoal } from '@/components/domain/TrainingGoalFields'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button, SectionCard } from '@/components/ui'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'

export default function GoalFormPage() {
  const navigate = useNavigate()
  const { here, generateDescription } = useSceneDescription()
  const [params] = useSearchParams()
  const { learners, services, refreshAll, active } = useAppData()
  const { toast } = useToast()
  const { pending, run } = useAsyncAction()
  const [form, setForm] = useState(() => newTrainingGoal(params.get('learner') ?? ''))
  const [generating, setGenerating] = useState(false)
  const canSave = learners.some((learner) => learner.id === form.learnerId && learner.status !== 'archived') && Boolean(form.title.trim())

  async function save(generate: boolean) {
    if (!canSave || pending) return
    setGenerating(generate)
    await run(async () => {
      try {
        const goal = await services.goals.create({ ...form, title: form.title.trim(), description: form.description.trim() })
        if (generate) {
          try {
            await generateDescription({ source: 'goal', learnerId: goal.learnerId, goalId: goal.id })
          } catch (error) {
            if (!active()) return
            await refreshAll(true)
            toast({ tone: 'error', title: '目标已保存，场景描述生成失败', description: errorMessage(error) })
            if (here.current) navigate(`/scripts/new?learner=${goal.learnerId}&goal=${goal.id}`)
          }
        } else {
          await refreshAll(true)
          if (!active()) return
          toast({ title: '训练目标已保存' })
          if (here.current) navigate(`/goals?learner=${goal.learnerId}`)
        }
      } catch (error) {
        toast({ tone: 'error', title: '保存失败', description: errorMessage(error) })
      }
    })
  }

  return (
    <div className="w-full animate-fade-up space-y-5">
      <PageHeader title="新建训练目标" breadcrumbs={[{ label: '训练目标', to: '/goals' }, { label: '新建' }]} />
      <SectionCard title="目标信息">
        <TrainingGoalFields value={form} onChange={setForm} learners={learners} disabled={pending} wide />
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          <Link to="/goals" className="mr-auto text-sm text-ink-500 hover:text-brand-700">返回</Link>
          <Button variant="outline" disabled={!canSave || pending} loading={pending && !generating} onClick={() => void save(false)}>保存目标</Button>
          <Button disabled={!canSave || pending} loading={pending && generating} onClick={() => void save(true)}>
            {pending && generating ? '正在生成场景描述' : '保存并生成场景描述'}
          </Button>
        </div>
      </SectionCard>
    </div>
  )
}
