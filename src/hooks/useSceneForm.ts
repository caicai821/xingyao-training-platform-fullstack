import { readDraft, useDraftKey, writeDraft } from './useDraftKey'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useSceneTaskRelations } from '@/components/scenes/SceneTaskRelations'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { inVocab, profileDerived } from '@/lib/profileDerived'
import { latestProfileFor } from '@/lib/selectors'
import type { ImageReference, SceneConfig, SceneGenerationInput } from '@/types'
import { errorMessage } from './useAsyncAction'

export interface SceneForm extends Omit<SceneConfig, 'theme'> {
  sceneName: string
  scenePurpose: string
}

export interface DescriptionForm extends SceneForm {
  englishPrompt: string
  previousEnglishPrompt?: string
  image?: ImageReference
  theme: string
  prompt: string
}

export function sceneConfigFor(form: SceneForm, theme?: string): SceneConfig {
  return {
    theme,
    sceneType: form.sceneType,
    complexity: form.complexity,
    visualStyle: inVocab(form.visualStyle, 'visualStyle'),
    sensoryPrefs: inVocab(form.sensoryPrefs, 'sensoryPrefs'),
    keyElements: inVocab(form.keyElements, 'keyElements'),
    avoidElements: inVocab(form.avoidElements, 'avoidElements'),
    characters: form.characters,
  }
}

type FormErrors = Record<string, string>

export function useSceneForm<T extends SceneForm>(initial: () => T, draftKey?: string, invalidRelation = false, draftId?: string) {
  const { services, applyTask } = useAppData()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [form, setForm] = useState(() => (draftKey && readDraft<T>(draftKey)) || initial())
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (draftKey) writeDraft(draftKey, form)
  }, [draftKey, form])
  const [errors, setErrors] = useState<FormErrors>({})
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null)

  function update<K extends keyof T & string>(key: K, value: T[K]) {
    setForm(previous => ({
      ...previous, [key]: value,
      ...(key === 'prompt' && 'englishPrompt' in previous && previous.englishPrompt
        ? { previousEnglishPrompt: previous.englishPrompt, englishPrompt: '' } : {}),
    }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: '' }))
  }

  async function save(input: SceneGenerationInput, submit: boolean) {
    if (invalidRelation) {
      toast({ tone: 'error', title: '原关联已不可用，请重新选择学员或目标' })
      return
    }
    const { sourceType } = input
    const nextErrors: FormErrors = {}
    if (!input.sceneName) nextErrors.sceneName = '请填写场景名称'
    if (submit && sourceType === 'text' && !input.prompt) nextErrors.prompt = '请填写场景描述或英文提示词'
    if (submit && sourceType === 'image' && !input.imageReferences?.length) nextErrors.image = '请先上传一张参考图片'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      document.querySelector<HTMLElement>('[data-scene-field="' + Object.keys(nextErrors)[0] + '"]')?.focus()
      toast({ tone: 'error', title: '请检查场景信息' })
      return
    }

    setBusy(submit ? 'submit' : 'draft')
    try {
      const task = await services.tasks.create(input, { submit, draftId })
      if (draftKey) writeDraft(draftKey)
      applyTask(task)
      if (!mounted.current) return
      toast(submit ? {
        title: sourceType === 'image' ? '图像场景任务已提交' : '场景任务已提交',
        description: sourceType === 'script' ? '任务已关联训练脚本，可在详情中查看生成进度。' : '可在任务详情中查看生成进度。',
      } : {
        title: sourceType === 'text' ? '场景配置草稿已保存' : '场景草稿已保存',
        description: sourceType === 'image' ? '可在任务详情中补充图片后提交。' : '可在任务详情中提交生成。',
      })
      navigate(`/scenes/tasks/${task.id}`)
    } catch (cause) {
      toast({ tone: 'error', title: '提交失败', description: errorMessage(cause) })
    } finally {
      setBusy(null)
    }
  }

  return { form, setForm, update, errors, setErrors, busy, save }
}

/** 文本和图片共用关联信息与画像派生值，保留各自的默认场景类型。 */
export function useDescriptionForm(sourceType: 'text' | 'image') {
  const [searchParams] = useSearchParams()
  const { learners, goals, scripts, profiles, tasks } = useAppData()
  const draftId = searchParams.get('draft') || undefined
  const draft = draftId ? tasks.find(item => item.id === draftId && item.status === 'draft' && item.sourceType === sourceType) : undefined
  const relations = useSceneTaskRelations(searchParams, learners, goals, scripts)
  const { learner, goal, script } = relations
  const derived = useMemo(
    () => profileDerived(learner ? latestProfileFor(profiles, learner.id) : undefined),
    [profiles, learner],
  )
  const requestedLearner = searchParams.get('learner')
  const invalidRelation = Boolean((draftId && !draft) || relations.invalid)
  const draftKey = useDraftKey('scene', sourceType, draftId ?? '', draft?.updatedAt ?? '', requestedLearner || learner?.id || '',
    searchParams.get('goal') || goal?.id || '', searchParams.get('script') || '')
  const sameOwner = draft && draft.learnerId === learner?.id && draft.trainingGoalId === goal?.id
  const editor = useSceneForm<DescriptionForm>(() => ({
    sceneName: sameOwner ? draft.sceneName : '', englishPrompt: sameOwner && draft.verbatimPrompt ? draft.prompt ?? '' : '',
    scenePurpose: goal?.title ?? '', theme: goal?.title ?? '',
    prompt: sameOwner ? (draft.verbatimPrompt ? '' : draft.prompt ?? '') : script?.scenarioSummary ?? '',
    sceneType: script?.sceneConfig.sceneType ?? (sourceType === 'text' ? '幼儿园教室' : '安静休息区'),
    complexity: script?.sceneConfig.complexity ?? '简洁',
    visualStyle: derived?.visualStyle ?? [], sensoryPrefs: derived?.sensoryPrefs ?? [],
    keyElements: derived?.keyElements ?? [], avoidElements: derived?.avoidElements ?? [], characters: '',
    ...(sameOwner ? {
      ...draft.sceneConfig, theme: draft.sceneConfig.theme ?? '', scenePurpose: draft.scenePurpose,
      image: draft.imageReferences[0],
    } : {}),
  }), draftKey, invalidRelation, draftId)
  const { form } = editor

  const payload = {
    sourceType,
    sceneName: form.sceneName.trim(),
    scenePurpose: form.scenePurpose.trim(),
    prompt: form.prompt.trim(),
    learnerId: learner?.id,
    trainingGoalId: goal?.id,
    scriptId: script?.id,
    sceneConfig: sceneConfigFor(form, form.theme.trim() || undefined),
  }

  return { ...editor, relations, derived, learners, payload, standalone: searchParams.get('standalone') === '1' }
}
