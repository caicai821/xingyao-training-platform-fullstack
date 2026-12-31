import { useSceneDescription } from '@/hooks/useSceneDescription'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FileText, Sparkles } from 'lucide-react'
import { currentMonthlyDescriptions } from '../../../server/src/config/monthlyDimensionInsights'
import { TrainingGoalFields, newTrainingGoal } from '@/components/domain/TrainingGoalFields'
import { PageHeader } from '@/components/layout/PageHeader'
import { GoalSourceContent } from '@/components/domain/ScriptSourceContent'
import { Button, Field, Input, SectionCard, Select, Textarea } from '@/components/ui'
import { Alert } from '@/components/ui/feedback'
import { useAppData } from '@/context/AppDataContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'
import { latestProfileFor } from '@/lib/selectors'
import { recommendScene } from '@/lib/scriptSceneRecommendation'
import type { ScriptSceneRecommendation, TrainingGoal } from '@/types'

export default function ScriptWizardPage() {
  const { generateDescription } = useSceneDescription()
  const [params] = useSearchParams()
  const { learners, goals, profiles, services, refreshAll, initialized } = useAppData()
  const { pending, run } = useAsyncAction()
  const [learnerId, setLearnerId] = useState(() => params.get('learner') ?? '')
  const [preferredSource, setSource] = useState<'goal' | 'profile' | undefined>(() => params.has('goal') ? 'goal' : undefined)
  const [goalId, setGoalId] = useState(() => params.get('goal') ?? '')
  const [creatingGoal, setCreatingGoal] = useState(false)
  const [goalForm, setGoalForm] = useState(() => newTrainingGoal())
  const [savedGoal, setSavedGoal] = useState<TrainingGoal>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(false)
  const [recent, setRecent] = useState<{ learnerId: string; descriptions: { name: string; text: string }[] }>()
  const [edited, setEdited] = useState<{ learnerId: string; value: ScriptSceneRecommendation }>()

  const goalOptions = goals.filter((goal) => goal.learnerId === learnerId && goal.status !== 'archived')
  if (savedGoal?.learnerId === learnerId && !goalOptions.some((goal) => goal.id === savedGoal.id)) goalOptions.unshift(savedGoal)
  const selectedGoal = goalOptions.find((goal) => goal.id === goalId) ??
    (!goalId && goalOptions.length === 1 ? goalOptions[0] : undefined)
  const profile = latestProfileFor(profiles.filter((item) => !item.isDemo), learnerId)
  const descriptions = recent?.learnerId === learnerId
    ? recent.descriptions : currentMonthlyDescriptions(profile?.monthlyDimensionInsights, new Date())
  const saved = edited?.learnerId === learnerId ? edited.value : undefined
  const recommendation = saved && descriptions.some(({ name, text }) => name === saved.dimension && text === saved.evidenceText)
    ? saved : descriptions[0] && recommendScene(descriptions[0])
  const learnerReady = learners.some(learner => learner.id === learnerId && learner.status !== 'archived')
  const source = preferredSource ?? (!recommendation && goalOptions.length ? 'goal' : 'profile')

  useEffect(() => {
    if (source !== 'profile' || !learnerReady || !profile || descriptions.length || recent?.learnerId === learnerId) return
    let ignore = false
    const timer = window.setTimeout(() => {
      void services.scripts.profileEvidence(learnerId).then(result => {
        if (!ignore) setRecent({ learnerId, descriptions: result.descriptions })
      }).catch(() => {
        if (!ignore) setError('近期观察读取失败，请重试')
      })
    }, 100)
    return () => { ignore = true; clearTimeout(timer) }
  }, [source, learnerId, learnerReady, profile, descriptions.length, recent, services])

  const canGenerate = learnerReady && (source === 'profile'
    ? Boolean(recommendation?.goal.trim() && recommendation.layout.trim())
    : creatingGoal ? Boolean(goalForm.title.trim()) : Boolean(selectedGoal))

  function resetFeedback() {
    setError('')
    setRetry(false)
  }

  async function refreshObservations() {
    resetFeedback()
    try {
      const { descriptions } = await run(() => services.scripts.profileEvidence(learnerId))
      setRecent({ learnerId, descriptions })
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  async function generate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canGenerate || pending) return
    setError('')
    await run(async () => {
      try {
        let goal = selectedGoal
        if (source === 'goal' && creatingGoal) {
          goal = await services.goals.create({
            ...goalForm,
            learnerId,
            title: goalForm.title.trim(),
            description: goalForm.description.trim(),
          })
          setSavedGoal(goal)
          setGoalId(goal.id)
          setCreatingGoal(false)
          await refreshAll(true)
        }
        if (source === 'goal' && !goal) return
        await generateDescription(source === 'goal' && goal
          ? { source: 'goal', learnerId, goalId: goal.id }
          : { source: 'profile', learnerId, recommendation })
      } catch (cause) {
        setError(errorMessage(cause))
        setRetry(true)
      }
    })
  }

  return (
    <div className="w-full animate-fade-up space-y-5">
      <PageHeader
        title="生成场景描述"
        breadcrumbs={[{ label: '训练脚本', to: '/scripts' }, { label: '生成场景描述' }]}
      />
      <form onSubmit={generate} className="space-y-5">
        <fieldset disabled={pending} className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          <SectionCard title="选择学员与生成方式" contentClassName="space-y-5">
            <Field label="学员" required>
              <Select value={learnerId} onChange={(event) => {
                setLearnerId(event.target.value)
                setSource(undefined)
                setGoalId('')
                setCreatingGoal(false)
                setGoalForm(newTrainingGoal())
                resetFeedback()
              }}>
                <option value="">选择学员</option>
                {learnerId && !learnerReady && <option disabled value={learnerId}>学员不可用，请换人或恢复档案</option>}
                {learners.filter(item => item.status !== 'archived').map((learner) => (
                  <option key={learner.id} value={learner.id}>{learner.name}（{learner.code}）</option>
                ))}
              </Select>
            </Field>
            <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
              <legend className="mb-2 text-sm font-medium text-ink-700">生成方式</legend>
              {([
                { value: 'profile', label: '按能力画像生成', description: '使用近一个月的能力画像', icon: <Sparkles className="size-4" /> },
                { value: 'goal', label: '按训练目标生成', description: '选择已有目标或新建目标', icon: <FileText className="size-4" /> },
              ] as const).map((option) => (
                <label key={option.value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-4 py-3 has-checked:border-brand-300 has-checked:bg-brand-50/50">
                  <input
                    type="radio"
                    name="source"
                    value={option.value}
                    checked={source === option.value}
                    className="mt-1 accent-brand-600"
                    onChange={() => {
                      setSource(option.value)
                      resetFeedback()
                    }}
                  />
                  <span>
                    <span className="flex items-center gap-2 text-sm font-medium text-ink-800">{option.icon}{option.label}</span>
                    <span className="mt-1 block text-xs text-ink-500">{option.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </SectionCard>

          <SectionCard
            className="motion-feedback"
            key={source}
            title={source === 'profile' ? '核对场景推荐' : '训练目标'}
            icon={source === 'profile' ? <Sparkles /> : <FileText />}
          >
            {!learnerReady && (
              <p className="text-body text-ink-500">选择学员后查看可用的{source === 'profile' ? '能力画像描述' : '训练目标'}。</p>
            )}
            {source === 'profile' && learnerReady && (recommendation ? (
              <div className="space-y-3">
                <Field label="作为推荐依据的观察">
                  <Select value={recommendation.dimension} onChange={(event) => {
                    const observation = descriptions.find(({ name }) => name === event.target.value)
                    if (observation) setEdited({ learnerId, value: recommendScene(observation) })
                  }}>
                    {descriptions.map(({ name }) => <option key={name} value={name}>{name}</option>)}
                  </Select>
                </Field>
                <p className="rounded-control bg-ink-50 p-3 text-label leading-6 text-ink-700">{recommendation.evidenceText}</p>
                <Field label="建议训练目标">
                  <Input value={recommendation.goal} maxLength={300} onChange={(event) =>
                    setEdited({ learnerId, value: { ...recommendation, goal: event.target.value } })} />
                </Field>
                <Field label="建议场景布置">
                  <Textarea value={recommendation.layout} maxLength={600} onChange={(event) =>
                    setEdited({ learnerId, value: { ...recommendation, layout: event.target.value } })} />
                </Field>
              </div>
            ) : initialized ? (
              <Alert title={profile ? '需要核对近期观察' : '近一个月暂无可用的能力画像'}
                description={profile ? '读取有效观察后，可以确认训练目标和场景布置。' : '完成一次采集分析后可再试，也可以按训练目标生成。'} />
            ) : null)}
            {source === 'profile' && learnerReady && profile && (
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void refreshObservations()}>更新近期观察</Button>
            )}
            {source === 'goal' && learnerReady && (
              creatingGoal ? (
                <div className="space-y-4 rounded-xl border border-line p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-medium text-ink-800">新建训练目标</h3>
                    <Button type="button" variant="ghost" size="sm" onClick={() => {
                      setCreatingGoal(false)
                      resetFeedback()
                    }}>取消新建</Button>
                  </div>
                  <TrainingGoalFields value={goalForm} onChange={setGoalForm} />
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end gap-2">
                    {goalOptions.length > 0 ? (
                      <div className="min-w-52 flex-1">
                        <Field label="训练目标" required>
                          <Select value={selectedGoal?.id ?? ''} onChange={(event) => {
                            setGoalId(event.target.value)
                            resetFeedback()
                          }}>
                            <option value="">选择已有目标</option>
                            {goalOptions.map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
                          </Select>
                        </Field>
                      </div>
                    ) : <p className="flex-1 self-center text-sm text-ink-500">该学员暂无可选目标</p>}
                    <Button type="button" variant="outline" onClick={() => {
                      setCreatingGoal(true)
                      resetFeedback()
                    }}>新建目标</Button>
                  </div>
                  {selectedGoal && (
                    <div className="border-t border-line pt-4">
                      <GoalSourceContent {...selectedGoal} />
                    </div>
                  )}
                </div>
              )
            )}
          </SectionCard>
        </fieldset>
        {error && <Alert tone="danger" title="操作未完成" description={error} />}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
          <Link to="/scripts" className="mr-auto text-sm text-ink-500 hover:text-brand-700">返回</Link>
          <Button type="submit" disabled={!canGenerate || pending} loading={pending}>
            {pending ? '处理中…' : source === 'profile' ? '确认推荐并生成场景描述' : creatingGoal ? '保存并生成场景描述' : retry ? '重试生成' : '生成场景描述'}
          </Button>
        </div>
      </form>
    </div>
  )
}
