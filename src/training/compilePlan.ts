import type {
  InteractionSpec,
  SceneBlueprint,
  SceneTrainingPlan,
  TrainingScriptLike,
  TrainingStepPlan,
} from '@/types/training'
import { canonicalObservationKeys, DEFAULT_OBSERVATION_KEYS } from './observationKeys'
import { blueprintForScene, cloneBlueprint } from './plans/scene-blueprints'

const nowISO = () => new Date().toISOString()

function stepText(step: TrainingScriptLike['steps'][number]): string {
  return [step.title, step.prompt, step.expectedBehavior, step.completion].join(' ')
}

function anchorForStep(text: string, blueprint: SceneBlueprint): string {
  const anchorIds = new Set(blueprint.anchors.map((anchor) => anchor.id))
  const pick = (id: string, fallback: string) => (anchorIds.has(id) ? id : fallback)
  const fallback = blueprint.defaultAnchorId ?? blueprint.anchors[0]?.id ?? 'entry'

  if (/情绪|生气|着急|难过|平静|深呼吸|休息|安抚/.test(text)) {
    return pick('quiet', fallback)
  }
  if (/等待|轮流|轮次|坐在座位|保持/.test(text)) {
    return pick('desk', fallback)
  }
  if (/回顾|结束|总结|做到了哪一步/.test(text)) {
    return pick('desk', fallback)
  }
  if (/请求|帮助|举手|老师|表达|说出|问/.test(text)) {
    return pick('teacher', fallback)
  }
  if (/门口|进入教室|离开|出去|出门/.test(text)) {
    return pick('door', fallback)
  }
  if (/进入|安定|观察|周围|看看/.test(text)) {
    return pick('entry', fallback)
  }
  return fallback
}

function interactionForStep(text: string, anchorId: string): InteractionSpec {
  if (/等待|轮流|轮次/.test(text)) {
    return {
      kind: 'wait',
      waitMs: 5000,
      successFeedback: '你在等待时保持了安静。',
      retryFeedback: '我们再来一次，先安静等一会儿。',
    }
  }
  if (anchorId === 'entry' || /进入|观察|看看/.test(text)) {
    return {
      kind: 'look',
      successFeedback: '你观察了场景，很好。',
    }
  }
  return {
    kind: 'therapist_record',
  }
}

function fallbackObservationKeys(text: string): string[] {
  if (/等待|轮流|轮次/.test(text)) return ['等待时的表现', '需要的提示次数']
  if (/请求|帮助|表达|说出|举手/.test(text)) return ['主动表达次数', '需要的提示次数']
  if (/回顾|结束|总结/.test(text)) return ['参与度与停留时间', '完成步骤的顺序']
  if (/情绪|生气|着急|难过|平静/.test(text)) return ['情绪变化', '回应时的情绪状态']
  return [...DEFAULT_OBSERVATION_KEYS]
}

function hotspotIdsForAnchor(blueprint: SceneBlueprint, anchorId: string): string[] {
  return blueprint.hotspots
    .filter((hotspot) => hotspot.anchorId === anchorId)
    .map((hotspot) => hotspot.id)
}

function compileStep(
  step: TrainingScriptLike['steps'][number],
  blueprint: SceneBlueprint,
): TrainingStepPlan {
  const text = stepText(step)
  const anchorId = anchorForStep(text, blueprint)
  return {
    stepId: step.id,
    title: step.title || '训练步骤',
    anchorId,
    hotspotIds: hotspotIdsForAnchor(blueprint, anchorId),
    interaction: interactionForStep(text, anchorId),
    promptText:
      step.prompt?.trim() ||
      `请尝试${step.expectedBehavior?.trim() || step.title || '完成当前步骤'}。`,
    observationKeys: canonicalObservationKeys(
      step.observationPoints,
      fallbackObservationKeys(text),
    ),
  }
}

/**
 * 把训练脚本编译成场景训练计划。
 * 规则版：从步骤的标题/提示语/预期行为推断锚点和交互类型；
 * 治疗师在“编排”界面确认/修改后保存。
 */
export function compileTrainingPlan(input: {
  script: TrainingScriptLike
  blueprint?: SceneBlueprint
  compiledFrom?: SceneTrainingPlan['compiledFrom']
}): SceneTrainingPlan {
  const blueprint = cloneBlueprint(
    input.blueprint ?? blueprintForScene(input.script.sceneConfig.sceneType),
  )
  const steps = input.script.steps.map((step) => compileStep(step, blueprint))
  const timestamp = nowISO()

  return {
    version: 1,
    compiledFrom: input.compiledFrom ?? 'script',
    anchors: blueprint.anchors,
    hotspots: blueprint.hotspots,
    steps,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

/**
 * 文本/图片入口没有脚本时，生成一个最小可用的“场景观察”计划。
 * 真正开始训练仍然建议关联训练脚本；这里只保证资产可以完成编排。
 */
export function compileObservationPlan(sceneType: string): SceneTrainingPlan {
  const blueprint = cloneBlueprint(blueprintForScene(sceneType))
  const anchorId = blueprint.defaultAnchorId ?? blueprint.anchors[0]?.id ?? 'entry'
  const timestamp = nowISO()
  return {
    version: 1,
    compiledFrom: 'elements',
    anchors: blueprint.anchors,
    hotspots: blueprint.hotspots,
    steps: [
      {
        stepId: 'observe-scene',
        title: '进入情境',
        anchorId,
        hotspotIds: hotspotIdsForAnchor(blueprint, anchorId),
        interaction: { kind: 'look', successFeedback: '你观察了场景，很好。' },
        promptText: '先看看周围有什么，找到和训练目标有关的物品。',
        observationKeys: ['参与度与停留时间'],
      },
    ],
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

/** 标定后更新锚点，保留其余计划内容。 */
export function updatePlanAnchor(
  plan: SceneTrainingPlan,
  anchorId: string,
  patch: Partial<SceneTrainingPlan['anchors'][number]>,
): SceneTrainingPlan {
  return {
    ...plan,
    anchors: plan.anchors.map((anchor) =>
      anchor.id === anchorId ? { ...anchor, ...patch } : anchor,
    ),
    updatedAt: nowISO(),
  }
}
