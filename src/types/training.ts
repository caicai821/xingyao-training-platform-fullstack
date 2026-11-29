/**
 * 训练运行时的场景包与训练计划类型。
 *
 * 设计原则：
 * - 场景来源（生成 / 实景 / 混合）与渲染表示（全景 / 3DGS / GLB）解耦；
 * - 训练运行时只消费 SceneTrainingPlan，不关心场景由哪个模型生成；
 * - 所有交互都可由治疗师控制，儿童端不依赖键盘移动。
 */

export type SceneSource = 'generated' | 'captured' | 'hybrid'
export type SceneRepresentation = 'panorama' | '3dgs' | 'glb'

export type PromptLevel = 0 | 1 | 2 | 3 | 4 | 5

export type TrainingStepResultValue =
  | 'independent'
  | 'prompted'
  | 'not_completed'
  | 'abandoned'

export interface CameraAnchor {
  id: string
  label: string
  /** 水平角，弧度；全景模式下以初始朝向为 0 */
  yaw: number
  /** 俯仰角，弧度；向上为正 */
  pitch: number
  /** 垂直视野角，度 */
  fov: number
  /** 3DGS/GLB 模式的世界坐标；缺省时由舞台按包围盒自动取景 */
  position?: [number, number, number]
  /** 3DGS/GLB 模式的注视点 */
  lookAt?: [number, number, number]
  description?: string
}

export type HotspotKind = 'person' | 'object' | 'place' | 'card'

export interface SceneHotspot {
  id: string
  anchorId: string
  label: string
  kind: HotspotKind
  /** 屏幕空间坐标，0–1；Phase 1 全景/平面模式使用 */
  x: number
  y: number
  /** 世界坐标，3DGS/GLB 模式使用；Phase 2 启用 */
  position?: [number, number, number]
  targetId?: string
}

export type InteractionKind =
  | 'look'
  | 'tap_target'
  | 'choose_card'
  | 'wait'
  | 'sequence'
  | 'therapist_record'

export interface InteractionOption {
  id: string
  label: string
  correct?: boolean
}

export interface InteractionSpec {
  kind: InteractionKind
  targetId?: string
  options?: InteractionOption[]
  waitMs?: number
  successFeedback?: string
  retryFeedback?: string
}

export interface TrainingStepPlan {
  stepId: string
  title: string
  anchorId: string
  hotspotIds: string[]
  interaction: InteractionSpec
  promptText: string
  /** 规范观察点键，必须来自 OBSERVATION_TO_DIMENSION */
  observationKeys: string[]
}

export interface SceneTrainingPlan {
  version: 1
  compiledFrom: 'script' | 'elements' | 'manual'
  anchors: CameraAnchor[]
  hotspots: SceneHotspot[]
  steps: TrainingStepPlan[]
  createdAt: string
  updatedAt: string
  /** 纯观察场景：不播放语音提示，步骤不显示对话文本 */
  ttsDisabled?: boolean
  /** 场景模型的朝向修正，单位：度；[x, y, z] */
  sceneRotation?: [number, number, number]
  /** 旋转围绕的世界坐标点；缺省为原点 */
  scenePivot?: [number, number, number]
}

export interface SceneBlueprint {
  id: string
  sceneTypes: string[]
  anchors: CameraAnchor[]
  hotspots: SceneHotspot[]
  defaultAnchorId?: string
}

export interface TrainingStepResult {
  stepId: string
  stepTitle: string
  startedAt: string
  endedAt: string
  latencyMs: number
  helpLevel: PromptLevel
  result: TrainingStepResultValue
  note: string
}

export type TrainingSessionStatus = 'completed' | 'abandoned'

export interface TrainingSessionSummary {
  id: string
  scriptId: string
  assetId: string
  learnerId: string
  startedAt: string
  endedAt: string
  status: TrainingSessionStatus
  results: TrainingStepResult[]
  completedSteps: number
  totalSteps: number
  independentRate: number
  averageHelpLevel: number
  durationMs: number
}

export interface ScenePackage {
  id: string
  assetId: string
  source: SceneSource
  representation: SceneRepresentation
  environmentUrl?: string
  proxyUrl?: string
  plan: SceneTrainingPlan
  actor?: {
    id: string
    label: string
    videoUrl?: string
    anchorId?: string
  }
}

/** 训练编译器只需要脚本的结构，不直接依赖 TrainingScript，避免类型循环。 */
export interface TrainingScriptLike {
  id: string
  learnerId: string
  name: string
  objective: string
  scenarioSummary: string
  steps: Array<{
    id: string
    title: string
    trigger: string
    prompt: string
    expectedBehavior: string
    completion: string
    observationPoints: string[]
  }>
  sceneConfig: {
    sceneType: string
    theme: string
    complexity: string
    promptStyle: string
  }
}

/** 场景资产的结构子集，供编译器和训练运行时使用。 */
export interface SceneAssetLike {
  id: string
  name: string
  sceneType: string
  sourceType: string
  representation?: SceneRepresentation
  planJson?: SceneTrainingPlan
  previewUrl?: string
  sceneUrl?: string
  sceneFileUrl?: string
}
