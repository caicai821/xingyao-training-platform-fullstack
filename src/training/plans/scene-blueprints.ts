import type { SceneBlueprint } from '@/types/training'

const CLASSROOM_ANCHORS = [
  { id: 'entry', label: '教室门口', yaw: 0, pitch: 0, fov: 72 },
  { id: 'teacher', label: '老师位置', yaw: -0.62, pitch: 0.02, fov: 55 },
  { id: 'desk', label: '自己的课桌', yaw: 0.18, pitch: -0.16, fov: 62 },
  { id: 'door', label: '教室门', yaw: Math.PI, pitch: 0, fov: 66 },
  { id: 'board', label: '黑板', yaw: 0, pitch: 0.12, fov: 58 },
  { id: 'quiet', label: '安静角', yaw: 1.1, pitch: -0.04, fov: 60 },
]

const CLASSROOM_HOTSPOTS = [
  { id: 'teacher', anchorId: 'teacher', label: '老师', kind: 'person' as const, x: 0.62, y: 0.42 },
  { id: 'help-card', anchorId: 'desk', label: '求助卡', kind: 'card' as const, x: 0.38, y: 0.66 },
  { id: 'desk', anchorId: 'desk', label: '课桌', kind: 'object' as const, x: 0.5, y: 0.62 },
  { id: 'door', anchorId: 'door', label: '教室门', kind: 'place' as const, x: 0.5, y: 0.45 },
  { id: 'board', anchorId: 'board', label: '黑板', kind: 'object' as const, x: 0.5, y: 0.35 },
  { id: 'quiet', anchorId: 'quiet', label: '安静角', kind: 'place' as const, x: 0.55, y: 0.5 },
]

export const CLASSROOM_BLUEPRINT: SceneBlueprint = {
  id: 'classroom',
  sceneTypes: ['小学课堂', '幼儿园教室', '教室'],
  anchors: CLASSROOM_ANCHORS,
  hotspots: CLASSROOM_HOTSPOTS,
  defaultAnchorId: 'entry',
}

export const LIVING_ROOM_BLUEPRINT: SceneBlueprint = {
  id: 'living-room',
  sceneTypes: ['家庭客厅'],
  anchors: [
    { id: 'entry', label: '客厅入口', yaw: 0, pitch: 0, fov: 72 },
    { id: 'sofa', label: '沙发区', yaw: -0.7, pitch: -0.08, fov: 60 },
    { id: 'table', label: '茶几', yaw: 0.15, pitch: -0.2, fov: 62 },
    { id: 'door', label: '房门', yaw: Math.PI, pitch: 0, fov: 66 },
    { id: 'quiet', label: '安静角', yaw: 1.0, pitch: -0.04, fov: 60 },
  ],
  hotspots: [
    { id: 'sofa', anchorId: 'sofa', label: '沙发', kind: 'object', x: 0.58, y: 0.55 },
    { id: 'table', anchorId: 'table', label: '茶几', kind: 'object', x: 0.46, y: 0.62 },
    { id: 'door', anchorId: 'door', label: '房门', kind: 'place', x: 0.5, y: 0.45 },
    { id: 'quiet', anchorId: 'quiet', label: '安静角', kind: 'place', x: 0.55, y: 0.5 },
  ],
  defaultAnchorId: 'entry',
}

export const SUPERMARKET_BLUEPRINT: SceneBlueprint = {
  id: 'supermarket',
  sceneTypes: ['社区超市'],
  anchors: [
    { id: 'entry', label: '超市入口', yaw: 0, pitch: 0, fov: 72 },
    { id: 'shelf', label: '货架', yaw: -0.55, pitch: -0.08, fov: 60 },
    { id: 'checkout', label: '收银台', yaw: 0.55, pitch: -0.02, fov: 58 },
    { id: 'door', label: '出口', yaw: Math.PI, pitch: 0, fov: 66 },
  ],
  hotspots: [
    { id: 'shelf', anchorId: 'shelf', label: '货架', kind: 'object', x: 0.56, y: 0.5 },
    { id: 'checkout', anchorId: 'checkout', label: '收银台', kind: 'place', x: 0.5, y: 0.5 },
    { id: 'door', anchorId: 'door', label: '出口', kind: 'place', x: 0.5, y: 0.45 },
  ],
  defaultAnchorId: 'entry',
}

export const PARK_BLUEPRINT: SceneBlueprint = {
  id: 'park',
  sceneTypes: ['户外公园'],
  anchors: [
    { id: 'entry', label: '公园入口', yaw: 0, pitch: 0, fov: 74 },
    { id: 'bench', label: '长椅', yaw: -0.6, pitch: -0.08, fov: 60 },
    { id: 'playground', label: '游乐区', yaw: 0.55, pitch: -0.05, fov: 62 },
    { id: 'path', label: '小路', yaw: Math.PI, pitch: 0, fov: 68 },
  ],
  hotspots: [
    { id: 'bench', anchorId: 'bench', label: '长椅', kind: 'object', x: 0.55, y: 0.55 },
    { id: 'playground', anchorId: 'playground', label: '游乐区', kind: 'place', x: 0.5, y: 0.48 },
    { id: 'path', anchorId: 'path', label: '小路', kind: 'place', x: 0.5, y: 0.55 },
  ],
  defaultAnchorId: 'entry',
}

export const GENERIC_BLUEPRINT: SceneBlueprint = {
  id: 'generic',
  sceneTypes: ['其他自定义'],
  anchors: [
    { id: 'front', label: '正前方', yaw: 0, pitch: 0, fov: 72 },
    { id: 'left', label: '左侧', yaw: -0.8, pitch: 0, fov: 66 },
    { id: 'right', label: '右侧', yaw: 0.8, pitch: 0, fov: 66 },
    { id: 'back', label: '身后', yaw: Math.PI, pitch: 0, fov: 68 },
  ],
  hotspots: [],
  defaultAnchorId: 'front',
}

const BLUEPRINTS = [
  CLASSROOM_BLUEPRINT,
  LIVING_ROOM_BLUEPRINT,
  SUPERMARKET_BLUEPRINT,
  PARK_BLUEPRINT,
  GENERIC_BLUEPRINT,
]

export function blueprintForScene(sceneType: string): SceneBlueprint {
  const text = (sceneType || '').trim()
  return (
    BLUEPRINTS.find((blueprint) => blueprint.sceneTypes.some((item) => text.includes(item))) ??
    GENERIC_BLUEPRINT
  )
}

export function cloneBlueprint(blueprint: SceneBlueprint): SceneBlueprint {
  return structuredClone(blueprint)
}
