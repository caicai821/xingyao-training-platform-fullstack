import type { ScriptStep, TrainingScript } from '@/types'

const NOW = '2026-11-14T10:00:00.000Z'

const steps: ScriptStep[] = [
  {
    id: 'demo-step-1',
    title: '进入情境',
    trigger: '学员进入场景并安定下来后',
    prompt: '“小满，今天我们在教室里练习向老师请求帮助。先看看桌上有什么。”',
    expectedBehavior: '观察场景，保持停留，愿意跟随引导',
    completion: '停留 5 秒并看向桌面',
    observationPoints: ['参与度与停留时间', '进入场景的表现'],
  },
  {
    id: 'demo-step-2',
    title: '发现困难',
    trigger: '学员观察桌面后',
    prompt: '“看看桌上的图卡，哪一张表示你需要帮助？”',
    expectedBehavior: '指向求助卡，或看向老师',
    completion: '在 3–5 秒内做出指向或看向',
    observationPoints: ['目标行为出现的次数', '提示次数'],
  },
  {
    id: 'demo-step-3',
    title: '主动表达',
    trigger: '学员看向老师后',
    prompt: '“如果你需要帮助，可以举手，看着老师，说：老师，我需要帮助。”',
    expectedBehavior: '举手并说出短句',
    completion: '完成一次举手或短句表达',
    observationPoints: ['主动表达次数', '提示次数'],
  },
  {
    id: 'demo-step-4',
    title: '等待回应',
    trigger: '学员完成表达后',
    prompt: '“说完后，等一等老师走过来。”',
    expectedBehavior: '保持等待 3–5 秒，并在老师回应后继续',
    completion: '等待 3–5 秒并回应',
    observationPoints: ['等待时的表现', '回应时的情绪状态'],
  },
  {
    id: 'demo-step-5',
    title: '回顾与结束',
    trigger: '完成等待后',
    prompt: '“刚才你做到了哪一步？我们一起看看。”',
    expectedBehavior: '指出至少一个完成的步骤',
    completion: '指出一个步骤',
    observationPoints: ['回顾时的参与度', '能否指出完成的步骤'],
  },
]

/** 演示脚本：不依赖后端数据，用于先走通“全景 + 治疗师控制”的训练流程。 */
export const DEMO_SCRIPT: TrainingScript = {
  id: 'demo-script-request-help',
  code: 'DEMO-001',
  learnerId: 'demo-learner',
  goalId: 'demo-goal',
  name: '演示 · 在课堂中主动请求帮助',
  objective: '在课堂情境中练习发现困难、举手表达、等待回应和简单回顾。',
  scenarioSummary:
    '以小学课堂为情境，桌上放求助卡；治疗师用视觉提示卡和口头提示引导学员完成一次请求帮助的完整流程。',
  status: 'confirmed',
  version: 1,
  preparation: [
    '提前说明今天只练习一次请求帮助',
    '确认孩子能看到桌面上的求助卡',
    '准备 3–5 秒等待时间，不催促',
  ],
  environmentElements: ['课桌', '求助卡', '老师', '教室门'],
  steps,
  sceneAdaptation: '保持低干扰、光线稳定；镜头只在锚点之间移动，不开放自由 WASD。',
  cautions: [
    '孩子出现明显不适或持续回避时，暂停并给予缓冲时间',
    '提示语保持简短，一次只呈现一个步骤',
    '不把训练结果当作临床诊断',
  ],
  sceneConfig: {
    theme: '课堂请求帮助',
    sceneType: '小学课堂',
    complexity: '适中',
    stepCount: steps.length,
    duration: 10,
    promptStyle: '视觉提示卡',
    environmentPrefs: ['减少视觉干扰', '空间动线清晰'],
    avoidElements: ['突发噪音', '拥挤的人群'],
  },
  createdAt: NOW,
  updatedAt: NOW,
  history: [],
  generatedBy: 'mock',
  isDemo: true,
  confirmedAt: NOW,
}

export const DEMO_LEARNER_NAME = '小满（演示）'
export const DEMO_PANORAMA_URL = '/demo/classroom-panorama.jpg'

export function createDemoScript(): TrainingScript {
  return structuredClone(DEMO_SCRIPT)
}
