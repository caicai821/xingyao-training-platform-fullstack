import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Activity, ArrowRight, BrainCircuit, FileText, Plus, RefreshCw } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { Badge, Button, EmptyState, SectionCard } from '@/components/ui'
import { cn } from '@/lib/utils'
import {
  type FnirsReportContent,
  type NeuroModality,
  type NeuroRecord,
} from '@/types'
import { neuroNewHref, neuroRecordHref } from '@/lib/neuroRoutes'
import { NeuroGradeBadge } from './NeuroGradeBadge'

function reportLink(learnerId: string, record: NeuroRecord) {
  return neuroRecordHref(learnerId, record.id, record.modality)
}

function newRecordLink(learnerId: string, modality: NeuroModality) {
  return neuroNewHref(learnerId, modality)
}

function NeuroRecordEmpty({
  modality,
  onCreate,
}: {
  modality: NeuroModality
  onCreate: () => void
}) {
  const isFnirs = modality === 'fnirs'
  const Icon = isFnirs ? BrainCircuit : Activity

  return (
    <div className="flex flex-1 flex-col justify-center">
      <div className="flex min-h-[200px] flex-col items-center justify-center rounded-tile border border-dashed border-line bg-ink-50/30 px-5 py-7 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-white text-ink-400 shadow-xs">
          <Icon className="size-5" />
        </span>
        <p className="mt-3 text-label font-semibold text-ink-700">
          {isFnirs ? '暂无近红外神经功能评估记录' : '暂无脑机接口训练记录'}
        </p>
        <Button variant="outline" size="sm" className="mt-4" icon={<Plus />} onClick={onCreate}>
          {isFnirs ? '录入近红外报告' : '录入训练记录'}
        </Button>
      </div>
    </div>
  )
}

function NeuroRecordDetails({
  learnerId,
  learnerName,
  modality,
  records,
}: {
  learnerId: string
  learnerName: string
  modality: NeuroModality
  records: NeuroRecord[]
}) {
  const latest = records[0]
  const history = records.slice(1)
  const isFnirs = modality === 'fnirs'
  const fnirs = isFnirs && latest.content.kind === 'fnirs' ? latest.content as FnirsReportContent : undefined
  const evaluation = fnirs?.evaluation.items.filter((item) => item.label.trim()).slice(0, 5) ?? []
  const bciMetrics = !isFnirs && latest.content.kind === 'bci'
    ? latest.content.metrics.filter((item) => item.name.trim()).slice(0, 3)
    : []

  return (
    <div className="flex flex-1 flex-col justify-center gap-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-label font-semibold leading-5 text-ink-900">{latest.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-ink-500">
            <span className="tnum">{latest.reportDate}</span>
            <span className="text-ink-300" aria-hidden="true">·</span>
            <span>{latest.institutionName || '未填写机构'}</span>
            {latest.revision > 1 && (
              <>
                <span className="text-ink-300" aria-hidden="true">·</span>
                <span>已更正 {latest.revision - 1} 次</span>
              </>
            )}
          </div>
        </div>
        <Badge tone="success" dot>已生效</Badge>
      </div>

      {latest.summary && (
        <p className="text-caption leading-6 text-ink-700">{latest.summary}</p>
      )}

      {isFnirs && evaluation.length > 0 && (
        <div className="space-y-1.5">
          {evaluation.map((item, index) => (
            <div key={`${item.findingKey || item.label}-${index}`} className="flex items-center justify-between gap-3 text-caption">
              <span className="min-w-0 truncate text-ink-600">{item.label}</span>
              <NeuroGradeBadge grade={item.grade} className="shrink-0" />
            </div>
          ))}
          {(fnirs?.evaluation.items.length ?? 0) > 5 && (
            <p className="text-caption text-ink-400">另有 {fnirs!.evaluation.items.length - 5} 项评估记录</p>
          )}
        </div>
      )}

      {!isFnirs && bciMetrics.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-1.5">
          {bciMetrics.map((metric, index) => (
            <div key={`${metric.name}-${index}`} className="min-w-0 rounded-tile border border-line bg-ink-50/50 px-2.5 py-2">
              <p className="truncate text-[11px] leading-4 text-ink-400">{metric.name}</p>
              <p className="tnum mt-0.5 truncate text-label font-semibold text-ink-900">
                {metric.value || '—'}{metric.unit ? <span className="ml-0.5 text-caption font-normal text-ink-500">{metric.unit}</span> : null}
              </p>
            </div>
          ))}
        </div>
      )}

      {history.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-3 text-caption">
          <span className="text-ink-400">历史记录</span>
          {history.slice(0, 4).map((record) => (
            <Link
              key={record.id}
              to={reportLink(learnerId, record)}
              className="rounded-md bg-ink-100 px-2 py-1 text-ink-600 transition hover:bg-brand-50 hover:text-brand-700"
            >
              {record.reportDate}
            </Link>
          ))}
          {history.length > 4 && <span className="text-ink-400">等 {history.length} 份</span>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Link to={reportLink(learnerId, latest)}>
          <Button size="sm" iconRight={<ArrowRight />}>
            {isFnirs ? '查看评估与训练方案' : '查看训练记录'}
          </Button>
        </Link>
        <Link to={newRecordLink(learnerId, modality)}>
          <Button variant="outline" size="sm" icon={<Plus />}>
            录入新报告
          </Button>
        </Link>
      </div>
      <p className="sr-only">记录归属于学员 {learnerName}</p>
    </div>
  )
}

function LoadingBody() {
  return (
    <div className="flex flex-1 flex-col justify-center" aria-label="正在加载神经评估记录">
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <div className="size-9 shrink-0 rounded-control bg-ink-100" />
          <div className="space-y-2">
            <div className="h-2.5 w-20 rounded bg-ink-100" />
            <div className="h-3.5 w-48 rounded bg-ink-100" />
          </div>
        </div>
        <div className="h-3 w-40 rounded bg-ink-100" />
        <div className="h-3 w-full rounded bg-ink-100" />
        <div className="h-3 w-3/4 rounded bg-ink-100" />
      </div>
    </div>
  )
}

function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <EmptyState
      compact
      icon={<FileText />}
      title="神经评估记录加载失败"
      description={error}
      className="flex-1"
      action={
        <Button variant="outline" size="sm" icon={<RefreshCw />} onClick={onRetry}>
          重新加载
        </Button>
      }
    />
  )
}

export function NeuroProfileSection({
  learnerId,
  learnerName,
  className,
}: {
  learnerId: string
  learnerName: string
  className?: string
}) {
  const { services } = useAppData()
  const navigate = useNavigate()
  const [state, setState] = useState<{
    learnerId: string
    records?: NeuroRecord[]
    error?: string
  }>({ learnerId })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setState({ learnerId })
    void services.neuro.listByLearner(learnerId)
      .then((records) => {
        if (alive) setState({ learnerId, records: records.filter((record) => record.status === 'active') })
      })
      .catch((cause) => {
        if (alive) setState({ learnerId, error: errorMessage(cause) })
      })
    return () => { alive = false }
  }, [learnerId, services, tick])

  const loading = state.learnerId !== learnerId || (!state.records && !state.error)
  const records = state.records ?? []
  const fnirs = records.filter((record) => record.modality === 'fnirs')
  const bci = records.filter((record) => record.modality === 'bci')

  const handleCreate = (modality: NeuroModality) => {
    navigate(newRecordLink(learnerId, modality))
  }
  const handleRetry = () => setTick((value) => value + 1)

  const renderBody = (modality: NeuroModality, items: NeuroRecord[]) => {
    if (state.error) return <LoadError error={state.error} onRetry={handleRetry} />
    if (loading) return <LoadingBody />
    if (!items.length) return <NeuroRecordEmpty modality={modality} onCreate={() => handleCreate(modality)} />
    return (
      <NeuroRecordDetails
        learnerId={learnerId}
        learnerName={learnerName}
        modality={modality}
        records={items}
      />
    )
  }

  return (
    <div className={cn('grid min-w-0 gap-5', className)}>
      <SectionCard
        title="近红外神经功能评估"
        icon={<BrainCircuit />}
        className="flex min-w-0 flex-col"
        actions={
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw />}
            onClick={handleRetry}
            disabled={loading}
          >
            刷新
          </Button>
        }
        contentClassName="flex flex-1 flex-col p-4 sm:p-5"
      >
        {renderBody('fnirs', fnirs)}
      </SectionCard>

      <SectionCard
        title="脑机接口训练"
        icon={<Activity />}
        className="flex min-w-0 flex-col"
        contentClassName="flex flex-1 flex-col p-4 sm:p-5"
      >
        {renderBody('bci', bci)}
      </SectionCard>
    </div>
  )
}
