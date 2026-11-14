import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  ChevronDown,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react'
import { Alert, Badge, Button, Card, ProgressBar, SectionCard } from '@/components/ui'
import {
  PSYCH_LEVEL_META,
  PSYCH_MODE_META,
  PSYCH_OPTIONS,
  questionsForMode,
  type PsychTestResult,
} from '@/lib/psychTest'
import { cn, formatDateTime } from '@/lib/utils'

const RING_COLORS: Record<PsychTestResult['level'], string> = {
  low: 'var(--color-success-500)',
  mild: 'var(--color-brand-500)',
  notable: 'var(--color-warning-500)',
  high: 'var(--color-danger-500)',
}

export function PsychTestResultView({
  result,
  saving,
  syncState = 'idle',
  syncError = '',
  onSave,
  onRetake,
  onRetrySync,
}: {
  result: PsychTestResult
  saving: boolean
  /** 结果 → 十二维画像的同步状态 */
  syncState?: 'idle' | 'syncing' | 'synced' | 'error'
  syncError?: string
  onSave: () => void
  onRetake: () => void
  onRetrySync?: () => void
}) {
  const levelMeta = PSYCH_LEVEL_META[result.level]
  const modeMeta = PSYCH_MODE_META[result.mode]
  const saved = Boolean(result.savedAssessmentId)
  const ringColor = RING_COLORS[result.level]
  const questions = questionsForMode(result.mode)
  const questionMap = new Map(questions.map((question) => [question.id, question]))
  const focusTitle = result.level === 'low' ? '继续巩固的方向' : '本次重点关注'

  return (
    <div className="space-y-5">
      <Card className="p-5 sm:p-7">
        <div className="grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-10">
          <div className="flex flex-col items-center gap-2">
            <div
              role="img"
              aria-label={`关注指数 ${result.totalPercent} 分，共 100 分`}
              className="relative flex size-36 items-center justify-center rounded-full"
              style={{
                background: `conic-gradient(${ringColor} ${result.totalPercent}%, var(--color-ink-100) 0)`,
              }}
            >
              <div className="flex size-[8.25rem] flex-col items-center justify-center rounded-full bg-surface shadow-[inset_0_0_0_1px_rgba(23,32,43,0.04)]">
                <span className="tnum text-[2.4rem] font-semibold leading-none text-ink-900">
                  {result.totalPercent}
                </span>
                <span className="mt-1 text-[11px] text-ink-400">关注指数 / 100</span>
              </div>
            </div>
            <p className="tnum text-caption text-ink-400">
              总得分 {result.totalRaw} / {result.totalMax}
            </p>
          </div>

          <div className="min-w-0 text-center lg:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 lg:justify-start">
              <Badge tone={levelMeta.tone} dot>
                {levelMeta.label}
              </Badge>
              <Badge tone="neutral">
                {modeMeta.shortLabel} · {questions.length} 题
              </Badge>
              <span className="text-caption text-ink-400">
                {result.learnerName} · {formatDateTime(result.createdAt)}
              </span>
            </div>
            <h2 className="mt-3 text-lg font-semibold text-ink-900 sm:text-xl">
              {result.summary.headline}
            </h2>
            <p className="mt-2 max-w-4xl text-label leading-6 text-ink-600">
              {result.summary.overall}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2 lg:justify-start">
              <Button
                icon={saved ? <CheckCircle2 /> : <Save />}
                loading={saving}
                disabled={saved}
                onClick={onSave}
              >
                {saved ? '已保存到参考评分' : '保存到学员参考评分'}
              </Button>
              <Button variant="outline" icon={<RotateCcw />} onClick={onRetake}>
                再测一次
              </Button>
              <Link to={`/profiles/${result.learnerId}`}>
                <Button variant="outline" icon={<Sparkles />}>
                  查看能力画像
                </Button>
              </Link>
            </div>
            {syncState === 'syncing' && (
              <p className="mt-3 inline-flex items-center gap-1.5 text-caption text-ink-400">
                <Loader2 className="size-3.5 animate-spin" />
                正在计入十二维能力画像…
              </p>
            )}
            {syncState === 'synced' && (
              <p className="mt-3 flex justify-center lg:justify-start">
                <Badge tone="success" dot>
                  已计入十二维能力画像
                </Badge>
              </p>
            )}
            {syncState === 'error' && (
              <Alert
                tone="warning"
                title="画像同步未完成"
                description={syncError || '结果已保存在本机，可稍后重试同步。'}
                action={
                  onRetrySync ? (
                    <Button size="sm" variant="outline" icon={<RefreshCw />} onClick={onRetrySync}>
                      重试同步
                    </Button>
                  ) : undefined
                }
                className="mt-3 text-left"
              />
            )}
          </div>
        </div>
      </Card>

      <SectionCard title="八维关注指数" contentClassName="p-4 sm:p-5">
        <ul className="space-y-4">
          {result.domains.map((domain) => {
            const meta = PSYCH_LEVEL_META[domain.level]
            return (
              <li key={domain.key}>
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-label font-medium text-ink-800">
                    {domain.name}
                  </span>
                  <span className="flex shrink-0 items-center gap-3 text-caption">
                    <span className="text-ink-400">{meta.label}</span>
                    <span className="tnum w-8 text-right font-medium text-ink-700">
                      {domain.percent}
                    </span>
                  </span>
                </div>
                <ProgressBar
                  value={domain.percent}
                  tone={meta.tone}
                  className="mt-2"
                />
              </li>
            )
          })}
        </ul>
      </SectionCard>

      <SectionCard title={focusTitle} contentClassName="space-y-3 p-4 sm:p-5">
        {result.summary.focus.map((item, index) => {
          const meta = PSYCH_LEVEL_META[item.level]
          return (
            <div key={item.key} className="rounded-tile border border-line bg-warm/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="tnum text-[11px] font-medium text-ink-300">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="text-label font-medium text-ink-800">{item.title}</span>
                </div>
                <Badge tone={meta.tone}>{meta.label}</Badge>
              </div>
              <p className="mt-2 text-caption leading-6 text-ink-500">{item.text}</p>
            </div>
          )
        })}
      </SectionCard>

      <SectionCard title="训练建议" contentClassName="space-y-3 p-4 sm:p-5">
        <ul className="space-y-2.5">
          {result.summary.actions.map((action) => (
            <li
              key={action}
              className="flex items-start gap-2 text-caption leading-5 text-ink-600"
            >
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-brand-500" />
              <span className="min-w-0">{action}</span>
            </li>
          ))}
        </ul>
        {result.summary.safetyNote && (
          <Alert
            tone="danger"
            title="需要优先处理的安全信号"
            description={result.summary.safetyNote}
          />
        )}
        {result.summary.combination && (
          <Alert
            tone="info"
            title="需要留意的联动"
            description={result.summary.combination}
          />
        )}
        <Alert tone="success" title="相对优势" description={result.summary.strengths} />
        <p className="border-t border-line pt-3 text-[11px] leading-4 text-ink-400">
          仅作训练参考。
        </p>
      </SectionCard>

      <SectionCard title="答题明细" contentClassName="p-0">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-label font-medium text-ink-700 transition-colors hover:bg-warm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-600/15 sm:px-5 [&::-webkit-details-marker]:hidden">
            <span>展开逐题计分（{questions.length} 题）</span>
            <ChevronDown className="size-4 text-ink-400 transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-line px-4 pb-4 sm:px-5">
            {result.domains.map((domain) => {
              const domainAnswers = result.answers.filter(
                (answer) => questionMap.get(answer.questionId)?.domain === domain.key,
              )
              return (
                <div key={domain.key} className="pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-caption font-medium text-ink-700">{domain.name}</p>
                    <p className="tnum text-caption text-ink-400">
                      {domain.raw}/{domain.max} 分
                    </p>
                  </div>
                  <ul className="mt-1.5">
                    {domainAnswers.map((answer) => {
                      const question = questionMap.get(answer.questionId)
                      if (!question) return null
                      return (
                        <li
                          key={answer.questionId}
                          className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-line/60 py-2 last:border-0"
                        >
                          <span className="min-w-0 flex-1 text-caption leading-5 text-ink-600">
                            <span className="tnum mr-1.5 text-ink-300">
                              {String(question.index).padStart(2, '0')}
                            </span>
                            {question.text}
                          </span>
                          <span className="flex shrink-0 items-center gap-2 text-caption">
                            <span className="text-ink-400">
                              {PSYCH_OPTIONS[answer.optionIndex]?.label ?? '—'}
                            </span>
                            <span
                              className={cn(
                                'tnum rounded px-1.5 py-0.5 text-[11px]',
                                answer.score >= 2
                                  ? 'bg-warning-50 text-warning-600'
                                  : 'bg-ink-100 text-ink-500',
                              )}
                            >
                              {answer.score} 分
                              {question.reverse && ' · 反向'}
                            </span>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </div>
        </details>
      </SectionCard>
    </div>
  )
}
