import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileText,
  ListChecks,
  Send,
} from 'lucide-react'
import { useAppData, useGoalMap, useLearnerMap } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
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
  Textarea,
} from '@/components/ui'
import { Alert, Badge } from '@/components/ui/feedback'
import {
  GoalStatusBadge,
  ProfileStatusBadge,
  ScriptStatusBadge,
} from '@/components/domain/StatusBadges'
import { SceneActions, SceneParameterFields } from '@/components/scenes/SceneFormFields'
import { sceneConfigFor, useSceneForm, type SceneForm } from '@/hooks/useSceneForm'
import { inVocab, profileDerived, unique } from '@/lib/profileDerived'
import { isSceneOnlyScript, latestProfileFor, matchesScript } from '@/lib/selectors'
import { cn, formatDate } from '@/lib/utils'
import type { AbilityProfile, TrainingScript } from '@/types'

/** 由能力画像融合快照派生场景元素，写入词严格取自共享词表。 */
function buildForm(
  script?: TrainingScript,
  goalTitle?: string,
  profile?: AbilityProfile,
): SceneForm {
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
  const { scripts, profiles } = useAppData()
  const learnerMap = useLearnerMap()
  const goalMap = useGoalMap()
  const [query, setQuery] = useState('')
  const { form, setForm, update, errors, setErrors, busy, save } = useSceneForm(() => buildForm())
  const [adjustOpen, setAdjustOpen] = useState(false)

  const script = scripts.find((item) => item.id === scriptId)
  const learner = script ? learnerMap.get(script.learnerId) : undefined
  const goal = script?.goalId ? goalMap.get(script.goalId) : undefined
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

  const sortedScripts = useMemo(() => {
    if (scriptId) return []
    return scripts.filter(item => {
      const owner = learnerMap.get(item.learnerId)
      return owner && owner.status !== 'archived' && (!item.goalId || goalMap.get(item.goalId)?.status !== 'archived')
    }).sort((a, b) =>
      Number(b.status === 'confirmed') - Number(a.status === 'confirmed') ||
      Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    )
  }, [scriptId, scripts, learnerMap, goalMap])
  const confirmedCount = useMemo(
    () => sortedScripts.reduce((count, item) => count + Number(item.status === 'confirmed'), 0),
    [sortedScripts],
  )
  const keyword = query.trim().toLowerCase()
  const pickerScripts = useMemo(() => keyword
    ? sortedScripts.filter((item) => matchesScript(item, keyword) ||
      learnerMap.get(item.learnerId)?.name.toLowerCase().includes(keyword))
    : sortedScripts, [keyword, learnerMap, sortedScripts])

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
              已确认脚本 <span className="font-medium text-ink-700">{confirmedCount}</span> 份
            </p>
          </div>
          {pickerScripts.length === 0 ? (
            <EmptyState
              icon={<FileText />}
              title={query ? '没有符合条件的训练脚本' : '还没有训练脚本'}
              description={
                query
                  ? '尝试调整搜索关键词。'
                  : '请先生成场景描述，再创建对应的 3D 场景。'
              }
              action={
                <Link to="/scripts/new">
                  <Button>生成场景描述</Button>
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-line">
              {pickerScripts.map((item) => {
                const itemLearner = learnerMap.get(item.learnerId)
                const itemGoal = item.goalId ? goalMap.get(item.goalId) : undefined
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

  if (!learner || learner.status === 'archived' || goal?.status === 'archived') {
    return (
      <EmptyState
        icon={<FileText />}
        title={goal?.status === 'archived' ? '关联目标已归档' : '学员档案不可用，请先恢复档案或更换脚本'}
        action={<Link to="/scenes/script"><Button variant="outline">重新选择脚本</Button></Link>}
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

  const saveTask = (submit: boolean) => save({
    sourceType: 'script',
    sceneName: form.sceneName.trim(),
    scenePurpose: form.scenePurpose.trim(),
    learnerId: script.learnerId,
    trainingGoalId: script.goalId,
    scriptId: script.id,
    sceneConfig: sceneConfigFor(form, script.sceneConfig.theme),
  }, submit)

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
            <SceneActions busy={busy} onSave={saveTask} submitLabel="生成对应场景" />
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
                    data-scene-field="sceneName"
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
                <SceneParameterFields form={form} update={update} />
              </div>
            )}
          </div>
        </div>

        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line p-5">
              <p className="text-label font-medium text-ink-700">本次场景配置</p>
              <Badge tone="neutral">{form.sceneType}</Badge>
            </div>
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
  const { services, applyTask, learners } = useAppData()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [sceneName, setSceneName] = useState(() => `${script.name} · 3D 场景`)
  const [pending, setPending] = useState(false)
  const [prompt, setPrompt] = useState<string>()
  const [promptError, setPromptError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [translationRequest, setTranslationRequest] = useState<{ prompt: string }>()
  const [translationResult, setTranslationResult] = useState<{
    request: { prompt: string }
    translation?: string
    error?: string
  }>()
  const translatePending = Boolean(
    translationRequest && translationResult?.request !== translationRequest,
  )
  const translationCurrent = Boolean(
    translationResult?.translation && translationResult.request.prompt === prompt?.trim(),
  )

  useEffect(() => {
    const controller = new AbortController()
    setPromptError('')
    void services.scripts.scenePrompt(script.id, controller.signal).then(({ prompt: value }) => {
      if (controller.signal.aborted) return
      setPrompt(value)
      setTranslationRequest({ prompt: value.trim() })
    }).catch((cause) => {
      if (!controller.signal.aborted) setPromptError(errorMessage(cause))
    })
    return () => controller.abort()
  }, [services, script.id, reloadToken])

  useEffect(() => {
    if (!translationRequest) return
    const controller = new AbortController()
    void services.tasks.translatePrompt(translationRequest.prompt, controller.signal).then(({ translation }) => {
      if (controller.signal.aborted) return
      setTranslationResult({ request: translationRequest, translation })
    }).catch((cause) => {
      if (controller.signal.aborted) return
      setTranslationResult({ request: translationRequest, error: errorMessage(cause) })
    })
    return () => controller.abort()
  }, [services, translationRequest])

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !sceneName.trim() || !prompt?.trim()) return
    setPending(true)
    try {
      const task = await services.tasks.create(
        { sourceType: 'script', scriptId: script.id, sceneName: sceneName.trim(), prompt: prompt.trim(), promptMode: 'verbatim' },
        { submit: true },
      )
      applyTask(task)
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
            <Field
              label="中文参考"
              hint={
                translationResult?.translation && !translationCurrent
                  ? '英文已修改，可以更新中文参考。'
                  : '可用中文核对场景，生成时以英文提示词为准。'
              }
              error={translatePending ? undefined : translationResult?.error}
              right={(
                <Button
                  size="sm"
                  variant="outline"
                  loading={translatePending}
                  disabled={pending || !prompt?.trim() || translationCurrent}
                  onClick={() => {
                    const value = prompt?.trim()
                    if (value) setTranslationRequest({ prompt: value })
                  }}
                >
                  更新中文
                </Button>
              )}
            >
              <Textarea
                readOnly
                lang="zh-CN"
                aria-busy={translatePending}
                value={translationResult?.translation ?? ''}
                placeholder={translatePending ? '正在翻译场景描述…' : '英文提示词加载后会显示中文参考'}
                className="bg-ink-50/60"
              />
            </Field>
            <Field
              label="最终提示词（英文）"
              required
              hint="默认提取脚本场景的简短英文描述。修改只用于本次场景任务。"
            >
              <Textarea
                value={prompt ?? ''}
                maxLength={6000}
                disabled={pending || prompt === undefined}
                lang="en"
                onChange={(event) => setPrompt(event.target.value)}
                placeholder={promptError ? '场景提示词读取失败' : '正在读取脚本提示词…'}
              />
            </Field>
            {promptError && (
              <Alert
                tone="danger"
                title="无法读取最终提示词"
                description={promptError}
                action={(
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPromptError('')
                      setReloadToken((value) => value + 1)
                    }}
                  >
                    重试
                  </Button>
                )}
              />
            )}
            <div className="flex justify-end">
              <Button type="submit" icon={<Send />} loading={pending} disabled={pending || !sceneName.trim() || !prompt?.trim()}>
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
