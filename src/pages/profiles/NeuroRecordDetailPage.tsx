import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Activity,
  ArrowLeft,
  BrainCircuit,
  CheckCircle2,
  FileText,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Skeleton,
} from '@/components/ui'
import { NeuroReportView } from '@/components/domain/neuro/NeuroReportView'
import {
  NEURO_MODULE_LABELS,
  neuroEditHref,
  neuroListHref,
  neuroRecordHref,
} from '@/lib/neuroRoutes'
import {
  NEURO_RECORD_STATUS_LABELS,
  type NeuroRecord,
  type NeuroRecordStatus,
} from '@/types'

const statusTone: Record<NeuroRecordStatus, 'neutral' | 'warning' | 'success'> = {
  draft: 'warning',
  active: 'success',
  void: 'neutral',
}

function displayDateTime(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function NeuroRecordDetailPage() {
  const { learnerId = '', recordId = '', modality: routeModality } = useParams()
  const navigate = useNavigate()
  const { learners, services } = useAppData()
  const { toast } = useToast()
  const learner = learners.find((item) => item.id === learnerId)
  const [state, setState] = useState<{
    recordId: string
    record?: NeuroRecord | null
    error?: string
  }>({ recordId })
  const [tick, setTick] = useState(0)
  const [confirmVoid, setConfirmVoid] = useState(false)
  const activation = useAsyncAction()
  const voiding = useAsyncAction()

  const load = useCallback(() => setTick((value) => value + 1), [])

  useEffect(() => {
    let alive = true
    setState({ recordId })
    void services.neuro.get(recordId)
      .then((record) => {
        if (alive) setState({ recordId, record })
      })
      .catch((cause) => {
        if (alive) setState({ recordId, error: errorMessage(cause) })
      })
    return () => { alive = false }
  }, [recordId, services, tick])

  const loading = state.recordId !== recordId || (!state.record && !state.error)
  const record = state.record ?? undefined
  const routeModalityValue = routeModality === 'bci' ? 'bci' : 'fnirs'

  useEffect(() => {
    if (!record || !routeModality) return
    if (routeModality !== record.modality) {
      navigate(neuroRecordHref(learnerId, recordId, record.modality), { replace: true })
    }
  }, [learnerId, navigate, record, recordId, routeModality])

  const backHref = record ? neuroListHref(record.modality) : neuroListHref(routeModalityValue)
  const editHref = neuroEditHref(learnerId, recordId, record?.modality ?? routeModalityValue)

  const handleActivate = async () => {
    if (!record || activation.pending) return
    try {
      const updated = await activation.run(() => services.neuro.activate(record.id))
      setState({ recordId, record: updated })
      toast({ title: '报告已生效' })
    } catch (cause) {
      toast({ tone: 'error', title: '发布生效失败', description: errorMessage(cause) })
    }
  }

  const handleVoid = async () => {
    if (!record || voiding.pending) return
    try {
      const updated = await voiding.run(() => services.neuro.voidRecord(record.id, '报告作废'))
      setState({ recordId, record: updated })
      setConfirmVoid(false)
      toast({ title: '报告已作废', description: '作废记录已从画像展示中移除，历史版本仍保留。' })
    } catch (cause) {
      toast({ tone: 'error', title: '作废失败', description: errorMessage(cause) })
    }
  }

  if (loading) {
    return (
      <div className="animate-fade-up space-y-5" aria-label="正在加载报告">
        <Skeleton className="h-16 w-full" />
        <Card className="space-y-3 p-5">
          <Skeleton className="h-5 w-64" />
          <Skeleton className="h-3 w-44" />
          <Skeleton className="h-3 w-full" />
        </Card>
        <Card className="space-y-3 p-5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
        </Card>
      </div>
    )
  }

  if (state.error) {
    return (
      <EmptyState
        icon={<FileText />}
        title="报告加载失败"
        description={state.error}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" icon={<RefreshCw />} onClick={load}>重新加载</Button>
            <Link to={backHref}><Button variant="outline">返回列表</Button></Link>
          </div>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  if (!record) {
    return (
      <EmptyState
        icon={<FileText />}
        title="未找到对应的神经评估记录"
        description="记录可能已被移除，或者链接地址不正确。"
        action={<Link to={backHref}><Button variant="outline">返回列表</Button></Link>}
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  const Icon = record.modality === 'fnirs' ? BrainCircuit : Activity
  const snapshotName = record.content.snapshot.childName.trim()
  const nameMismatch = Boolean(snapshotName && learner && !learner.name.includes(snapshotName) && !snapshotName.includes(learner.name))
  const canEdit = record.status !== 'void'
  const isDraft = record.status === 'draft'

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title={record.title}
        description={`${NEURO_MODULE_LABELS[record.modality]} · 报告日期 ${record.reportDate}${learner ? ` · 学员 ${learner.name}` : ''}`}
        breadcrumbs={[
          { label: NEURO_MODULE_LABELS[record.modality], to: backHref },
          ...(learner ? [{ label: learner.name, to: `/profiles/${learnerId}` }] : []),
          { label: '报告详情' },
        ]}
        actions={
          <>
            <Link to={backHref}>
              <Button variant="outline" icon={<ArrowLeft />}>返回列表</Button>
            </Link>
            {record.sourceFile?.url && (
              <a href={record.sourceFile.url} target="_blank" rel="noreferrer">
                <Button variant="outline" icon={<FileText />}>查看报告原件</Button>
              </a>
            )}
            {canEdit && (
              <Link to={editHref}>
                <Button variant="outline" icon={<Pencil />}>{isDraft ? '编辑草稿' : '更正内容'}</Button>
              </Link>
            )}
            {isDraft && (
              <Button icon={<CheckCircle2 />} loading={activation.pending} onClick={() => void handleActivate()}>
                发布生效
              </Button>
            )}
            {record.status !== 'void' && (
              <Button
                variant="outline"
                icon={<Trash2 />}
                className="text-danger-600"
                disabled={activation.pending}
                onClick={() => setConfirmVoid(true)}
              >
                作废
              </Button>
            )}
          </>
        }
      />

      <ConfirmDialog
        open={confirmVoid}
        title="作废这份报告"
        description="作废后不会再显示在能力画像中，也不能再修改；历史版本与审计记录仍会保留。"
        confirmLabel="确认作废"
        tone="danger"
        loading={voiding.pending}
        onClose={() => { if (!voiding.pending) setConfirmVoid(false) }}
        onConfirm={() => void handleVoid()}
      />

      {record.status === 'void' && (
        <Alert
          tone="warning"
          title="这份报告已作废"
          description={`作废时间：${displayDateTime(record.voidedAt)}${record.voidReason ? ` · 原因：${record.voidReason}` : ''}`}
        />
      )}
      {nameMismatch && (
        <Alert
          tone="warning"
          title="报告中的儿童姓名与学员档案不一致"
          description={`报告记录的是“${snapshotName}”，当前关联学员为“${learner?.name}”。请确认是否关联了正确的学员档案。`}
        />
      )}

      <Card className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="ui-section-icon flex size-10 shrink-0 items-center justify-center rounded-control [&>svg]:size-[18px]">
              <Icon />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">{NEURO_MODULE_LABELS[record.modality]}</Badge>
                <Badge tone={statusTone[record.status]} dot>{NEURO_RECORD_STATUS_LABELS[record.status]}</Badge>
                {record.revision > 0 && <span className="text-caption text-ink-400">第 {record.revision} 版</span>}
              </div>
              <p className="mt-1.5 text-caption leading-6 text-ink-600">{record.summary || '尚未填写报告摘要'}</p>
            </div>
          </div>
          <div className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-2 text-caption sm:text-right">
            <div>
              <p className="text-ink-400">报告日期</p>
              <p className="tnum mt-0.5 font-medium text-ink-800">{record.reportDate}</p>
            </div>
            <div>
              <p className="text-ink-400">合作机构</p>
              <p className="mt-0.5 font-medium text-ink-800">{record.institutionName || '未填写'}</p>
            </div>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 text-caption sm:grid-cols-4">
          <div className="min-w-0">
            <dt className="text-ink-400">报告原件</dt>
            <dd className="mt-0.5 truncate font-medium text-ink-700" title={record.sourceFile?.name}>
              {record.sourceFile?.name ?? '未上传'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-ink-400">录入人</dt>
            <dd className="mt-0.5 font-medium text-ink-700">{record.createdBy?.displayName ?? '—'}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-ink-400">录入时间</dt>
            <dd className="tnum mt-0.5 font-medium text-ink-700">{displayDateTime(record.createdAt)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-ink-400">生效时间</dt>
            <dd className="tnum mt-0.5 font-medium text-ink-700">{displayDateTime(record.activatedAt)}</dd>
          </div>
        </dl>
      </Card>

      <NeuroReportView content={record.content} />

      <details className="rounded-card border border-line bg-white">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="text-label font-semibold text-ink-800">评分数据准备</span>
            <span className="ml-2 text-caption text-ink-400">标准化发现项 {record.findings.length} 项</span>
          </span>
          <span className="text-caption text-brand-600">查看明细</span>
        </summary>
        <div className="border-t border-line px-4 py-4 sm:px-5">
          {record.findings.length === 0 ? (
            <p className="rounded-tile border border-dashed border-line px-4 py-4 text-center text-caption text-ink-400">
              这份报告暂未包含可标准化的评估项或指标。
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-caption">
                <thead>
                  <tr className="border-b border-line text-ink-500">
                    <th className="px-3 py-2 font-medium">指标键</th>
                    <th className="px-3 py-2 font-medium">报告中的结果</th>
                    <th className="px-3 py-2 font-medium">结果值</th>
                    <th className="px-3 py-2 font-medium">评分准备</th>
                  </tr>
                </thead>
                <tbody>
                  {record.findings.map((finding) => (
                    <tr key={finding.id} className="border-b border-line/70 last:border-b-0">
                      <td className="px-3 py-2.5 font-mono text-[11px] text-ink-500">{finding.findingKey}</td>
                      <td className="px-3 py-2.5 font-medium text-ink-800">{finding.label}</td>
                      <td className="px-3 py-2.5 text-ink-700">
                        {finding.valueType === 'grade'
                          ? finding.rawText.split('：').slice(1).join('：') || finding.grade
                          : `${finding.numericValue ?? finding.textValue ?? '—'}${finding.unit ? ` ${finding.unit}` : ''}`}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={finding.mapped ? 'success' : 'neutral'}>
                          {finding.mapped ? '已纳入指标目录' : '自定义项 · 待映射'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3 pb-2">
        <Link to={backHref}>
          <Button variant="ghost" icon={<ArrowLeft />}>返回列表</Button>
        </Link>
      </div>
    </div>
  )
}
