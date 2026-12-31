import { useRef, useState } from 'react'
import { AlertCircle, FileText, Trash2, UploadCloud } from 'lucide-react'
import { AnimatedNumber, Button } from '@/components/ui'
import { ProgressBar } from '@/components/ui/feedback'
import { cn, formatFileSize } from '@/lib/utils'
import { matchesAccept } from '@/lib/mediaAccept'
import { errorMessage } from '@/hooks/useAsyncAction'
import type { MultimodalSampleAssetInput } from '@/services/contracts'
import {
  MULTIMODAL_MIN_ASSETS,
  SAMPLE_MAX_MB,
  SAMPLE_METHODS,
  type SampleMethodDefinition,
  type SampleSlug,
} from './sample-methods'

export interface MultimodalUploadOptions {
  guardianConsent: boolean
  onProgress: (progress: number) => void
}

export interface MultimodalUploadBoardProps {
  onSubmit: (
    assets: MultimodalSampleAssetInput[],
    options: MultimodalUploadOptions,
  ) => Promise<void>
  disabled?: boolean
  retryAnalysis?: boolean
  onFilesChange?: () => void
}

interface SlotFile {
  file: File
  previewUrl?: string
}

/**
 * 联合采集板：三个模态槽位共享一次监护人授权与一次提交。
 * 仅使用文件输入，不申请摄像头 / 麦克风等设备权限。
 */
export function MultimodalUploadBoard({
  onSubmit,
  retryAnalysis,
  onFilesChange,
  disabled = false,
}: MultimodalUploadBoardProps) {
  const inputRefs = useRef<Partial<Record<SampleSlug, HTMLInputElement | null>>>({})
  /** 每次选文件/移除自增，用于丢弃迟到的 FileReader 结果，避免旧文件"复活" */
  const readTokens = useRef<Partial<Record<SampleSlug, number>>>({})
  const [files, setFiles] = useState<Partial<Record<SampleSlug, SlotFile>>>({})
  const [consent, setConsent] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState<'idle' | 'uploading' | 'analyzing'>('idle')
  const [error, setError] = useState<string | null>(null)

  const selected = SAMPLE_METHODS.flatMap((method) => {
    const entry = files[method.slug]
    return entry ? [{ kind: method.key, file: entry.file }] : []
  })
  const totalSize = selected.reduce((sum, item) => sum + item.file.size, 0)

  const chooseFile = (method: SampleMethodDefinition, picked?: File) => {
    if (!picked || uploading || disabled) return
    setError(null)
    if (!picked.name.trim() || picked.name.length > 120 || /[\\/]/.test(picked.name)) {
      setError('文件名无效或过长，请重命名后再上传')
      return
    }
    if (picked.size > SAMPLE_MAX_MB * 1024 * 1024) {
      setError(`单个文件不能超过 ${SAMPLE_MAX_MB} MB`)
      return
    }
    if (!matchesAccept(picked, method.accept)) {
      setError(`「${method.label}」的文件类型不匹配`)
      return
    }
    onFilesChange?.()
    if (picked.type.startsWith('image/')) {
      setFiles(previous => ({ ...previous, [method.slug]: { file: picked } }))
      const token = (readTokens.current[method.slug] ?? 0) + 1
      readTokens.current[method.slug] = token
      const reader = new FileReader()
      reader.onload = () => {
        if (readTokens.current[method.slug] !== token) return
        setFiles((previous) => ({
          ...previous,
          [method.slug]: { file: picked, previewUrl: String(reader.result) },
        }))
      }
      reader.onerror = () => {
        if (readTokens.current[method.slug] !== token) return
        setFiles((previous) => ({ ...previous, [method.slug]: { file: picked } }))
      }
      reader.readAsDataURL(picked)
      return
    }
    readTokens.current[method.slug] = (readTokens.current[method.slug] ?? 0) + 1
    setFiles((previous) => ({ ...previous, [method.slug]: { file: picked } }))
  }

  const removeFile = (slug: SampleSlug) => {
    onFilesChange?.()
    // 使尚未完成的预览读取失效
    readTokens.current[slug] = (readTokens.current[slug] ?? 0) + 1
    setFiles((previous) => {
      const next = { ...previous }
      delete next[slug]
      return next
    })
    setError(null)
  }

  const handleSubmit = async () => {
    if (uploading || disabled) return
    if (selected.length < MULTIMODAL_MIN_ASSETS) {
      setError(`至少选择 ${MULTIMODAL_MIN_ASSETS} 种模态才能进行联合分析`)
      return
    }
    if (!consent) {
      setError('请先勾选监护人授权')
      return
    }
    setError(null)
    setUploading(true)
    setProgress(0)
    setStage('uploading')
    try {
      await onSubmit(selected, {
        guardianConsent: consent,
        onProgress: (value) => {
          setProgress(value)
          setStage(value >= 100 ? 'analyzing' : 'uploading')
        },
      })
      setFiles({})
      setConsent(false)
      setProgress(0)
      setStage('idle')
    } catch (cause) {
      setError(errorMessage(cause, '联合采集失败，请重试'))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        {SAMPLE_METHODS.map((method) => {
          const entry = files[method.slug]
          const Icon = method.icon
          return (
            <div
              key={method.slug}
              className="flex min-w-0 flex-col rounded-card border border-line bg-white p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-line bg-white text-ink-500 [&>svg]:size-4">
                    <Icon />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-label font-medium text-ink-800">
                      {method.label}
                    </span>
                    <span className="block text-caption text-ink-400">{method.fileHint}</span>
                  </span>
                </span>
                {entry && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 />}
                    disabled={uploading}
                    onClick={() => removeFile(method.slug)}
                  >
                    移除
                  </Button>
                )}
              </div>

              <input
                ref={(element) => {
                  inputRefs.current[method.slug] = element
                }}                type="file"
                accept={method.accept}
                className="hidden"
                onChange={(event) => {
                  chooseFile(method, event.target.files?.[0])
                  event.target.value = ''
                }}
              />

              <button
                type="button"
                onClick={() => {
                  if (!uploading && !disabled) inputRefs.current[method.slug]?.click()
                }}
                className={cn(
                  'relative mt-3 flex min-h-[148px] flex-1 flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-4 text-center transition',
                  entry
                    ? 'border-brand-200 bg-brand-50/20'
                    : 'border-line-strong bg-white hover:border-brand-300 hover:bg-brand-50/20',
                  (uploading || disabled) && 'cursor-not-allowed opacity-70',
                )}
              >
                {entry?.previewUrl ? (
                  <>
                    <img
                      key={entry.previewUrl}
                      src={entry.previewUrl}
                      onLoad={event => event.currentTarget.classList.add('animate-fade-in')}
                      alt={`${method.label}预览`}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <span className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-surface/95 px-3 py-2 backdrop-blur">
                      <span className="min-w-0 truncate text-left text-caption font-medium text-ink-700">
                        {entry.file.name}
                      </span>
                      <span className="shrink-0 text-caption text-ink-400">
                        {formatFileSize(entry.file.size)}
                      </span>
                    </span>
                  </>
                ) : entry ? (
                  <span className="motion-feedback flex flex-col items-center gap-2">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                      <FileText className="size-5" />
                    </span>
                    <span className="max-w-[210px] truncate text-xs font-medium text-ink-700">
                      {entry.file.name}
                    </span>
                    <span className="text-caption text-ink-400">
                      {formatFileSize(entry.file.size)} · {entry.file.type || '未知类型'}
                    </span>
                  </span>
                ) : (
                  <span className="motion-feedback flex flex-col items-center gap-2">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-ink-100 text-ink-500">
                      <UploadCloud className="size-5" />
                    </span>
                    <span className="text-xs font-medium text-ink-700">点击选择文件</span>
                    <span className="text-caption leading-5 text-ink-400">
                      {method.accept} · 不超过 {SAMPLE_MAX_MB} MB
                    </span>
                  </span>
                )}
              </button>

              <p className="mt-2 text-caption leading-5 text-ink-400">{method.captureFocus}</p>
            </div>
          )
        })}
      </div>

      <label
        className={cn(
          'flex cursor-pointer items-start gap-2.5 rounded-lg border px-4 py-3 text-xs transition',
          consent ? 'border-success-200 bg-success-50/40' : 'border-line bg-white',
        )}
      >
        <input
          type="checkbox"
          className="mt-0.5 size-3.5 accent-brand-600"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          disabled={uploading || disabled}
        />
        <span className="leading-5 text-ink-600">
          已获得监护人授权
          <span className="mt-0.5 block text-caption text-ink-400">
            样本将上传至平台，由分析服务进行处理；请确认已取得全部样本采集与分析的监护人同意。
          </span>
        </span>
      </label>

      {error && (
        <p className="flex items-center gap-1.5 text-xs text-danger-500">
          <AlertCircle className="size-3.5" />
          {error}
        </p>
      )}

      {uploading && (
        <div>
          <div className="mb-1.5 flex justify-between text-caption text-ink-400">
            <span>{stage === 'analyzing' ? '上传完成，正在联合分析…' : '正在上传样本…'}</span>
            <span className="tnum"><AnimatedNumber value={progress} />%</span>
          </div>
          <ProgressBar value={progress} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption text-ink-400">
          已选择 <span className="tnum font-medium text-ink-700"><AnimatedNumber value={selected.length} /></span> / 3 种模态
          （至少 {MULTIMODAL_MIN_ASSETS} 种）
          {selected.length > 0 && (
            <span className="ml-2 tnum">合计 {formatFileSize(totalSize)}</span>
          )}
        </p>
        <Button
          icon={<UploadCloud />}
          onClick={() => void handleSubmit()}
          loading={uploading}
          disabled={uploading || disabled || selected.length < MULTIMODAL_MIN_ASSETS || !consent}
        >
          {uploading ? '处理中…' : retryAnalysis ? '重新联合分析' : '上传并联合分析'}
        </Button>
      </div>
    </div>
  )
}
