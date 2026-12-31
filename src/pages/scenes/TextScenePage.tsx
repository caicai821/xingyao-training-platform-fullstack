import { useEffect, useRef } from 'react'
import { Sparkles } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Button,
  Field,
  Input,
  SectionCard,
  Textarea,
} from '@/components/ui'
import { Badge } from '@/components/ui/feedback'
import { SceneTaskRelations } from '@/components/scenes/SceneTaskRelations'
import { SceneActions, SceneAdjustment } from '@/components/scenes/SceneFormFields'
import { useDescriptionForm } from '@/hooks/useSceneForm'

const examplePrompt =
  '创建一个安静、布局简洁的幼儿园教室场景，空间中包含点心桌、书架、玩具收纳区和一名教师角色。场景用于练习向老师表达自己的需求，环境中尽量减少无关的视觉元素。'

export default function TextScenePage() {
  const { services, settings } = useAppData()
  const { toast } = useToast()
  const { form, update, errors, busy, save, relations, learners, derived, payload, standalone } = useDescriptionForm('text')
  const { learner, goal } = relations
  const { englishPrompt } = form
  const translation = useRef<AbortController | null>(null)
  useEffect(() => () => translation.current?.abort(), [])
  const promptPreview = useAsyncAction()

  const generateEnglishPrompt = async () => {
    const request = new AbortController()
    translation.current = request
    try {
      const { prompt } = await promptPreview.run(() => services.tasks.previewPrompt(payload.prompt, payload.sceneConfig, request.signal))
      if (!request.signal.aborted) update('englishPrompt', prompt)
    } catch (cause) {
      if (request.signal.aborted) return
      toast({ tone: 'error', title: '提示词整理失败', description: errorMessage(cause) })
    }
  }

  const saveTask = (submit: boolean) => save({
    ...payload,
    prompt: englishPrompt.trim() || payload.prompt,
    promptMode: englishPrompt.trim() ? 'verbatim' : undefined,
  }, submit)

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title="通过文本描述创建场景"
        description={
          standalone
            ? '根据本页填写的场景描述和参数生成独立场景。'
            : '填写场景名称与文字描述，场景适配信息由能力画像分析自动生成。'
        }
        breadcrumbs={[
          { label: '3D 场景生成', to: '/scenes' },
          { label: '文本描述创建' },
        ]}
        actions={<SceneActions busy={busy} onSave={saveTask} disabled={promptPreview.pending} />}
      />

      <SectionCard
        title="场景描述"
        icon={<Sparkles />}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className={derived?.focusLabels.length ? "grid gap-4 sm:grid-cols-2" : undefined}>
              <Field label="场景名称" required error={errors.sceneName}>
                <Input
                  data-scene-field="sceneName"
                  value={form.sceneName}
                  onChange={(event) => update('sceneName', event.target.value)}
                  placeholder="例如：安静的幼儿园教室"
                  maxLength={40}
                />
              </Field>
              {derived?.focusLabels.length ? (
                <div className="flex flex-wrap items-end gap-1 pb-2">
                  {derived.focusLabels.map(label => <Badge key={label} tone="neutral">{label}</Badge>)}
                </div>
              ) : null}
            </div>
            <Field
              label="场景文字描述"
              required={!englishPrompt.trim()}
              error={errors.prompt}
              right={
                <span className="tnum text-caption text-ink-300">{form.prompt.length}/1200</span>
              }
              hint="建议包含空间类型、关键物品、角色与光线。"
            >
              <Textarea
                data-scene-field="prompt"
                value={form.prompt}
                onChange={event => { translation.current?.abort(); update('prompt', event.target.value) }}
                placeholder={examplePrompt}
                maxLength={1200}
                className="min-h-[240px]"
              />
            </Field>
            <details open={Boolean(learner || goal || relations.invalid)}>
              <summary className="mb-3 cursor-pointer text-label font-medium text-brand-700">关联学员与训练目标</summary>
              <SceneTaskRelations learners={learners} relations={relations} disabled={Boolean(busy)} />
            </details>
            <details className="space-y-3">
              <summary className="cursor-pointer text-label font-medium text-brand-700">
                {englishPrompt.trim() ? '英文提示词 · 本次将使用英文' : '高级编辑 · 英文提示词'}
              </summary>
              <Field label="英文提示词" hint="填写后，生成服务会直接使用这里的内容。">
                <Textarea
                  rows={4}
                  maxLength={6000}
                  value={englishPrompt}
                  disabled={promptPreview.pending}
                  onChange={(event) => update('englishPrompt', event.target.value)}
                />
              </Field>
              {form.previousEnglishPrompt && !englishPrompt && (
                <Button variant="outline" disabled={promptPreview.pending} onClick={() => update('englishPrompt', form.previousEnglishPrompt ?? '')}>
                  恢复上次英文提示词
                </Button>
              )}
              {settings.apiMode === 'live' && <Button
                variant="outline"
                icon={<Sparkles />}
                disabled={!form.prompt.trim() || Boolean(busy)}
                loading={promptPreview.pending}
                onClick={() => void generateEnglishPrompt()}
              >
                整理为英文提示词
              </Button>}
              {promptPreview.pending && (
                <Button variant="ghost" onClick={() => translation.current?.abort()}>停止整理</Button>
              )}
            </details>
          </div>

          <div className="border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-label font-medium text-ink-700">本次生成内容</p>
              <Badge tone="neutral">{englishPrompt.trim() ? '英文' : '中文'}</Badge>
            </div>
            <p className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-body text-ink-700">
              {englishPrompt.trim() || form.prompt.trim() || '待填写场景描述'}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-label">
              <div className="min-w-0">
                <p className="text-caption text-ink-400">场景类型</p>
                <p className="mt-0.5 text-ink-700">{form.sceneType}</p>
              </div>
              <div className="min-w-0">
                <p className="text-caption text-ink-400">复杂程度</p>
                <p className="mt-0.5 text-ink-700">{form.complexity}</p>
              </div>
              <div className="min-w-0">
                <p className="text-caption text-ink-400">关联学员</p>
                <p className="mt-0.5 text-ink-700">{learner?.name ?? '未关联'}</p>
              </div>
              <div className="min-w-0">
                <p className="text-caption text-ink-400">训练目标</p>
                <p className="mt-0.5 leading-5 text-ink-700">{goal?.title ?? '未关联'}</p>
              </div>
            </div>
          </div>
        </div>
      </SectionCard>

      <SceneAdjustment form={form} update={update} height="min-h-[80px]" />
    </div>
  )
}
