import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useSceneTaskRelations } from '@/components/scenes/SceneTaskRelations'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { inVocab, profileDerived } from '@/lib/profileDerived'
import { latestProfileFor } from '@/lib/selectors'
import type { SceneConfig, SceneGenerationInput } from '@/types'
import { errorMessage } from './useAsyncAction'

export interface SceneForm extends Omit<SceneConfig, 'theme'> {
  sceneName: string
  scenePurpose: string
}

export interface DescriptionForm extends SceneForm {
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

export function useSceneForm<T extends SceneForm>(initial: () => T) {
  const { services, applyTask } = useAppData()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<FormErrors>({})
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null)

  function update<K extends keyof T & string>(key: K, value: T[K]) {
    setForm((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: '' }))
  }

  async function save(input: SceneGenerationInput, submit: boolean) {
    const { sourceType } = input
    const nextErrors: FormErrors = {}
    if (!input.sceneName) nextErrors.sceneName = '请填写场景名称'
    if (submit && sourceType === 'text' && !input.prompt) nextErrors.prompt = '请填写场景描述或英文提示词'
    if (submit && sourceType === 'image' && !input.imageReferences?.length) nextErrors.image = '请先上传一张参考图片'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      toast({ tone: 'error', title: '请检查场景信息' })
      return
    }

    setBusy(submit ? 'submit' : 'draft')
    try {
      const task = await services.tasks.create(input, { submit })
      applyTask(task)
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
  const { learners, goals, scripts, profiles } = useAppData()
  const relations = useSceneTaskRelations(searchParams, learners, goals, scripts)
  const { learner, goal, script } = relations
  const derived = useMemo(
    () => profileDerived(learner ? latestProfileFor(profiles, learner.id) : undefined),
    [profiles, learner],
  )
  const editor = useSceneForm<DescriptionForm>(() => ({
    sceneName: '', scenePurpose: '', theme: '', prompt: '',
    sceneType: sourceType === 'text' ? '幼儿园教室' : '安静休息区',
    complexity: '简洁',
    visualStyle: [], sensoryPrefs: [], keyElements: [], avoidElements: [], characters: '',
  }))
  const { form, setForm } = editor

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
  }, [goal?.id, script?.id, derived?.fusionId, setForm])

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
