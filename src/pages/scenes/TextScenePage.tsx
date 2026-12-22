import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, Save, Send, Sparkles } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Button,
  Field,
  Input,
  SectionCard,
  Select,
  TagInput,
  Textarea,
} from '@/components/ui'
import { Badge } from '@/components/ui/feedback'
import { ScenePreview } from '@/components/domain/ScenePreview'
import {
  COMPLEXITY_OPTIONS,
  SCENE_ELEMENT_VOCAB,
  SCENE_TYPES,
} from '@/lib/constants'
import { inVocab, profileDerived } from '@/lib/profileDerived'
import { latestProfileFor } from '@/lib/selectors'
import { cn } from '@/lib/utils'
import type { SceneComplexity, SceneGenerationInput } from '@/types'

const examplePrompt =
  '创建一个安静、布局简洁的幼儿园教室场景，空间中包含点心桌、书架、玩具收纳区和一名教师角色。场景用于练习向老师表达自己的需求，环境中尽量减少无关的视觉元素。'

/** 场景适配字段由画像派生，折叠模块仅允许人工微调任务参数。 */
interface TextSceneForm {
  sceneName: string
  scenePurpose: string
  theme: string
  prompt: string
  sceneType: string
  complexity: SceneComplexity
  visualStyle: string[]
  sensoryPrefs: string[]
  keyElements: string[]
  avoidElements: string[]
  characters: string
}

const emptyForm: TextSceneForm = {
  sceneName: '',
  scenePurpose: '',
  theme: '',
  prompt: '',
  sceneType: '幼儿园教室',
  complexity: '简洁',
  visualStyle: [],
  sensoryPrefs: [],
  keyElements: [],
  avoidElements: [],
  characters: '',
}

export default function TextScenePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { learners, goals, scripts, profiles, services, refreshAll } = useAppData()
  const { toast } = useToast()

  // 独立场景仅使用表单内容，常规任务继续从训练上下文带入关联信息。
  const standalone = searchParams.get('standalone') === '1'
  const queryLearnerId = searchParams.get('learner') ?? ''
  const queryGoalId = searchParams.get('goal') ?? ''
  const queryScriptId = searchParams.get('script') ?? ''

  const learner = useMemo(
    () => {
      if (standalone) return undefined
      return (
        learners.find((item) => item.id === queryLearnerId) ??
        [...learners].sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        )[0]
      )
    },
    [learners, queryLearnerId, standalone],
  )
  const goal = useMemo(
    () => {
      if (standalone) return undefined
      return (
        goals.find((item) => item.id === queryGoalId) ??
        [...goals]
          .filter((item) => item.learnerId === learner?.id)
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0]
      )
    },
    [goals, queryGoalId, learner?.id, standalone],
  )
  const script = useMemo(
    () => {
      if (standalone) return undefined
      return (
        scripts.find((item) => item.id === queryScriptId) ??
        [...scripts]
          .filter((item) => item.learnerId === learner?.id && item.status === 'confirmed')
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0]
      )
    },
    [scripts, queryScriptId, learner?.id, standalone],
  )
  const profile = learner ? latestProfileFor(profiles, learner.id) : undefined
  const derived = useMemo(() => profileDerived(profile), [profile?.fusionId])

  const [form, setForm] = useState<TextSceneForm>(emptyForm)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [englishPrompt, setEnglishPrompt] = useState('')
  const promptPreview = useAsyncAction()

  // 上下文与画像就绪后自动带入，主界面无需用户填写适配信息
  useEffect(() => {
    setForm((previous) => ({
      ...previous,
      scenePurpose: previous.scenePurpose || goal?.title || '',
      theme: previous.theme || goal?.title || '',
      prompt: previous.prompt || script?.scenarioSummary || '',
      sceneType: script?.sceneConfig.sceneType ?? previous.sceneType,
      complexity: script?.sceneConfig.complexity ?? previous.complexity,
      visualStyle: derived?.visualStyle ?? previous.visualStyle,
      sensoryPrefs: derived?.sensoryPrefs ?? previous.sensoryPrefs,
      keyElements: derived?.keyElements ?? previous.keyElements,
      avoidElements: derived?.avoidElements ?? previous.avoidElements,
    }))
  }, [goal?.id, script?.id, derived?.fusionId])

  const update = <K extends keyof TextSceneForm>(key: K, value: TextSceneForm[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: '' }))
  }

  const validate = (forSubmit: boolean) => {
    const nextErrors: Record<string, string> = {}
    if (!form.sceneName.trim()) nextErrors.sceneName = '请填写场景名称'
    if (forSubmit && !form.prompt.trim() && !englishPrompt.trim()) nextErrors.prompt = '请填写场景描述或英文提示词'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      toast({ tone: 'error', title: '请检查场景信息' })
      return false
    }
    return true
  }

  const sceneConfig: NonNullable<SceneGenerationInput['sceneConfig']> = {
    theme: form.theme.trim() || undefined,
    sceneType: form.sceneType,
    complexity: form.complexity,
    visualStyle: inVocab(form.visualStyle, 'visualStyle'),
    sensoryPrefs: inVocab(form.sensoryPrefs, 'sensoryPrefs'),
    keyElements: inVocab(form.keyElements, 'keyElements'),
    avoidElements: inVocab(form.avoidElements, 'avoidElements'),
    characters: form.characters,
  }

  const generateEnglishPrompt = async () => {
    try {
      const { prompt } = await promptPreview.run(() => services.tasks.previewPrompt(form.prompt.trim(), sceneConfig))
      setEnglishPrompt(prompt)
    } catch (cause) {
      toast({ tone: 'error', title: '提示词整理失败', description: errorMessage(cause) })
    }
  }

  const saveTask = async (submit: boolean) => {
    if (!validate(submit)) return
    setBusy(submit ? 'submit' : 'draft')
    try {
      const payload: SceneGenerationInput = {
        sourceType: 'text',
        sceneName: form.sceneName.trim(),
        scenePurpose: form.scenePurpose.trim(),
        prompt: englishPrompt.trim() || form.prompt.trim(),
        promptMode: englishPrompt.trim() ? 'verbatim' : undefined,
        learnerId: learner?.id,
        trainingGoalId: goal?.id,
        scriptId: script?.id,
        sceneConfig,
      }
      const task = await services.tasks.create(payload, { submit })
      await refreshAll(true)
      toast({
        title: submit ? '场景任务已提交' : '场景配置草稿已保存',
        description: submit ? '可在任务详情中查看生成进度。' : '可在任务详情中提交生成。',
      })
      navigate(`/scenes/tasks/${task.id}`)
    } catch (cause) {
      toast({ tone: 'error', title: '提交失败', description: errorMessage(cause) })
    } finally {
      setBusy(null)
    }
  }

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
        actions={
          <>
            <Button
              variant="outline"
              icon={<Save />}
              onClick={() => saveTask(false)}
              loading={busy === 'draft'}
              disabled={busy === 'submit' || promptPreview.pending}
            >
              保存草稿
            </Button>
            <Button
              icon={<Send />}
              onClick={() => saveTask(true)}
              loading={busy === 'submit'}
              disabled={busy === 'draft' || promptPreview.pending}
            >
              提交生成
            </Button>
          </>
        }
      />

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

      <SectionCard
        title="调整场景参数"
        description="默认采用画像派生值，展开后可按需微调。"
        actions={
          <Button
            size="sm"
            variant="ghost"
            icon={
              <ChevronDown
                className={cn('transition-transform', adjustOpen && 'rotate-180')}
              />
            }
            onClick={() => setAdjustOpen((previous) => !previous)}
          >
            {adjustOpen ? '收起' : '展开'}
          </Button>
        }
        contentClassName={adjustOpen ? undefined : 'hidden'}
      >
        {adjustOpen && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="场景用途">
                <Input
                  value={form.scenePurpose}
                  onChange={(event) => update('scenePurpose', event.target.value)}
                  maxLength={40}
                />
              </Field>
              <Field label="场景主题">
                <Input
                  value={form.theme}
                  onChange={(event) => update('theme', event.target.value)}
                  maxLength={50}
                />
              </Field>
              <Field label="场景类型">
                <Select
                  value={form.sceneType}
                  onChange={(event) => update('sceneType', event.target.value)}
                >
                  {SCENE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="环境复杂程度">
                <div className="flex gap-2">
                  {COMPLEXITY_OPTIONS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => update('complexity', option as SceneComplexity)}
                      className={cn(
                        'flex-1 rounded-lg border px-2 py-2 text-label transition',
                        form.complexity === option
                          ? 'border-brand-300 bg-brand-50 font-medium text-brand-700'
                          : 'border-line text-ink-500 hover:border-brand-200',
                      )}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="视觉风格">
                <TagInput
                  value={form.visualStyle}
                  onChange={(value) => update('visualStyle', value)}
                  suggestions={[...SCENE_ELEMENT_VOCAB.visualStyle]}
                />
              </Field>
              <Field label="感官与环境偏好">
                <TagInput
                  value={form.sensoryPrefs}
                  onChange={(value) => update('sensoryPrefs', value)}
                  suggestions={[...SCENE_ELEMENT_VOCAB.sensoryPrefs]}
                />
              </Field>
              <Field label="关键环境元素">
                <TagInput
                  value={form.keyElements}
                  onChange={(value) => update('keyElements', value)}
                  suggestions={[...SCENE_ELEMENT_VOCAB.keyElements]}
                />
              </Field>
              <Field label="需要避免的环境元素">
                <TagInput
                  value={form.avoidElements}
                  onChange={(value) => update('avoidElements', value)}
                  suggestions={[...SCENE_ELEMENT_VOCAB.avoidElements]}
                />
              </Field>
            </div>
            <Field label="场景角色需求">
              <Textarea
                value={form.characters}
                onChange={(event) => update('characters', event.target.value)}
                className="min-h-[80px]"
              />
            </Field>
          </div>
        )}
      </SectionCard>

      <SectionCard title="关联信息" description="由当前训练上下文自动带入。">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            ['关联学员', learner?.name ?? '未关联'],
            ['训练目标', goal?.title ?? '未关联'],
            ['训练脚本', script?.name ?? '未关联'],
          ].map(([label, value]) => (
            <div key={label}>
              <p className="text-caption text-ink-400">{label}</p>
              <p className="mt-0.5 text-label text-ink-700">{value}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  )
}
