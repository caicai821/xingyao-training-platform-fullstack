import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Activity,
  BrainCircuit,
  CheckCircle2,
  FileText,
  RefreshCw,
  Save,
  UploadCloud,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Alert,
  Button,
  EmptyState,
  Field,
  Input,
  ProgressBar,
  SectionCard,
  Skeleton,
} from '@/components/ui'
import { FnirsForm } from '@/components/domain/neuro/FnirsForm'
import { BciForm } from '@/components/domain/neuro/BciForm'
import {
  createEmptyNeuroContent,
  defaultNeuroTitle,
  hasNeuroDisplayContent,
  NEURO_MODALITY_LABELS,
  type NeuroFindingDefinition,
  type NeuroModality,
  type NeuroRecord,
  type NeuroRecordContent,
  type NeuroRecordStatus,
  type NeuroReportFile,
} from '@/types'
import { formatNeuroFileSize, prepareNeuroContent } from '@/lib/neuroForm'
import { NEURO_MODULE_LABELS, neuroEditHref, neuroListHref, neuroRecordHref } from '@/lib/neuroRoutes'

const REPORT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const REPORT_MAX_SIZE = 50 * 1024 * 1024
const REPORT_NAME_PATTERN = /\.(pdf|jpe?g|png|webp)$/i

function todayString() {
  const date = new Date()
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function normalizeModality(value: string | null): NeuroModality {
  return value === 'bci' ? 'bci' : 'fnirs'
}

export default function NeuroRecordFormPage() {
  const { learnerId = '', recordId, modality: routeModality } = useParams()
  const isEdit = Boolean(recordId)
  const [searchParams] = useSearchParams()
  const queryModality = normalizeModality(routeModality ?? searchParams.get('modality'))
  const navigate = useNavigate()
  const { learners, services } = useAppData()
  const { toast } = useToast()
  const learner = learners.find((item) => item.id === learnerId)

  const [modality, setModality] = useState<NeuroModality>(() => (recordId ? 'fnirs' : queryModality))
  const [recordStatus, setRecordStatus] = useState<NeuroRecordStatus>('draft')
  const [title, setTitle] = useState(() => (recordId ? '' : defaultNeuroTitle(queryModality)))
  const [institutionName, setInstitutionName] = useState('')
  const [reportDate, setReportDate] = useState(() => (recordId ? '' : todayString()))
  const [content, setContent] = useState<NeuroRecordContent>(() => createEmptyNeuroContent(queryModality))
  const [sourceFile, setSourceFile] = useState<NeuroReportFile>()
  const [guardianConsent, setGuardianConsent] = useState(false)
  const [catalog, setCatalog] = useState<NeuroFindingDefinition[]>([])
  const [catalogError, setCatalogError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [saving, setSaving] = useState<'draft' | 'publish' | null>(null)
  const [loadTick, setLoadTick] = useState(0)
  const [loadState, setLoadState] = useState<{
    recordId?: string
    loading: boolean
    record?: NeuroRecord | null
    error?: string
  }>({ loading: isEdit })
  const fileInputRef = useRef<HTMLInputElement>(null)

  // 新建时如果地址栏模块变化，重置为对应空模板
  useEffect(() => {
    if (isEdit || modality === queryModality) return
    setModality(queryModality)
    setTitle(defaultNeuroTitle(queryModality))
    setContent(createEmptyNeuroContent(queryModality))
    setSourceFile(undefined)
  }, [isEdit, modality, queryModality])

  useEffect(() => {
    let alive = true
    void services.neuro.listFindingDefinitions()
      .then((items) => {
        if (alive) {
          setCatalog(items)
          setCatalogError('')
        }
      })
      .catch((cause) => {
        if (alive) setCatalogError(errorMessage(cause))
      })
    return () => { alive = false }
  }, [services])

  useEffect(() => {
    if (!recordId) {
      setLoadState({ loading: false, record: null })
      return
    }
    let alive = true
    setLoadState({ recordId, loading: true })
    void services.neuro.get(recordId)
      .then((record) => {
        if (!alive) return
        if (record) {
          setModality(record.modality)
          setRecordStatus(record.status)
          setTitle(record.title)
          setInstitutionName(record.institutionName)
          setReportDate(record.reportDate)
          setContent(structuredClone(record.content))
          setSourceFile(record.sourceFile)
          setGuardianConsent(Boolean(record.sourceFile))
        }
        setLoadState({ recordId, loading: false, record })
      })
      .catch((cause) => {
        if (alive) setLoadState({ recordId, loading: false, error: errorMessage(cause) })
      })
    return () => { alive = false }
  }, [recordId, services, loadTick])

  const detailHref = recordId ? neuroRecordHref(learnerId, recordId, modality) : neuroListHref(modality)
  const listHref = neuroListHref(modality)
  const serverRecord = isEdit && loadState.recordId === recordId ? loadState.record : undefined
  const effectiveStatus: NeuroRecordStatus = isEdit ? (serverRecord?.status ?? recordStatus) : 'draft'
  const isRevision = isEdit && effectiveStatus === 'active'

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return
    if (!guardianConsent) {
      toast({ tone: 'error', title: '请先确认监护人同意' })
      return
    }
    if (!REPORT_TYPES.includes(file.type) && !REPORT_NAME_PATTERN.test(file.name)) {
      toast({ tone: 'error', title: '报告格式不支持', description: '请上传 PDF、JPG、PNG 或 WebP 格式的报告原件。' })
      return
    }
    if (file.size > REPORT_MAX_SIZE) {
      toast({ tone: 'error', title: '报告原件过大', description: '单个报告文件不能超过 50 MB。' })
      return
    }
    setUploading(true)
    setUploadProgress(0)
    try {
      const uploaded = await services.neuro.uploadReport(file, guardianConsent, setUploadProgress)
      setSourceFile(uploaded)
      toast({ title: '报告原件已上传', description: uploaded.name })
    } catch (cause) {
      toast({ tone: 'error', title: '报告原件上传失败', description: errorMessage(cause) })
    } finally {
      setUploading(false)
      setUploadProgress(0)
    }
  }

  const handleSave = async (mode: 'draft' | 'publish') => {
    if (saving || uploading) return
    if (!learner) {
      toast({ tone: 'error', title: '未找到对应学员档案' })
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
      toast({ tone: 'error', title: '请填写报告日期' })
      return
    }
    let prepared: NeuroRecordContent
    try {
      prepared = prepareNeuroContent(content)
    } catch (cause) {
      toast({ tone: 'error', title: '请检查报告内容', description: errorMessage(cause) })
      return
    }

    if (isRevision) {
      if (!sourceFile) {
        toast({ tone: 'error', title: '请先上传报告原件' })
        return
      }
    } else if (mode === 'publish') {
      if (!sourceFile) {
        toast({ tone: 'error', title: '请先上传报告原件' })
        return
      }
      if (!hasNeuroDisplayContent(modality, prepared)) {
        toast({ tone: 'error', title: '报告还没有可展示内容', description: '请至少填写一项评估结果、训练模块或脑机接口指标后再发布生效。' })
        return
      }
    }

    setSaving(mode)
    const basePayload = {
      reportDate,
      title: title.trim(),
      institutionName: institutionName.trim(),
      sourceFileId: sourceFile?.id ?? null,
      content: prepared,
    }

    try {
      if (!recordId) {
        const created = await services.neuro.createDraft(learnerId, { modality, ...basePayload })
        if (mode === 'draft') {
          toast({ title: '草稿已保存' })
          navigate(neuroRecordHref(learnerId, created.id, modality), { replace: true })
          return
        }
        try {
          await services.neuro.activate(created.id)
          toast({ title: '报告已发布生效' })
          navigate(neuroRecordHref(learnerId, created.id, modality), { replace: true })
        } catch (cause) {
          toast({ tone: 'error', title: '草稿已保存，但发布生效失败', description: errorMessage(cause) })
          navigate(neuroEditHref(learnerId, created.id, modality), { replace: true })
        }
        return
      }

      const updated = await services.neuro.update(recordId, basePayload)
      setRecordStatus(updated.status)
      if (isRevision) {
        toast({ title: '更正已保存' })
        navigate(detailHref, { replace: true })
        return
      }
      if (mode === 'draft') {
        toast({ title: '草稿已保存' })
        navigate(detailHref, { replace: true })
        return
      }
      try {
        await services.neuro.activate(updated.id)
        toast({ title: '报告已发布生效' })
        navigate(detailHref, { replace: true })
      } catch (cause) {
        toast({ tone: 'error', title: '草稿已保存，但发布生效失败', description: errorMessage(cause) })
        navigate(detailHref, { replace: true })
      }
    } catch (cause) {
      toast({ tone: 'error', title: mode === 'draft' ? '草稿保存失败' : isRevision ? '更正保存失败' : '发布失败', description: errorMessage(cause) })
    } finally {
      setSaving(null)
    }
  }

  if (isEdit && (loadState.loading && loadState.recordId !== recordId || (!loadState.record && !loadState.error && loadState.recordId === recordId))) {
    return (
      <div className="mx-auto w-full max-w-page animate-fade-up space-y-5" aria-label="正在加载报告">
        <Skeleton className="h-16 w-full" />
        <div className="rounded-card border border-line bg-white p-5">
          <Skeleton className="h-5 w-40" />
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        </div>
      </div>
    )
  }

  if (isEdit && loadState.error) {
    return (
      <EmptyState
        icon={<FileText />}
        title="报告加载失败"
        description={loadState.error}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" icon={<RefreshCw />} onClick={() => setLoadTick((value) => value + 1)}>重新加载</Button>
            <Link to={listHref}><Button variant="outline">返回列表</Button></Link>
          </div>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  if (isEdit && !serverRecord) {
    return (
      <EmptyState
        icon={<FileText />}
        title="未找到对应的神经评估记录"
        description="记录可能已被移除，或者链接地址不正确。"
        action={<Link to={listHref}><Button variant="outline">返回列表</Button></Link>}
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  if (isEdit && serverRecord?.status === 'void') {
    return (
      <EmptyState
        icon={<FileText />}
        title="已作废的报告不能编辑"
        description="请重新录入一份新报告。"
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link to={detailHref}><Button variant="outline">查看已作废记录</Button></Link>
            <Link to={listHref}><Button>返回列表</Button></Link>
          </div>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  if (!learner) {
    return (
      <EmptyState
        icon={<FileText />}
        title="未找到对应学员档案"
        description="学员档案可能已被移除，或链接地址不正确。"
        action={<Link to="/profiles"><Button variant="outline">返回能力画像列表</Button></Link>}
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  const isFnirs = modality === 'fnirs'
  const Icon = isFnirs ? BrainCircuit : Activity
  const label = NEURO_MODALITY_LABELS[modality]
  const pageTitle = isEdit
    ? isRevision ? `更正${label}报告` : `编辑${label}报告`
    : `录入${label}报告`
  const primaryLabel = isRevision ? '保存更正' : '发布生效'

  const renderActions = () => (
    <>
      <Link to={detailHref}>
        <Button variant="outline" disabled={Boolean(saving) || uploading}>取消</Button>
      </Link>
      {!isRevision && (
        <Button
          variant="outline"
          icon={<Save />}
          loading={saving === 'draft'}
          disabled={Boolean(saving) || uploading}
          onClick={() => void handleSave('draft')}
        >
          保存草稿
        </Button>
      )}
      <Button
        icon={<CheckCircle2 />}
        loading={saving === 'publish'}
        disabled={Boolean(saving) || uploading}
        onClick={() => void handleSave('publish')}
      >
        {primaryLabel}
      </Button>
    </>
  )

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title={pageTitle}
        description={learner.name}
        breadcrumbs={[
          { label: NEURO_MODULE_LABELS[modality], to: listHref },
          { label: learner.name, to: `/profiles/${learnerId}` },
          { label: isEdit ? '编辑报告' : '录入报告' },
        ]}
        actions={renderActions()}
      />

      {catalogError && (
        <Alert
          tone="warning"
          title="指标目录未加载"
          description={catalogError}
        />
      )}

      <SectionCard title="报告信息与原件" icon={<FileText />}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="报告标题" className="sm:col-span-2">
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={defaultNeuroTitle(modality)}
              maxLength={80}
            />
          </Field>
          <Field label="合作机构">
            <Input
              value={institutionName}
              onChange={(event) => setInstitutionName(event.target.value)}
              placeholder="例如：星禾儿童康复中心"
              maxLength={80}
            />
          </Field>
          <Field label="报告日期" required>
            <Input
              type="date"
              value={reportDate}
              onChange={(event) => setReportDate(event.target.value)}
            />
          </Field>
        </div>

        <div className="mt-5 rounded-card border border-dashed border-line-strong bg-ink-50/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-white text-brand-600 shadow-xs">
                <Icon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-label font-semibold text-ink-800">机构报告原件</p>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                void handleFileSelected(file)
              }}
            />
            <Button
              variant="outline"
              size="sm"
              icon={<UploadCloud />}
              loading={uploading}
              disabled={Boolean(saving)}
              onClick={() => {
                if (!guardianConsent) {
                  toast({ tone: 'error', title: '请先确认监护人同意' })
                  return
                }
                fileInputRef.current?.click()
              }}
            >
              {sourceFile ? '更换原件' : '选择报告原件'}
            </Button>
          </div>

          {uploading && (
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between text-caption text-ink-500">
                <span>正在上传报告原件…</span>
                <span className="tnum">{uploadProgress}%</span>
              </div>
              <ProgressBar value={uploadProgress} />
            </div>
          )}

          {sourceFile && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-tile border border-line bg-white px-3.5 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="size-4 shrink-0 text-brand-600" />
                <div className="min-w-0">
                  <p className="truncate text-label font-medium text-ink-800">{sourceFile.name}</p>
                  <p className="mt-0.5 text-caption text-ink-400">
                    {sourceFile.mimeType || '报告文件'}{sourceFile.size > 0 ? ` · ${formatNeuroFileSize(sourceFile.size)}` : ''}
                  </p>
                </div>
              </div>
              {sourceFile.url && (
                <a href={sourceFile.url} target="_blank" rel="noreferrer" className="text-caption font-medium text-brand-600">
                  查看原件
                </a>
              )}
            </div>
          )}

          <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-caption leading-5 text-ink-600">
            <input
              type="checkbox"
              checked={guardianConsent}
              onChange={(event) => setGuardianConsent(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-brand-600"
            />
            <span>已取得监护人同意，可将该儿童的近红外或脑机接口报告用于康复过程记录与展示。</span>
          </label>
        </div>
      </SectionCard>

      {modality === 'fnirs' && content.kind === 'fnirs' ? (
        <FnirsForm value={content} onChange={setContent} catalog={catalog} />
      ) : modality === 'bci' && content.kind === 'bci' ? (
        <BciForm value={content} onChange={setContent} />
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pb-2 pt-4">
        <div className="flex flex-wrap items-center gap-2">{renderActions()}</div>
      </div>
    </div>
  )
}
