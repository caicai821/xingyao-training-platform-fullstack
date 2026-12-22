import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileText,
  ListChecks,
  Save,
  Send,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchInput,
  SectionCard,
  Select,
  TagInput,
  Textarea,
} from '@/components/ui'
import { Alert, Badge } from '@/components/ui/feedback'
import {
  GoalStatusBadge,
  ProfileStatusBadge,
  ScriptStatusBadge,
} from '@/components/domain/StatusBadges'
import { ScenePreview } from '@/components/domain/ScenePreview'
import {
  COMPLEXITY_OPTIONS,
  SCENE_ELEMENT_VOCAB,
  SCENE_TYPES,
} from '@/lib/constants'
import { inVocab, profileDerived, unique } from '@/lib/profileDerived'
import { isSceneOnlyScript, latestProfileFor } from '@/lib/selectors'
import { cn, formatDate } from '@/lib/utils'
import type {
  AbilityProfile,
  SceneComplexity,
  SceneGenerationInput,
  TrainingScript,
} from '@/types'

interface ScriptSceneForm {
  sceneName: string
  scenePurpose: string
  sceneType: string
  complexity: SceneComplexity
  visualStyle: string[]
  sensoryPrefs: string[]
  keyElements: string[]
  avoidElements: string[]
  characters: string
}

/** 由能力画像融合快照派生场景元素，写入词严格取自共享词表。 */
function buildForm(
  script?: TrainingScript,
  goalTitle?: string,
  profile?: AbilityProfile,
): ScriptSceneForm {
  if (!script) {
    return {
      sceneName: '',
      scenePurpose: '',
      sceneType: '幼儿园教室',
      complexity: '适中',
      visualStyle: [],
      sensoryPrefs: [],
      keyElements: [],
      avoidElements: [],
      characters: '',
    }
  }
  const derived = profileDerived(profile)
  return {
    sceneName: `${script.name} · 3D 场景`,
    scenePurpose: goalTitle || script.sceneConfig.theme,
    sceneType: script.sceneConfig.sceneType,
    complexity: script.sceneConfig.complexity,
    visualStyle: derived?.visualStyle ?? ['自然柔和'],
    sensoryPrefs: inVocab(
      unique([...(script.sceneConfig.environmentPrefs ?? []), ...(derived?.sensoryPrefs ?? [])]),
      'sensoryPrefs',
    ),
    keyElements: inVocab(
      unique([...script.environmentElements, ...(derived?.keyElements ?? [])]),
      'keyElements',
    ),
    avoidElements: inVocab(
      unique([...(script.sceneConfig.avoidElements ?? []), ...(derived?.avoidElements ?? [])]),
      'avoidElements',
    ),
    characters: '保留脚本中的教师与学员角色，位置与环境保持自然、简洁。',
  }
}

export default function ScriptScenePage() {
  const { scriptId } = useParams()
  const navigate = useNavigate()
  const { scripts, learners, goals, profiles, services, refreshAll } = useAppData()
  const { toast } = useToast()

  const [query, setQuery] = useState('')
  const [form, setForm] = useState<ScriptSceneForm>(() => buildForm())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null)
  const [adjustOpen, setAdjustOpen] = useState(false)

  const script = scripts.find((item) => item.id === scriptId)
  const learner = script ? learners.find((item) => item.id === script.learnerId) : undefined
  const goal = script ? goals.find((item) => item.id === script.goalId) : undefined
  const profile = learner ? latestProfileFor(profiles, learner.id) : undefined
  const derivedScene = useMemo(
    () => profileDerived(profile),
    [profile?.fusionId],
  )

  useEffect(() => {
    if (script && !isSceneOnlyScript(script)) {
      setForm(buildForm(script, goal?.title, profile))
      setErrors({})
    }
  }, [script?.id, goal?.title, profile?.fusionId])

  const confirmedScripts = useMemo(
    () => scripts.filter((item) => item.status === 'confirmed'),
    [scripts],
  )
  const pickerScripts = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return [...scripts]
      .sort((a, b) => {
        if (a.status === 'confirmed' && b.status !== 'confirmed') return -1
        if (b.status === 'confirmed' && a.status !== 'confirmed') return 1
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      })
      .filter((item) => {
        if (!keyword) return true
        const learnerName = learners.find((entry) => entry.id === item.learnerId)?.name ?? ''
        return [item.name, item.code, item.objective, learnerName]
          .some((value) => value.toLowerCase().includes(keyword))
      })
  }, [learners, query, scripts])

  const update = <K extends keyof ScriptSceneForm>(key: K, value: ScriptSceneForm[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: '' }))
  }

  if (!scriptId) {
    return (
      <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
        <PageHeader
          title="从训练脚本创建场景"
          description="选择一份可用于生成 3D 场景的训练脚本。"
          breadcrumbs={[
            { label: '3D 场景生成', to: '/scenes' },
            { label: '从训练脚本创建' },
          ]}
          actions={
            <Link to="/scripts">
              <Button variant="outline" icon={<FileText />}>
                训练脚本列表
              </Button>
            </Link>
          }
        />
        <Card>
          <div className="flex flex-col gap-3 border-b border-line p-5 sm:flex-row sm:items-center">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="搜索脚本名称、编号或学员"
              className="w-full sm:max-w-sm"
            />
            <p className="text-label text-ink-400 sm:ml-auto">
              已确认脚本 <span className="font-medium text-ink-700">{confirmedScripts.length}</span> 份
            </p>
          </div>
          {pickerScripts.length === 0 ? (
            <EmptyState
              icon={<FileText />}
              title={query ? '没有符合条件的训练脚本' : '还没有训练脚本'}
              description={
                query
                  ? '尝试调整搜索关键词。'
                  : '请先生成训练脚本，再创建对应的 3D 场景。'
              }
              action={
                <Link to="/scripts/new">
                  <Button>生成训练脚本</Button>
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-line">
              {pickerScripts.map((item) => {
                const itemLearner = learners.find((entry) => entry.id === item.learnerId)
                const itemGoal = goals.find((entry) => entry.id === item.goalId)
                const confirmed = item.status === 'confirmed'
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-600">
                      <FileText className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-label font-medium text-ink-800">{item.name}</p>
                        <ScriptStatusBadge status={item.status} />
                      </div>
                      <p className="mt-0.5 text-caption text-ink-400">
                        {item.code} · {itemLearner?.name ?? '未关联学员'} · {item.steps.length} 个步骤 ·
                        更新于 {formatDate(item.updatedAt)}
                      </p>
                      <p className="mt-1 truncate text-caption text-ink-500">
                        {itemGoal?.title ?? item.objective}
                      </p>
                    </div>
                    {confirmed ? (
                      <Button
                        size="sm"
                        icon={<ArrowRight />}
                        onClick={() => navigate(`/scenes/script/${item.id}`)}
                      >
                        选择此脚本
                      </Button>
                    ) : (
                      <Link to={`/scripts/${item.id}`}>
                        <Button size="sm" variant="outline">
                          先确认脚本
                        </Button>
                      </Link>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      </div>
    )
  }

  if (!script) {
    return (
      <EmptyState
        icon={<FileText />}
        title="未找到该训练脚本"
        description="脚本可能已被移除，或链接地址不正确。"
        action={
          <Link to="/scenes/script">
            <Button variant="outline">重新选择脚本</Button>
          </Link>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  if (script.status !== 'confirmed') {
    return (
      <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
        <PageHeader
          title="从训练脚本创建场景"
          description={script.name}
          breadcrumbs={[
            { label: '3D 场景生成', to: '/scenes' },
            { label: '从训练脚本创建', to: '/scenes/script' },
            { label: script.name },
          ]}
          actions={
            <Link to={`/scripts/${script.id}`}>
              <Button variant="outline">查看训练脚本</Button>
            </Link>
          }
        />
        <Alert
          tone="warning"
          title="该脚本尚未确认"
          description="只有确认后的训练脚本才能创建对应的 3D 场景任务。请先在脚本详情中检查内容并确认。"
          action={
            <Link to={`/scripts/${script.id}`}>
              <Button size="sm">去确认脚本</Button>
            </Link>
          }
        />
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            <ScriptStatusBadge status={script.status} />
            <Badge tone="neutral">{script.code}</Badge>
            <Badge tone="neutral">v{script.version}</Badge>
          </div>
          <p className="mt-3 text-label leading-7 text-ink-600">{script.scenarioSummary}</p>
        </Card>
      </div>
    )
  }

  if (isSceneOnlyScript(script)) return <PromptScriptScene key={script.id} script={script} />

  const validate = () => {
    const nextErrors: Record<string, string> = {}
    if (!form.sceneName.trim()) nextErrors.sceneName = '请填写场景名称'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      toast({ tone: 'error', title: '请检查场景信息' })
      return false
    }
    return true
  }

  const saveTask = async (submit: boolean) => {
    if (!validate()) return
    setBusy(submit ? 'submit' : 'draft')
    try {
      const payload: SceneGenerationInput = {
        sourceType: 'script',
        sceneName: form.sceneName.trim(),
        scenePurpose: form.scenePurpose.trim(),
        learnerId: script.learnerId,
        trainingGoalId: script.goalId,
        scriptId: script.id,
        sceneConfig: {
          theme: script.sceneConfig.theme,
          sceneType: form.sceneType,
          complexity: form.complexity,
          visualStyle: inVocab(form.visualStyle, 'visualStyle'),
          sensoryPrefs: inVocab(form.sensoryPrefs, 'sensoryPrefs'),
          keyElements: inVocab(form.keyElements, 'keyElements'),
          avoidElements: inVocab(form.avoidElements, 'avoidElements'),
          characters: form.characters,
        },
      }
      const task = await services.tasks.create(payload, { submit })
      await refreshAll(true)
      toast({
        title: submit ? '场景任务已提交' : '场景草稿已保存',
        description: submit ? '任务已关联训练脚本，可在详情中查看生成进度。' : '可在任务详情中提交生成。',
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
        title="从训练脚本创建 3D 场景"
        description="系统已自动带入脚本名称、训练目标、情境描述与关键环境元素。"
        breadcrumbs={[
          { label: '3D 场景生成', to: '/scenes' },
          { label: '从训练脚本创建', to: '/scenes/script' },
          { label: script.name },
        ]}
        meta={<ScriptStatusBadge status={script.status} />}
        actions={
          <>
            <Link to={`/scripts/${script.id}`}>
              <Button variant="outline">查看训练脚本</Button>
            </Link>
            <Button
              variant="outline"
              icon={<Save />}
              onClick={() => saveTask(false)}
              loading={busy === 'draft'}
              disabled={busy === 'submit'}
            >
              保存草稿
            </Button>
            <Button
              icon={<Send />}
              onClick={() => saveTask(true)}
              loading={busy === 'submit'}
              disabled={busy === 'draft'}
            >
              生成对应场景
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-600">
                  <ListChecks className="size-4" />
                </span>
                <div>
                  <h2 className="text-title font-semibold text-ink-900">脚本自动带入信息</h2>
                  <p className="mt-0.5 text-caption text-ink-400">
                    {script.code} · v{script.version} · 更新于 {formatDate(script.updatedAt)}
                  </p>
                </div>
              </div>
              <Badge tone="success">
                <CheckCircle2 className="size-3" />
                已确认脚本
              </Badge>
            </div>
            <div className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {[
                ['脚本名称', script.name],
                ['训练目标', goal?.title ?? script.objective],
                ['关联学员', learner ? `${learner.name}（${learner.code}）` : '未关联'],
                ['训练主题', script.sceneConfig.theme],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-caption text-ink-400">{label}</p>
                  <p className="mt-0.5 text-label font-medium text-ink-800">{value}</p>
                </div>
              ))}
              <div className="sm:col-span-2">
                <p className="text-caption text-ink-400">情境说明</p>
                <p className="mt-0.5 text-label leading-6 text-ink-600">{script.scenarioSummary}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-caption text-ink-400">关键环境元素</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {script.environmentElements.map((item) => (
                    <Badge key={item} tone="neutral">
                      {item}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-4 rounded-lg border border-line bg-ink-50/40 p-3">
              <p className="text-caption font-medium text-ink-600">训练步骤（{script.steps.length} 个）</p>
              <ol className="mt-2 space-y-1.5">
                {script.steps.map((step, index) => (
                  <li key={step.id} className="flex gap-2 text-caption leading-5 text-ink-500">
                    <span className="tnum w-4 shrink-0 text-ink-400">{index + 1}.</span>
                    {step.title}
                  </li>
                ))}
              </ol>
            </div>
          </Card>

          <SectionCard title="场景描述与配置">
            <div className="space-y-4">
              <p className="text-caption leading-[18px] text-ink-400">
                适配信息由能力画像派生 · 当前关注
                <span className="ml-1 text-ink-600">{derivedScene?.focusLabels.join('、') ?? '待生成画像'}</span>
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="场景名称" required error={errors.sceneName}>
                  <Input
                    value={form.sceneName}
                    onChange={(event) => update('sceneName', event.target.value)}
                    maxLength={40}
                  />
                </Field>
              </div>
            </div>
          </SectionCard>

          <div className="rounded-xl border border-line">
            <button
              type="button"
              onClick={() => setAdjustOpen((previous) => !previous)}
              className="flex w-full items-center justify-between gap-2 p-5 text-left"
            >
              <span>
                <span className="block text-label font-medium text-ink-700">调整场景参数</span>
                <span className="mt-0.5 block text-caption text-ink-400">
                  默认采用脚本与画像派生值，展开后可按需微调
                </span>
              </span>
              <ChevronDown
                className={cn(
                  'size-4 shrink-0 text-ink-400 transition-transform',
                  adjustOpen && 'rotate-180',
                )}
              />
            </button>
            {adjustOpen && (
              <div className="space-y-4 border-t border-line p-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="场景用途">
                    <Input
                      value={form.scenePurpose}
                      onChange={(event) => update('scenePurpose', event.target.value)}
                      maxLength={40}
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
                    className="min-h-[76px]"
                  />
                </Field>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line p-5">
              <p className="text-label font-medium text-ink-700">场景预览</p>
              <Badge tone="neutral" className="border-dashed">
                预览
              </Badge>
            </div>
            <ScenePreview
              seed={`${script.id}:${form.sceneName}`}
              sceneType={form.sceneType}
              colorKey={form.sceneName}
              className="aspect-[8/5] w-full"
            />
            <div className="space-y-2.5 p-5 text-label">
              <div className="flex justify-between gap-3">
                <span className="text-ink-400">关联学员</span>
                <span className="text-ink-700">{learner?.name ?? '—'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-ink-400">能力画像</span>
                <ProfileStatusBadge status={profile?.status ?? 'none'} />
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-ink-400">训练目标</span>
                <span className="max-w-[170px] truncate text-right text-ink-700">
                  {goal?.title ?? '—'}
                </span>
              </div>
              {goal && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-ink-400">目标状态</span>
                  <GoalStatusBadge status={goal.status} />
                </div>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-3">
              {learner && <Avatar name={learner.name} size="md" />}
              <div className="min-w-0">
                <p className="text-label font-medium text-ink-800">
                  {learner ? `${learner.name} · ${learner.code}` : '未关联学员'}
                </p>
                <p className="mt-0.5 text-caption text-ink-400">
                  {goal?.category ?? '未关联训练目标'}
                </p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={`/scripts/${script.id}`}>
                <Button size="sm" variant="outline">
                  查看脚本
                </Button>
              </Link>
              {learner && (
                <Link to={`/profiles/${learner.id}`}>
                  <Button size="sm" variant="ghost">
                    能力画像
                  </Button>
                </Link>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

function PromptScriptScene({ script }: { script: TrainingScript }) {
  const { services, refreshAll, learners } = useAppData()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [sceneName, setSceneName] = useState(() => `${script.name} · 3D 场景`)
  const [prompt, setPrompt] = useState('')
  const [promptStatus, setPromptStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [translation, setTranslation] = useState<{ source: string; text: string }>()
  const translate = useAsyncAction()
  const [pending, setPending] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void services.scripts.scenePrompt(script.id, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setPrompt(result.prompt)
      setPromptStatus('ready')
    }).catch(() => {
      if (!controller.signal.aborted) setPromptStatus('error')
    })
    return () => controller.abort()
  }, [script.id, services])

  async function readTranslation() {
    try {
      const result = await translate.run(() => services.tasks.translatePrompt(prompt))
      setTranslation({ source: prompt, text: result.translation })
    } catch (cause) {
      toast({ tone: 'error', title: '无法读取中文参考', description: errorMessage(cause) })
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !sceneName.trim() || !prompt.trim()) return
    setPending(true)
    try {
      const task = await services.tasks.create(
        { sourceType: 'script', scriptId: script.id, sceneName: sceneName.trim(), prompt: prompt.trim(), promptMode: 'verbatim' },
        { submit: true },
      )
      await refreshAll(true)
      navigate(`/scenes/tasks/${task.id}`)
    } catch (error) {
      toast({ tone: 'error', title: '场景任务提交失败', description: errorMessage(error) })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="w-full space-y-5">
      <PageHeader
        title="从训练脚本生成 3D 场景"
        breadcrumbs={[{ label: '训练脚本', to: '/scripts' }, { label: script.code, to: `/scripts/${script.id}` }, { label: '生成场景' }]}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <SectionCard title="场景信息">
          <form onSubmit={submit} className="space-y-4">
            <Field label="场景名称" required>
              <Input value={sceneName} disabled={pending} onChange={(event) => setSceneName(event.target.value)} maxLength={200} />
            </Field>
            <Field label="英文提示词" required hint="修改仅用于本次场景生成。">
              <Textarea
                value={prompt}
                rows={5}
                maxLength={6000}
                disabled={promptStatus === 'loading'}
                placeholder={promptStatus === 'loading' ? '正在读取脚本提示词' : '填写场景描述'}
                onChange={(event) => setPrompt(event.target.value)}
              />
            </Field>
            {promptStatus === 'error' && <Alert tone="warning" title="脚本提示词读取失败，可以手动填写。" />}
            <Button type="button" variant="outline" loading={translate.pending} disabled={!prompt.trim()} onClick={() => void readTranslation()}>
              查看中文参考
            </Button>
            {translation?.source === prompt && (
              <p className="text-body leading-7 text-ink-600">{translation.text}</p>
            )}
            <div className="flex justify-end">
              <Button type="submit" icon={<Send />} loading={pending} disabled={pending || !sceneName.trim() || !prompt.trim()}>
                生成 3D 场景
              </Button>
            </div>
          </form>
        </SectionCard>
        <SectionCard title="关联训练脚本" icon={<FileText />}>
          <Link className="text-body font-medium text-brand-700 hover:underline" to={`/scripts/${script.id}`}>{script.name}</Link>
          <dl className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
            <div>
              <dt className="text-caption text-ink-500">学员</dt>
              <dd className="mt-1 text-body text-ink-800">{learners.find((learner) => learner.id === script.learnerId)?.name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-caption text-ink-500">生成方式</dt>
              <dd className="mt-1 text-body text-ink-800">{script.source === 'profile' ? '按能力画像生成' : '按训练目标生成'}</dd>
            </div>
          </dl>
        </SectionCard>
      </div>
    </div>
  )
}
