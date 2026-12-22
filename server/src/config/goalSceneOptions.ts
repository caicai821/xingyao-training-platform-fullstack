/** 表单与服务端共用选项。存储选项值，生成时使用对应的固定描述。 */
export const GOAL_SCENE_FIELDS = [
  {
    key: 'venue',
    label: '练习场所',
    options: [
      { value: 'classroom', label: '教室活动区', text: '布置有教具柜和活动桌的教室活动区' },
      { value: 'playroom', label: '室内游戏区', text: '布置有地垫、玩具架和开放活动空间的室内游戏区' },
      { value: 'living-room', label: '家庭客厅', text: '布置有沙发、矮桌和日常物品的家庭客厅' },
      { value: 'dining-area', label: '家庭用餐区', text: '布置有餐桌、座椅、餐具和置物台的用餐区' },
      { value: 'supermarket', label: '社区超市', text: '布置有低层货架、购物篮和服务台的小型超市' },
      { value: 'playground', label: '户外游乐区', text: '布置有步道、休息长椅和简单游乐设施的户外活动区' },
      { value: 'quiet-corner', label: '安静休息区', text: '布置有软座、简单置物架和自然光的安静休息区' },
    ],
  },
  {
    key: 'layout',
    label: '空间布置',
    options: [
      { value: 'individual', label: '独立操作台', text: '设置一张便于单人操作的低矮桌台，练习物件集中陈列' },
      { value: 'shared-table', label: '共用活动桌', text: '设置两处可面向同一组材料的座位，共用材料放在桌面中央' },
      { value: 'zones', label: '多个活动区', text: '将空间划分为两到三个可辨认的活动区，区域间留出短而清楚的通道' },
      { value: 'route', label: '清晰行走路线', text: '设置连续、无遮挡的短路线，起点与终点各设一个清楚的参照物' },
      { value: 'storage', label: '取放与归位区', text: '设置取用台和独立的归位格，待操作物品与已归位物品分区摆放' },
    ],
  },
  {
    key: 'visualCue',
    label: '视觉线索',
    options: [
      { value: 'illustrations', label: '图示卡', text: '用无文字图示卡标出练习物件或区域' },
      { value: 'colors', label: '颜色区分', text: '用一致的颜色对照区分要操作的物件和收纳位置' },
      { value: 'sequence', label: '顺序图卡', text: '将无文字的顺序图卡按操作先后排成一列' },
      { value: 'floor-markers', label: '地面标记', text: '在地面加入简单色块或图形，标出等待点或移动方向' },
    ],
  },
  {
    key: 'stimulation',
    label: '环境干扰',
    options: [
      { value: 'low', label: '低干扰', text: '使用柔和均匀的光线，减少背景杂物，仅突出关键物件' },
      { value: 'daily', label: '日常环境', text: '使用自然光和常见日常陈设，保持目标区域容易辨认' },
      { value: 'moderate', label: '少量背景变化', text: '加入少量非目标物品作为视觉干扰，保持练习区域和动线清晰' },
    ],
  },
] as const

export type GoalSceneField = (typeof GOAL_SCENE_FIELDS)[number]['key']
export type GoalSceneOptions = Partial<Record<GoalSceneField, string>>

export function selectedGoalSceneOptions(value: unknown) {
  if (value === null || typeof value !== 'object') return []
  const selections = value as GoalSceneOptions
  return GOAL_SCENE_FIELDS.flatMap(({ key, label, options }) => {
    const option = options.find((entry) => entry.value === selections[key])
    return option ? [{ field: label, label: option.label, text: option.text }] : []
  })
}
