import { useRef, useState } from 'react'
import { FileImage, Image as ImageIcon, Trash2, UploadCloud } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import { SceneTaskRelations } from '@/components/scenes/SceneTaskRelations'
import { SceneActions, SceneAdjustment } from '@/components/scenes/SceneFormFields'
import { useDescriptionForm } from '@/hooks/useSceneForm'
import {
  Button,
  Card,
  Field,
  Input,
  SectionCard,
  Textarea,
} from '@/components/ui'
import { Badge, ProgressBar } from '@/components/ui/feedback'
import { cn, formatFileSize } from '@/lib/utils'
import type { ImageReference } from '@/types'

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']
const MAX_SIZE = 2 * 1024 * 1024

export default function ImageScenePage() {
  const { services } = useAppData()
  const { toast } = useToast()
  const { form, update, errors, setErrors, busy, save, relations, learners, derived, payload } = useDescriptionForm('image')
  const { learner, goal } = relations
  const image = form.image
  const setImage = (next: ImageReference | null) => update('image', next ?? undefined)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFile = async (file: File) => {
    setUploadError(null)
    if (!ACCEPTED.includes(file.type)) {
      setUploadError('仅支持 JPG、PNG 或 WebP 格式的图片')
      return
    }
    if (file.size > MAX_SIZE) {
      setUploadError('图片大小不能超过 2 MB，请先压缩后再上传')
      return
    }
    setUploading(true)
    setUploadProgress(0)
    try {
      const reference = await services.uploads.uploadImage(file, (progress) =>
        setUploadProgress(progress),
      )
      setImage(reference)
      if (!form.sceneName.trim()) update('sceneName', file.name.replace(/\.[^.]+$/, '').slice(0, 40))
      setErrors((previous) => ({ ...previous, image: '' }))
      toast({ title: '图片上传完成', description: reference.name })
    } catch (cause) {
      setUploadError(errorMessage(cause, '图片上传失败，请重新选择'))
      toast({ tone: 'error', title: '图片上传失败', description: errorMessage(cause) })
    } finally {
      setUploading(false)
    }
  }

  const removeImage = () => {
    setImage(null)
    setUploadProgress(0)
    setUploadError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const saveTask = async (submit: boolean) => {
    if (uploading) {
      toast({ tone: 'error', title: '图片仍在上传中', description: '请等待上传完成后再提交。' })
      return
    }
    await save({ ...payload, imageReferences: image ? [image] : [] }, submit)
  }

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title="通过上传图像创建场景"
        description="上传参考图片并填写场景名称，场景适配信息由能力画像分析自动生成。"
        breadcrumbs={[
          { label: '3D 场景生成', to: '/scenes' },
          { label: '图像上传创建' },
        ]}
        actions={<SceneActions busy={busy} onSave={saveTask} disabled={uploading} />}
      />

      <SectionCard
        title="场景信息"
      >
        <div className="mb-4">
          <Field label="场景名称" required error={errors.sceneName}>
            <Input
              data-scene-field="sceneName"
              value={form.sceneName}
              onChange={(event) => update('sceneName', event.target.value)}
              placeholder="例如：安静休息区参考场景"
              maxLength={40}
            />
          </Field>
        </div>
        <details open={Boolean(learner || goal || relations.invalid)}>
          <summary className="mb-3 cursor-pointer text-label font-medium text-brand-700">关联学员与训练目标</summary>
          <SceneTaskRelations learners={learners} relations={relations} disabled={Boolean(busy) || uploading} />
        </details>
      </SectionCard>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <SectionCard
          title="参考图片"
          description="支持 JPG、PNG、WebP 格式，单张大小不超过 2 MB。"
          icon={<FileImage />}
          actions={
            <Badge tone={image ? 'success' : 'neutral'}>
              {image ? '已上传' : '待上传'}
            </Badge>
          }
          className="flex flex-col"
          contentClassName="flex flex-1 flex-col"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED.join(',')}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void handleFile(file)
              event.target.value = ''
            }}
          />
          <div
            role="button"
            data-scene-field="image"
            tabIndex={0}
            onClick={() => !uploading && fileInputRef.current?.click()}
            onKeyDown={(event) => {
              if ((event.key === 'Enter' || event.key === ' ') && !uploading) {
                event.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            onDragOver={(event) => {
              event.preventDefault()
              if (!uploading) setDragActive(true)
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragActive(false)
              if (uploading) return
              const file = event.dataTransfer.files?.[0]
              if (file) void handleFile(file)
            }}
            className={cn(
              'relative flex min-h-[280px] flex-1 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-6 text-center transition',
              dragActive
                ? 'border-brand-400 bg-brand-50/60'
                : errors.image
                  ? 'border-danger-300 bg-danger-50/30'
                  : 'border-line-strong bg-ink-50/40 hover:border-brand-300 hover:bg-brand-50/30',
            )}
          >
            {image?.previewUrl ? (
              <>
                <img
                  src={image.previewUrl}
                  alt="上传的参考图片预览"
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-surface/95 px-3 py-2 backdrop-blur">
                  <span className="min-w-0">
                    <span className="block truncate text-caption font-medium text-ink-700">
                      {image.name}
                    </span>
                    <span className="block text-caption text-ink-400">
                      {formatFileSize(image.size)} ·{' '}
                      {image.type.replace('image/', '').toUpperCase()}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(event) => {
                        event.stopPropagation()
                        fileInputRef.current?.click()
                      }}
                    >
                      更换
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 />}
                      onClick={(event) => {
                        event.stopPropagation()
                        removeImage()
                      }}
                    >
                      删除
                    </Button>
                  </span>
                </div>
              </>
            ) : (
              <>
                <span className="flex size-12 items-center justify-center rounded-card bg-white text-brand-500 shadow-sm">
                  <UploadCloud className="size-5" />
                </span>
                <p className="mt-3 text-body font-medium text-ink-700">
                  点击选择文件或拖拽图片到此处
                </p>
                <p className="mt-1 text-label text-ink-400">
                  JPG / PNG / WebP · 最大 2 MB
                </p>
              </>
            )}
            {uploading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-surface/90 backdrop-blur-sm">
                <p className="text-label font-medium text-ink-700">正在上传图片…</p>
                <ProgressBar value={uploadProgress} className="mt-3 max-w-[220px]" />
                <p className="tnum mt-1.5 text-caption text-ink-400">{uploadProgress}%</p>
              </div>
            )}
          </div>
          {errors.image && <p className="mt-2 text-label text-danger-500">{errors.image}</p>}
          {uploadError && <p className="mt-2 text-label text-danger-500">{uploadError}</p>}
        </SectionCard>

        <Card className="flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-line p-5">
            <p className="text-label font-medium text-ink-700">上传预览</p>
            <Badge tone={image ? 'success' : 'neutral'}>
              {image ? '已就绪' : '待上传'}
            </Badge>
          </div>
          {image?.previewUrl ? (
            <img
              src={image.previewUrl}
              alt="参考图片"
              className="min-h-[240px] w-full flex-1 bg-ink-50 object-cover"
            />
          ) : (
            <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center bg-ink-50/60 text-center">
              <ImageIcon className="size-8 text-ink-300" />
              <p className="mt-2 text-label text-ink-400">尚未上传参考图片</p>
              <p className="mt-1 text-caption text-ink-300">
                支持 JPG / PNG / WebP，最大 2 MB
              </p>
            </div>
          )}
          <div className="space-y-2 border-t border-line p-5 text-label">
            <div className="flex justify-between gap-3">
              <span className="text-ink-400">关联学员</span>
              <span className="text-ink-700">{learner?.name ?? '未关联'}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink-400">训练目标</span>
              <span className="max-w-[170px] truncate text-right text-ink-700">
                {goal?.title ?? '未关联'}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink-400">场景类型</span>
              <span className="text-ink-700">{form.sceneType}</span>
            </div>
          </div>
        </Card>
      </div>

      <SectionCard title="场景补充信息" description="补充有助于理解图片用途的文字描述。">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
          <div className="space-y-4">
            <div className="rounded-lg bg-ink-50/60 px-3 py-2.5 text-caption leading-[18px] text-ink-500">
              适配信息由能力画像派生 · 当前关注
              <span className="ml-1 text-ink-600">
                {derived?.focusLabels.join('、') ?? '待生成画像'}
              </span>
            </div>
          </div>
          <Field
            label="补充文字描述"
            hint="描述图片中希望保留的空间关系与关键对象。"
          >
            <Textarea
              value={form.prompt}
              onChange={(event) => update('prompt', event.target.value)}
              placeholder="例如：参考上传图片的空间布局，生成一个安静、光线柔和的休息区。"
              maxLength={1000}
              className="min-h-[120px]"
            />
          </Field>
        </div>
      </SectionCard>

      <SceneAdjustment form={form} update={update} />
    </div>
  )
}
