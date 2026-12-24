import { useState } from 'react'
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
import { ScenePreview } from '@/components/domain/ScenePreview'
import { SceneTaskRelations } from '@/components/scenes/SceneTaskRelations'
import { SceneActions, SceneAdjustment } from '@/components/scenes/SceneFormFields'
import { useDescriptionForm } from '@/hooks/useSceneForm'

const examplePrompt =
  '创建一个安静、布局简洁的幼儿园教室场景，空间中包含点心桌、书架、玩具收纳区和一名教师角色。场景用于练习向老师表达自己的需求，环境中尽量减少无关的视觉元素。'

export default function TextScenePage() {
  const { services } = useAppData()
  const { toast } = useToast()
  const { form, update, errors, busy, save, relations, learners, derived, payload, standalone } = useDescriptionForm('text')
  const { learner, goal } = relations
  const [englishPrompt, setEnglishPrompt] = useState('')
  const promptPreview = useAsyncAction()

  const generateEnglishPrompt = async () => {
    try {
      const { prompt } = await promptPreview.run(() => services.tasks.previewPrompt(payload.prompt, payload.sceneConfig))
      setEnglishPrompt(prompt)
    } catch (cause) {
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
        title="学员与训练目标"
        description="可以创建独立场景，也可以关联到指定学员。"
      >
        <SceneTaskRelations
          learners={learners}
          relations={relations}
          disabled={Boolean(busy) || promptPreview.pending}
        />
      </SectionCard>

      <SectionCard
        title="场景描述"
        description="名称用于任务与资产识别，文字描述是生成服务的主要输入。"
        icon={<Sparkles />}
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="场景名称" required error={errors.sceneName}>
                <Input
                  value={form.sceneName}
                  onChange={(event) => update('sceneName', event.target.value)}
                  placeholder="例如：安静的幼儿园教室"
                  maxLength={40}
                />
              </Field>
              <div className="flex items-end pb-2.5">
                <p className="text-caption leading-[18px] text-ink-400">
                  适配信息由能力画像派生 · 当前关注
                  <span className="ml-1 text-ink-600">
                    {derived?.focusLabels.join('、') ?? '待生成画像'}
                  </span>
                </p>
              </div>
            </div>
            <Field
              label="场景文字描述"
              required
              error={errors.prompt}
              right={
                <span className="tnum text-caption text-ink-300">{form.prompt.length}/1200</span>
              }
              hint="建议包含空间类型、关键物品、角色与光线。"
            >
              <Textarea
                value={form.prompt}
                onChange={(event) => update('prompt', event.target.value)}
                placeholder={examplePrompt}
                maxLength={1200}
                className="min-h-[240px]"
              />
            </Field>
            <Field label="英文提示词" hint="填写后，生成服务会直接使用这里的内容。">
              <Textarea
                rows={4}
                maxLength={6000}
                value={englishPrompt}
                disabled={promptPreview.pending}
                onChange={(event) => setEnglishPrompt(event.target.value)}
              />
            </Field>
            <Button
              variant="outline"
              icon={<Sparkles />}
              disabled={!form.prompt.trim() || Boolean(busy)}
              loading={promptPreview.pending}
              onClick={() => void generateEnglishPrompt()}
            >
              整理为英文提示词
            </Button>
          </div>

          <div className="border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-label font-medium text-ink-700">场景预览</p>
              <Badge tone="neutral" className="border-dashed">
                预览
              </Badge>
            </div>
            <ScenePreview
              seed={`${form.sceneName}:${form.theme}:${form.prompt.slice(0, 40)}`}
              sceneType={form.sceneType}
              colorKey={form.sceneName}
              className="mt-2 aspect-[8/5] w-full rounded-lg"
            />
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

      <SceneAdjustment form={form} update={update} relations={relations} height="min-h-[80px]" />
    </div>
  )
}
