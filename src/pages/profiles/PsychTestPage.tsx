import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Users } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button, Card, EmptyState, IconButton, Modal, ProgressBar } from '@/components/ui'
import { PsychTestResultView } from '@/components/domain/PsychTestResult'
import {
  PSYCH_MODE_META,
  PSYCH_OPTIONS,
  questionsForMode,
  resultNote,
  scorePsychTest,
  scoresFromResult,
  type PsychTestMode,
  type PsychTestResult,
} from '@/lib/psychTest'
import { latestPsychTestResult, savePsychTestResult } from '@/lib/psychTestStore'
import loginFamily from '@/assets/login-family.webp'
import { cn } from '@/lib/utils'
import type { Learner } from '@/types'

export default function PsychTestPage() {
  const [searchParams] = useSearchParams()
  const { learners } = useAppData()
  const mode: PsychTestMode = searchParams.get('mode') === 'full' ? 'full' : 'quick'
  const learnerParam = searchParams.get('learner') ?? ''
  const learner = learners.find((item) => item.id === learnerParam) ?? learners[0]
  const viewLatest = searchParams.get('view') === 'latest'

  const header = (
    <PageHeader
      title="测试题参考评分"
      breadcrumbs={[{ label: '能力画像', to: '/profiles' }, { label: '测试题参考评分' }]}
    />
  )

  if (!learners.length) {
    return (
      <div className="animate-fade-up w-full">
        {header}
        <Card>
          <EmptyState
            icon={<Users />}
            title="暂无学员档案"
            description="先建立学员档案，再开始测试。"
            action={
              <Link to="/learners/new">
                <Button variant="outline">新建学员档案</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  if (!learner) {
    return (
      <div className="animate-fade-up w-full">
        {header}
        <Card>
          <EmptyState
            icon={<Users />}
            title="未找到该学员"
            description="请返回并重新选择学员。"
            action={
              <Link to="/profiles/reference">
                <Button variant="outline">返回</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  return (
    <PsychTestFlow
      key={`${learner.id}-${mode}`}
      learner={learner}
      mode={mode}
      initialResult={viewLatest ? latestPsychTestResult(learner.id, mode) ?? null : null}
    />
  )
}

function PsychTestFlow({
  learner,
  mode,
  initialResult,
}: {
  learner: Learner
  mode: PsychTestMode
  initialResult: PsychTestResult | null
}) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { services, refreshAll } = useAppData()
  const { toast } = useToast()
  const modeMeta = PSYCH_MODE_META[mode]
  const questions = useMemo(() => questionsForMode(mode), [mode])
  const backHref = `/profiles/reference?learner=${learner.id}`
  const viewLatest = searchParams.get('view') === 'latest'
  const stage = searchParams.get('stage')

  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  const [result, setResult] = useState<PsychTestResult | null>(initialResult)
  const [saving, setSaving] = useState(false)
  const [exitOpen, setExitOpen] = useState(false)
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle')
  const [syncError, setSyncError] = useState('')

  const question = questions[index]
  const answeredCount = questions.filter((item) => answers[item.id] !== undefined).length
  const selected = question ? answers[question.id] : undefined
  const isLast = index === questions.length - 1

  const updateQuery = (patch: { stage?: string | null; view?: 'latest' | null }) => {
    const next = new URLSearchParams(searchParams)
    if ('stage' in patch) {
      if (patch.stage) next.set('stage', patch.stage)
      else next.delete('stage')
    }
    if ('view' in patch) {
      if (patch.view) next.set('view', patch.view)
      else next.delete('view')
    }
    setSearchParams(next, { replace: true })
  }

  const startTest = () => {
    setAnswers({})
    setIndex(0)
    setError('')
    setResult(null)
    setSyncState('idle')
    setSyncError('')
    updateQuery({ stage: 'answer', view: null })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const select = (optionIndex: number) => {
    if (!question) return
    setAnswers((previous) => ({ ...previous, [question.id]: optionIndex }))
    setError('')
  }

  const goPrev = () => {
    setError('')
    setIndex((value) => Math.max(0, value - 1))
  }

  /** 把本次结果写成问卷证据并触发十二维画像重算。 */
  const syncToProfile = async (next: PsychTestResult) => {
    setSyncState('syncing')
    setSyncError('')
    try {
      const outcome = await services.evidence.submitQuestionnaire({
        learnerId: next.learnerId,
        resultId: next.id,
        mode: next.mode,
        createdAt: next.createdAt,
        totalPercent: next.totalPercent,
        dimensions: next.domains.map((domain) => ({
          key: domain.key,
          percent: domain.percent,
          rating: domain.rating,
        })),
      })
      if (outcome.profileWarning) {
        setSyncState('error')
        setSyncError(outcome.profileWarning)
        return
      }
      await refreshAll(true)
      setSyncState('synced')
    } catch (cause) {
      setSyncState('error')
      setSyncError(
        errorMessage(cause, '结果已保存在本机，但未能同步到十二维能力画像'),
      )
    }
  }

  const submit = () => {
    const missingIndex = questions.findIndex((item) => answers[item.id] === undefined)
    if (missingIndex >= 0) {
      setIndex(missingIndex)
      setError('还有题目未作答，请完成全部题目后再提交。')
      return
    }
    try {
      const next = scorePsychTest({
        learnerId: learner.id,
        learnerName: learner.name,
        mode,
        answers,
      })
      savePsychTestResult(next)
      setResult(next)
      setError('')
      setSyncState('idle')
      setSyncError('')
      updateQuery({ view: 'latest', stage: null })
      window.scrollTo({ top: 0, behavior: 'smooth' })
      void syncToProfile(next)
    } catch (cause) {
      setError(errorMessage(cause, '计分未完成，请检查作答后重试'))
    }
  }

  const goNext = () => {
    if (!question) return
    if (selected === undefined) {
      setError('请先选择一个选项，再进入下一题。')
      return
    }
    if (isLast) {
      submit()
      return
    }
    setError('')
    setIndex((value) => Math.min(questions.length - 1, value + 1))
  }

  useEffect(() => {
    if (stage !== 'answer' || result || index === 0) return
    if (window.matchMedia('(min-width: 1024px)').matches) return
    document
      .getElementById('psych-question')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [index, result, stage])

  // 键盘处理走最新闭包 ref：监听器只在答题阶段挂载一次，不再每 render 拆装
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    keyHandlerRef.current = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (/^[1-4]$/.test(event.key)) {
        event.preventDefault()
        select(Number(event.key) - 1)
        return
      }
      if (event.key === 'Enter') {
        if (target?.closest('button, a, summary')) return
        event.preventDefault()
        goNext()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goPrev()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        goNext()
      }
    }
  })

  useEffect(() => {
    if (stage !== 'answer' || result || exitOpen) return
    const onKeyDown = (event: KeyboardEvent) => keyHandlerRef.current(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stage, result, exitOpen])

  const requestExit = () => {
    if (answeredCount === 0) {
      navigate(backHref)
      return
    }
    setExitOpen(true)
  }

  const retake = () => {
    setAnswers({})
    setIndex(0)
    setError('')
    setResult(null)
    setSyncState('idle')
    setSyncError('')
    updateQuery({ stage: 'intro', view: null })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const save = async () => {
    if (!result || saving || result.savedAssessmentId) return
    setSaving(true)
    try {
      const assessment = await services.assessments.save({
        learnerId: result.learnerId,
        scores: scoresFromResult(result),
        generalNotes: resultNote(result),
        author: '心理与能力参考问卷',
      })
      const next = { ...result, savedAssessmentId: assessment.id }
      setResult(next)
      savePsychTestResult(next)
      await refreshAll(true)
      toast({
        title: '已保存到参考评分',
        description: '可在学员档案的评估记录中查看。',
      })
    } catch (cause) {
      toast({ tone: 'error', title: '保存失败', description: errorMessage(cause) })
    } finally {
      setSaving(false)
    }
  }

  if (result && (viewLatest || stage === 'answer')) {
    return (
      <div className="animate-fade-up w-full">
        <PageHeader
          title="测试结果"
          breadcrumbs={[
            { label: '能力画像', to: '/profiles' },
            { label: '测试题参考评分', to: backHref },
            { label: '测试结果' },
          ]}
          actions={
            <Button variant="outline" icon={<ArrowLeft />} onClick={() => navigate(backHref)}>
              返回测试入口
            </Button>
          }
        />
        <PsychTestResultView
          result={result}
          saving={saving}
          syncState={syncState}
          syncError={syncError}
          onSave={() => void save()}
          onRetake={retake}
          onRetrySync={() => void syncToProfile(result)}
        />
      </div>
    )
  }

  if (stage === 'answer') {
    if (!question) return null
    return (
      <div className="animate-fade-up w-full">
        <h1 className="sr-only">心理与能力参考问卷</h1>
        <Card
          id="psych-question"
          className="flex min-h-[calc(100svh-7.5rem)] scroll-mt-20 flex-col overflow-hidden"
        >
          <div className="border-b border-line px-4 py-3 sm:px-7">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <IconButton label="退出答题" size="sm" onClick={requestExit}>
                  <ArrowLeft />
                </IconButton>
                <span className="truncate text-caption text-ink-500">
                  {learner.name} · {modeMeta.shortLabel}
                </span>
              </div>
              <span className="tnum shrink-0 text-caption text-ink-500">
                第 {index + 1} / {questions.length} 题
              </span>
            </div>
            <ProgressBar
              value={(answeredCount / questions.length) * 100}
              size="sm"
              className="mt-2.5"
            />
          </div>

          <div className="flex flex-1 flex-col justify-center px-5 py-8 sm:px-10">
            <h2 className="mx-auto w-full max-w-4xl text-2xl font-semibold leading-9 text-ink-900 sm:text-3xl sm:leading-10">
              {question.text}
            </h2>

            <div
              role="radiogroup"
              aria-label="选择频率"
              className="mx-auto mt-8 grid w-full max-w-4xl gap-3"
            >
              {PSYCH_OPTIONS.map((option, optionIndex) => {
                const active = selected === optionIndex
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => select(optionIndex)}
                    className={cn(
                      'flex min-h-[88px] items-center gap-3 rounded-control border px-5 py-6 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-600/15',
                      active
                        ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-500/20'
                        : 'border-line-strong bg-white hover:border-brand-300 hover:bg-brand-50/30',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                        active
                          ? 'border-brand-600 bg-brand-600 text-white'
                          : 'border-line-strong bg-white text-transparent',
                      )}
                    >
                      <Check className="size-3" />
                    </span>
                    <span
                      className={cn(
                        'text-body font-medium',
                        active ? 'text-brand-800' : 'text-ink-700',
                      )}
                    >
                      {option.label}
                    </span>
                  </button>
                )
              })}
            </div>

            {error && (
              <p className="mx-auto mt-4 w-full max-w-4xl text-caption text-danger-500">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3.5 sm:px-7">
            <Button
              variant="outline"
              icon={<ArrowLeft />}
              disabled={index === 0}
              onClick={goPrev}
            >
              上一题
            </Button>
            <Button iconRight={<ArrowRight />} onClick={goNext}>
              {isLast ? '提交并查看结果' : '下一题'}
            </Button>
          </div>
        </Card>

        <Modal
          open={exitOpen}
          onClose={() => setExitOpen(false)}
          title="退出本次测试？"
          description="退出后本次作答不会保存。"
          size="sm"
          footer={
            <>
              <Button variant="outline" onClick={() => setExitOpen(false)}>
                继续作答
              </Button>
              <Button variant="danger" onClick={() => navigate(backHref)}>
                退出测试
              </Button>
            </>
          }
        >
          <p className="text-caption text-ink-500">已作答 {answeredCount} 题。</p>
        </Modal>
      </div>
    )
  }

  return (
    <div className="animate-fade-up flex min-h-[calc(100svh-7rem)] w-full flex-col">
      <PageHeader
        title="作答说明"
        breadcrumbs={[
          { label: '能力画像', to: '/profiles' },
          { label: '测试题参考评分', to: backHref },
          { label: '作答说明' },
        ]}
      />
      <Card className="flex flex-1 flex-col overflow-hidden md:flex-row">
        <div className="flex items-center justify-between gap-4 border-b border-line bg-warm/70 px-6 py-5 md:hidden">
          <div>
            <p className="text-caption text-ink-400">{modeMeta.shortLabel}</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="tnum text-5xl font-semibold leading-none text-brand-700">
                {questions.length}
              </span>
              <span className="text-caption text-ink-400">题</span>
            </div>
          </div>
          <div className="text-right">
            <p className="text-label font-medium text-ink-800">{learner.name}</p>
            <p className="mt-0.5 text-caption text-ink-400">{modeMeta.minutes}</p>
          </div>
        </div>

        <div className="relative hidden shrink-0 overflow-hidden bg-[#feeed9] md:block md:w-[48%]">
          <img
            src={loginFamily}
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-[center_42%] [filter:grayscale(0.35)_sepia(0.16)_saturate(0.85)]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-[#fbfaf7]/80 via-[#fbfaf7]/5 to-[#fbfaf7]/90"
          />
          <div className="relative flex h-full flex-col justify-between p-7 xl:p-8">
            <div>
              <p className="text-caption text-[#58626d]">{modeMeta.shortLabel}</p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="tnum text-6xl font-semibold leading-none text-[#1c3a57]">
                  {questions.length}
                </span>
                <span className="text-caption text-[#58626d]">题</span>
              </div>
            </div>
            <div>
              <p className="text-label font-medium text-[#343d47]">{learner.name}</p>
              <p className="mt-0.5 text-caption text-[#58626d]">{modeMeta.minutes}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-1 flex-col p-6 sm:p-8">
          <div className="flex flex-1 flex-col gap-3">
            {[
              '请根据学员近两周的真实表现作答。',
              '每题选择一个最符合的频率：从不、偶尔、经常、几乎总是。',
              '全部题目完成后立即计分，并自动同步更新十二维能力画像；答题过程中可以返回上一题修改。',
              `本次共 ${questions.length} 题，${modeMeta.minutes}。`,
            ].map((instruction, itemIndex) => (
              <div
                key={instruction}
                className="flex flex-1 items-center justify-center gap-4 rounded-tile border border-line bg-warm/40 px-4 py-3"
              >
                <span className="tnum shrink-0 text-[11px] font-medium text-ink-300">
                  {String(itemIndex + 1).padStart(2, '0')}
                </span>
                <p className="text-body leading-6 text-ink-600">{instruction}</p>
              </div>
            ))}
          </div>
          <Button className="mt-4 w-full" onClick={startTest}>
            确定
          </Button>
        </div>
      </Card>
    </div>
  )
}
