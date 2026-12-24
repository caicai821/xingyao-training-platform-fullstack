import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ClipboardCheck, RefreshCw } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  ProgressBar,
  Spinner,
} from '@/components/ui'
import { errorMessage } from '@/hooks/useAsyncAction'
import {
  PSYCH_LEVEL_META,
  PSYCH_MODE_META,
  type PsychTestResult,
} from '@/lib/psychTest'
import type { QuestionnaireSyncResult } from '@/services/contracts'
import { AnalysisEmptyState } from './AnalysisEmptyState'
import { formatDateTime } from '@/lib/utils'

export function QuestionnaireResultPanel({
  learnerId,
  results,
  syncedResultIds,
  activeEvidenceCount,
  onSync,
}: {
  learnerId: string
  results: PsychTestResult[]
  syncedResultIds: Set<string>
  activeEvidenceCount: number
  onSync: (result: PsychTestResult) => Promise<QuestionnaireSyncResult>
}) {
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [localSyncedIds, setLocalSyncedIds] = useState<string[]>([])
  const [error, setError] = useState('')

  if (results.length === 0) {
    return (
      <AnalysisEmptyState
        kind="questionnaire"
        icon={<ClipboardCheck />}
        title="暂无测试题参考评分"
        description={
          activeEvidenceCount > 0
            ? `已有 ${activeEvidenceCount} 条问卷证据计入十二维融合，可继续完成新测试。`
            : '完成快速版或完整版后，结果会自动写入证据并计入十二维能力画像。'
        }
        action={
          <Link to={`/profiles/reference?learner=${learnerId}`}>
            <Button variant="outline" iconRight={<ArrowRight />}>
              开始测试
            </Button>
          </Link>
        }
      />
    )
  }

  const latest = results[0]
  const latestMeta = PSYCH_LEVEL_META[latest.level]
  const latestMode = PSYCH_MODE_META[latest.mode]
  const focus = [...latest.domains]
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 2)
    .map((domain) => domain.shortName)
    .join('、')
  const isSynced = (result: PsychTestResult) =>
    syncedResultIds.has(result.id) || localSyncedIds.includes(result.id)
  const latestSynced = isSynced(latest)

  const sync = async (result: PsychTestResult) => {
    if (syncingId) return
    setSyncingId(result.id)
    setError('')
    try {
      const outcome = await onSync(result)
      if (outcome.profileWarning) {
        setError(outcome.profileWarning)
      } else {
        setLocalSyncedIds((previous) =>
          previous.includes(result.id) ? previous : [...previous, result.id],
        )
      }
    } catch (cause) {
      setError(errorMessage(cause, '同步失败，请稍后重试'))
    } finally {
      setSyncingId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="flex flex-col rounded-card border border-line bg-warm/60 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-label font-semibold text-ink-900">最近一次</p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={latestMeta.tone}>{latestMeta.label}</Badge>
              <Badge tone="neutral">{latestMode.shortLabel}</Badge>
            </div>
          </div>

          <div className="mt-4 flex items-baseline gap-1">
            <span className="tnum text-5xl font-semibold leading-none text-ink-900">
              {latest.totalPercent}
            </span>
            <span className="text-caption text-ink-400">/100 关注指数</span>
          </div>
          <ProgressBar
            value={latest.totalPercent}
            tone={latestMeta.tone}
            className="mt-3"
          />

          <p className="mt-3 text-caption leading-5 text-ink-500">
            重点关注：{focus} · {formatDateTime(latest.createdAt)}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {latestSynced ? (
              <Badge tone="success" dot>
                已计入十二维画像
              </Badge>
            ) : (
              <>
                <Badge tone="warning">尚未计入画像</Badge>
                <Button
                  size="sm"
                  variant="outline"
                  icon={<RefreshCw />}
                  loading={syncingId === latest.id}
                  disabled={Boolean(syncingId)}
                  onClick={() => void sync(latest)}
                >
                  同步到画像
                </Button>
              </>
            )}
            <Link
              className="ml-auto"
              to={`/profiles/reference/test?learner=${learnerId}&mode=${latest.mode}&view=latest`}
            >
              <Button size="sm" variant="ghost" iconRight={<ArrowRight />}>
                查看完整结果
              </Button>
            </Link>
          </div>
        </div>

        <div className="rounded-card border border-line bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-label font-semibold text-ink-900">八维参考分</p>
            <span className="text-caption text-ink-400">1-5 分 · 5 为表现稳定</span>
          </div>
          <ul className="mt-3 space-y-2.5">
            {latest.domains.map((domain) => (
              <li key={domain.key}>
                <div className="flex items-center justify-between gap-3 text-caption">
                  <span className="min-w-0 truncate text-ink-600">{domain.shortName}</span>
                  <span className="tnum shrink-0 text-ink-500">
                    {domain.rating}/5
                    <span className="ml-2 text-ink-300">{domain.percent}</span>
                  </span>
                </div>
                <ProgressBar
                  value={domain.percent}
                  tone={PSYCH_LEVEL_META[domain.level].tone}
                  size="sm"
                  className="mt-1.5"
                />
              </li>
            ))}
          </ul>
        </div>
      </div>

      {results.length > 1 && (
        <div className="rounded-card border border-line bg-white p-4 sm:p-5">
          <p className="text-label font-semibold text-ink-900">历史结果</p>
          <ul className="mt-2 divide-y divide-line/70">
            {results.slice(1, 5).map((result) => {
              const meta = PSYCH_LEVEL_META[result.level]
              return (
                <li
                  key={result.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <span className="flex min-w-0 flex-wrap items-center gap-2 text-caption text-ink-500">
                    <span className="tnum font-medium text-ink-700">
                      {result.totalPercent}
                    </span>
                    <span>{PSYCH_MODE_META[result.mode].shortLabel}</span>
                    <span className="text-ink-300">·</span>
                    <span>{formatDateTime(result.createdAt)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {isSynced(result) ? (
                      <Badge tone="success">已计入</Badge>
                    ) : (
                      <Badge tone="neutral">未计入</Badge>
                    )}
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {syncingId && (
        <Spinner label="正在把测试结果计入十二维能力画像…" />
      )}
      {error && (
        <Alert
          tone="warning"
          title="画像同步未完成"
          description={error}
          action={
            <Button
              size="sm"
              variant="outline"
              icon={<RefreshCw />}
              loading={Boolean(syncingId)}
              onClick={() => void sync(latest)}
            >
              重试同步
            </Button>
          }
        />
      )}
    </div>
  )
}
