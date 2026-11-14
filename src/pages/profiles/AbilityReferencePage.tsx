import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, ClipboardCheck, Timer, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ProgressBar,
  SectionCard,
  Select,
} from '@/components/ui'
import { PSYCH_LEVEL_META, PSYCH_MODE_META, type PsychTestMode } from '@/lib/psychTest'
import { latestPsychTestResult } from '@/lib/psychTestStore'
import { formatDate } from '@/lib/utils'

const testModes: { mode: PsychTestMode; icon: LucideIcon }[] = [
  { mode: 'quick', icon: Timer },
  { mode: 'full', icon: ClipboardCheck },
]

export default function AbilityReferencePage() {
  const { learners } = useAppData()
  const [searchParams, setSearchParams] = useSearchParams()
  const learnerParam = searchParams.get('learner') ?? ''
  const learner = learners.find((item) => item.id === learnerParam) ?? learners[0]
  const learnerId = learner?.id ?? ''
  const latestTest = useMemo(() => latestPsychTestResult(learnerId), [learnerId])
  const latestTestFocus = latestTest
    ? [...latestTest.domains]
        .sort((a, b) => b.percent - a.percent)
        .slice(0, 2)
        .map((domain) => domain.shortName)
        .join('、')
    : ''

  const changeLearner = (value: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('learner', value)
    setSearchParams(next, { replace: true })
  }

  const header = (
    <PageHeader
      title="测试题参考评分"
      breadcrumbs={[{ label: '能力画像', to: '/profiles' }, { label: '测试题参考评分' }]}
    />
  )

  if (!learners.length) {
    return (
      <div className="animate-fade-up mx-auto w-full max-w-page">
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
      <div className="animate-fade-up mx-auto w-full max-w-page">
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
    <div className="animate-fade-up mx-auto w-full max-w-page">
      {header}

      <Card className="mb-5 flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
        <label htmlFor="psych-test-learner" className="text-caption font-medium text-ink-600">
          学员
        </label>
        <Select
          id="psych-test-learner"
          value={learnerId}
          onChange={(event) => changeLearner(event.target.value)}
          className="w-full sm:w-64"
        >
          {learners.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.code}
            </option>
          ))}
        </Select>
      </Card>

      <SectionCard
        title="测试版本"
        contentClassName="p-4 sm:p-5"
      >
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            {testModes.map(({ mode, icon: Icon }) => {
              const meta = PSYCH_MODE_META[mode]
              const count = mode === 'quick' ? 20 : 80
              return (
                <div
                  key={mode}
                  className={`flex flex-col gap-4 rounded-card border border-line bg-warm/60 p-5 sm:flex-row sm:items-center lg:col-start-1 ${
                    mode === 'quick' ? 'lg:row-start-1' : 'lg:row-start-2'
                  }`}
                >
                  <div className="sm:w-44">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-tile bg-brand-50 text-brand-700">
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-label font-semibold text-ink-900">{meta.label}</p>
                        <p className="mt-0.5 text-caption text-ink-400">
                          {meta.minutes} · {count} 题
                        </p>
                      </div>
                    </div>
                    <Badge
                      className="mt-2"
                      tone={mode === 'full' ? 'brand' : 'neutral'}
                    >
                      {meta.testerHint}
                    </Badge>
                  </div>

                  <div className="flex flex-1 items-center justify-center">
                    <span className="tnum text-5xl font-semibold leading-none text-brand-700">
                      {count}
                    </span>
                    <span className="ml-2 text-caption text-ink-400">题</span>
                  </div>

                  <div className="sm:w-32">
                    <Link
                      to={`/profiles/reference/test?mode=${mode}&learner=${learnerId}&stage=intro`}
                      className="block"
                    >
                      <Button className="w-full" iconRight={<ArrowRight />}>
                        开始答题
                      </Button>
                    </Link>
                  </div>
                </div>
              )
            })}

          <div className="flex flex-col gap-3 lg:col-start-2 lg:row-span-2">
          {latestTest ? (
            <div className="flex flex-1 flex-col rounded-card border border-line bg-warm/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-label font-semibold text-ink-900">最近一次</p>
                <Badge tone={PSYCH_LEVEL_META[latestTest.level].tone}>
                  {PSYCH_LEVEL_META[latestTest.level].label}
                </Badge>
              </div>
              <div className="flex flex-1 flex-col justify-center py-4">
                <div className="flex items-baseline gap-1">
                  <span className="tnum text-5xl font-semibold leading-none text-ink-900">
                    {latestTest.totalPercent}
                  </span>
                  <span className="text-caption text-ink-400">/100</span>
                </div>
                <p className="mt-1 text-caption text-ink-400">关注指数</p>
                <ProgressBar
                  value={latestTest.totalPercent}
                  tone={PSYCH_LEVEL_META[latestTest.level].tone}
                  className="mt-3"
                />
                <p className="mt-3 text-caption text-ink-400">
                  {PSYCH_MODE_META[latestTest.mode].shortLabel} ·{' '}
                  {formatDate(latestTest.createdAt)}
                </p>
                <p className="mt-2 text-caption leading-5 text-ink-500">
                  重点关注：{latestTestFocus}
                </p>
              </div>
              <Link
                to={`/profiles/reference/test?learner=${learnerId}&mode=${latestTest.mode}&view=latest`}
              >
                <Button variant="outline" className="w-full">
                  查看结果
                </Button>
              </Link>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-card border border-dashed border-line bg-warm/30 px-6 py-10 text-center">
              <span className="flex size-10 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                <ClipboardCheck className="size-4" />
              </span>
              <p className="mt-3 text-label font-medium text-ink-700">暂无测试结果</p>
              <p className="mt-1 text-caption text-ink-400">完成任一版本后显示在这里</p>
            </div>
          )}
          </div>
        </div>
      </SectionCard>
    </div>
  )
}
