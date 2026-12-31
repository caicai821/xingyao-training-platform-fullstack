import { useRef, useState } from 'react'
import { AlertCircle, FileText, Trash2, UploadCloud } from 'lucide-react'
import { AnimatedNumber, Button } from '@/components/ui'
import { ProgressBar } from '@/components/ui/feedback'
import { cn, formatFileSize } from '@/lib/utils'
import { matchesAccept } from '@/lib/mediaAccept'
import { errorMessage } from '@/hooks/useAsyncAction'

export interface MediaUploadOptions {
  guardianConsent: boolean
  onProgress: (progress: number) => void
}

export interface MediaUploadProps {
  /** input 的 accept 值，例如 image/* 或 .png,.jpg */
  accept: string
  maxSizeMb?: number
  title?: string
  description?: string
  /** 是否需要监护人授权勾选，默认 true */
  requireConsent?: boolean
  disabled?: boolean
  /** 在固定高度的工作区内让拖拽区撑满剩余空间 */
  fill?: boolean
  onUpload: (file: File, options: MediaUploadOptions) => Promise<void>
  onDone?: () => void
  retryAnalysis?: boolean
  onFileChange?: () => void
}

/**
 * 可复用媒体上传：拖拽 / 点击选择、进度、监护人授权、文件名与大小校验、图片预览。
 * 仅使用文件输入，不申请摄像头 / 麦克风等设备权限。
 */
export function MediaUpload({
  accept,
  maxSizeMb = 20,
  title,
  description,
  requireConsent = true,
  disabled = false,
  fill = false,
  onUpload,
  onDone,
  retryAnalysis,
  onFileChange,
}: MediaUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  /** 每次选文件/清空自增，用于丢弃迟到的预览读取结果 */
  const readTokenRef = useRef(0)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [consent, setConsent] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const chooseFile = (picked?: File) => {
    if (!picked || uploading || disabled) return
    setError(null)
    if (!picked.name.trim() || picked.name.length > 120 || /[\\/]/.test(picked.name)) {
      setError('文件名无效或过长，请重命名后再上传')
      return
    }
    if (picked.size > maxSizeMb * 1024 * 1024) {
      setError(`文件大小不能超过 ${maxSizeMb} MB`)
      return
    }
    if (!matchesAccept(picked, accept)) {
      setError('文件类型与当前样本类型不匹配')
      return
    }
    onFileChange?.()
    setFile(picked)
    setProgress(0)
    setConsent(false)
    if (picked.type.startsWith('image/')) {
      const token = readTokenRef.current + 1
      readTokenRef.current = token
      const reader = new FileReader()
      reader.onload = () => {
        if (readTokenRef.current === token) setPreviewUrl(String(reader.result))
      }
      reader.onerror = () => {
        if (readTokenRef.current === token) setPreviewUrl(null)
      }
      reader.readAsDataURL(picked)
    } else {
      readTokenRef.current += 1
      setPreviewUrl(null)
    }
  }

  const clearFile = () => {
    readTokenRef.current += 1
    onFileChange?.()
    setFile(null)
    setPreviewUrl(null)
    setProgress(0)
    setError(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  const handleUpload = async () => {
    if (!file || uploading || disabled) return
    if (requireConsent && !consent) {
      setError('请先勾选监护人授权')
      return
    }
    setError(null)
    setUploading(true)
    setProgress(0)
    try {
      await onUpload(file, { guardianConsent: consent, onProgress: setProgress })
      clearFile()
      onDone?.()
    } catch (cause) {
      setError(errorMessage(cause, '上传失败，请重试'))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className={cn('space-y-3', fill && 'flex min-h-0 flex-1 flex-col')}>
      {(title || description) && (
        <div>
          {title && <p className="text-xs font-medium text-ink-700">{title}</p>}
          {description && (
            <p className="mt-0.5 text-caption leading-5 text-ink-400">{description}</p>
          )}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          chooseFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />

      <div
        role="button"
        tabIndex={0}
        onClick={() => !uploading && !disabled && inputRef.current?.click()}
        onKeyDown={(event) => {
          if ((event.key === 'Enter' || event.key === ' ') && !uploading && !disabled) {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
        onDragOver={(event) => {
          event.preventDefault()
          if (!uploading && !disabled) setDragActive(true)
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragActive(false)
          if (uploading || disabled) return
          chooseFile(event.dataTransfer.files?.[0])
        }}
        className={cn(
          'relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-5 text-center transition',
          fill ? 'min-h-[240px] flex-1' : 'min-h-[180px]',
          dragActive
            ? 'border-brand-400 bg-brand-50/60'
            : error
              ? 'border-danger-300 bg-danger-50/30'
              : 'border-line-strong bg-white hover:border-brand-300 hover:bg-brand-50/20',
        )}
      >
        {previewUrl ? (
          <>
            <img
              key={previewUrl}
              src={previewUrl}
              onLoad={event => event.currentTarget.classList.add('animate-fade-in')}
              alt="样本预览"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-surface/95 px-3 py-2 backdrop-blur">
              <span className="min-w-0 text-left">
                <span className="block truncate text-caption font-medium text-ink-700">
                  {file?.name}
                </span>
                <span className="block text-caption text-ink-400">
                  {file ? formatFileSize(file.size) : ''}
                </span>
              </span>
            </div>
          </>
        ) : file ? (
          <div className="motion-feedback flex flex-col items-center gap-2">
            <span className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <FileText className="size-5" />
            </span>
            <p className="max-w-[220px] truncate text-xs font-medium text-ink-700">{file.name}</p>
            <p className="text-caption text-ink-400">
              {formatFileSize(file.size)} · {file.type || '未知类型'}
            </p>
          </div>
        ) : (
          <div className="motion-feedback flex flex-col items-center gap-2">
            <span className="flex size-11 items-center justify-center rounded-xl bg-ink-100 text-ink-500">
              <UploadCloud className="size-5" />
            </span>
            <p className="text-xs font-medium text-ink-700">点击选择或拖拽文件到此处</p>
            <p className="text-caption leading-5 text-ink-400">
              支持 {accept} · 单文件不超过 {maxSizeMb} MB
            </p>
          </div>
        )}
      </div>

      {file && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            icon={<Trash2 />}
            onClick={(event) => {
              event.stopPropagation()
              clearFile()
            }}
            disabled={uploading}
          >
            移除文件
          </Button>
        </div>
      )}

      {error && (
        <p className="flex items-center gap-1.5 text-xs text-danger-500">
          <AlertCircle className="size-3.5" />
          {error}
        </p>
      )}

      {uploading && (
        <div>
          <div className="mb-1.5 flex justify-between text-caption text-ink-400">
            <span>{progress >= 100 ? '上传完成，正在分析…' : '正在上传…'}</span>
            <span className="tnum"><AnimatedNumber value={progress} />%</span>
          </div>
          <ProgressBar value={progress} />
        </div>
      )}

      {requireConsent && (
        <label
          className={cn(
            'flex cursor-pointer items-start gap-2.5 rounded-lg border px-5 py-3 text-xs transition',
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
              样本将上传至平台，由分析服务进行处理；请确认已取得样本采集与分析的监护人同意。
            </span>
          </span>
        </label>
      )}

      <div className="flex justify-end">
        <Button
          icon={<UploadCloud />}
          onClick={handleUpload}
          loading={uploading}
          disabled={!file || uploading || disabled || (requireConsent && !consent)}
        >
          {uploading ? '处理中…' : retryAnalysis ? '重新分析' : '上传并分析'}
        </Button>
      </div>
    </div>
  )
}
