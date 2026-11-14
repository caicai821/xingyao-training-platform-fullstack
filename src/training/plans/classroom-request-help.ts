import type { SceneTrainingPlan, TrainingScriptLike } from '@/types/training'
import { compileTrainingPlan } from '../compilePlan'
import { CLASSROOM_BLUEPRINT } from './scene-blueprints'

/**
 * 试点：在课堂中主动请求帮助。
 * 场景锚点与热区来自 CLASSROOM_BLUEPRINT，步骤由脚本编译；
 * 治疗师在编排界面按实际生成的画面微调 yaw/pitch/fov 和热区位置。
 */
export function compileClassroomRequestHelpPlan(
  script: TrainingScriptLike,
): SceneTrainingPlan {
  return compileTrainingPlan({
    script,
    blueprint: CLASSROOM_BLUEPRINT,
    compiledFrom: 'script',
  })
}

export { CLASSROOM_BLUEPRINT }
