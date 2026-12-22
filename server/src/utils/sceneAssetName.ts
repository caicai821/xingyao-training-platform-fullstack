const spaces: Array<[RegExp, string]> = [
  [/幼儿园|幼儿教室|\b(kindergarten|preschool|nursery)\s+(classroom|room)\b/i, '幼儿园教室'],
  [/小学课堂|小学教室|\bprimary (school )?classroom\b/i, '小学课堂'],
  [/感统室|感统训练室|\bsensory (gym|room)\b/i, '感统训练室'],
  [/教室|课堂|\bclassroom\b/i, '教室'],
  [/图书馆|阅览室|\b(library|reading room)\b/i, '阅览室'],
  [/超市|便利店|小卖部|\b(supermarket|grocery store|convenience store|shop aisle)\b/i, '社区超市'],
  [/客厅|\b(living room|lounge)\b/i, '客厅'],
  [/厨房|\bkitchen\b/i, '厨房'],
  [/卧室|\bbedroom\b/i, '卧室'],
  [/诊室|诊所|\b(clinic|consultation room)\b/i, '诊室'],
  [/社区活动室|社区活动中心|\bcommunity (room|hall|cent(?:er|re))\b/i, '社区活动室'],
  [/活动角|\bactivity (corner|nook)\b/i, '室内活动角'],
  [/活动室|工作室|\b(activity room|workshop|studio)\b/i, '活动室'],
  [/操场|\b(playground|schoolyard)\b/i, '操场'],
  [/公园|\bpark\b/i, '公园'],
  [/温室|\bgreenhouse\b/i, '温室'],
  [/庭院|花园|\b(garden|courtyard)\b/i, '花园'],
  [/海滩|沙滩|\b(beach|shoreline)\b/i, '海边沙滩'],
  [/森林|林地|\b(forest|woodland)\b/i, '林地'],
  [/草地|田野|\b(meadow|grassland|farmland)\b/i, '田野'],
  [/溪流|小溪|\b(creek|stream)\b/i, '小溪'],
  [/街道|街巷|\b(street|alley)\b/i, '街巷'],
  [/飞船舱|太空舱|\b(spaceship cabin|space station)\b/i, '飞船舱'],
]
const areas: Array<[RegExp, string]> = [
  [/阅读角|读书角|图书角|阅读区|\b(reading|book) (corner|nook|area)\b/i, '阅读角'],
  [/安静角|休息角|冷静角|\b(quiet|calm|rest) (corner|area|nook)\b/i, '休息角'],
  [/游戏角|游戏区|积木角|\b(play|block) (corner|area|station)\b/i, '游戏区'],
  [/材料领取区|材料领取台|\bmaterials? (pickup|collection) (area|station|table)\b/i, '材料领取区'],
  [/活动桌|材料桌|材料托盘|\b(activity table|materials? (table|tray)|table (with|holding) (a )?tray|tray (of|with) (?:(?:common|shared|craft|art) )?(?:materials|supplies))\b/i, '材料桌'],
  [/低层货架|低货架|\b(low shelf|low shelves|low shelving)\b/i, '低货架区'],
  [/收银台|\b(checkout counter|cash register)\b/i, '收银区'],
  [/窗边.{0,4}书桌|靠窗.{0,4}书桌|\bdesk (beside|by|near|under) (a |the )?window\b/i, '靠窗书桌'],
  [/木桥|\bwooden bridge\b/i, '木桥'],
  [/石桥|\bstone bridge\b/i, '石桥'],
  [/白板|黑板|\b(whiteboard|blackboard)\b/i, '板书区'],
  [/书架|书柜|\b(bookshelf|bookcase)\b/i, '书架区'],
  [/低桌|矮桌|\blow (?:wooden )?table\b/i, '低桌区'],
]
const genericName = /^(?:其他自定义|自定义场景|自定义|场景|3D\s*场景|新建场景|图生场景|文生场景)$/i
const taskSuffix = /\s*[·・\-—]\s*(?:3D\s*)?场景\s*$/i
function findLabel(text: string, entries: Array<[RegExp, string]>) {
  return entries.find(([pattern]) => pattern.test(text))?.[1]
}
export function generatedSceneAssetName({ prompt, sceneType, sceneName, keyElements }: {
  prompt: string
  sceneType: string
  sceneName: string
  keyElements?: unknown
}) {
  const description = (prompt ?? '').normalize('NFKC')
    .replace(/(?:^|[,;，；。]\s*|\b)(?:no|without|avoid|没有|不要|避免)(?:\s+|(?=[\p{Script=Han}]))[^,;，；。.!?]*/giu, '')
  const type = sceneType?.trim()
  const space = findLabel(description, spaces) ?? (type && !genericName.test(type) ? type : undefined)
  const configuredElements = Array.isArray(keyElements) ? keyElements.join('、') : ''
  const area = findLabel(description, areas) ?? findLabel(configuredElements, areas)
  if (space && area && !space.includes(area))
    return space + ' · ' + area
  const contentName = space ?? area
  if (contentName)
    return contentName
  const title = sceneName.trim().replace(taskSuffix, '').trim()
  return !title || genericName.test(title) || /训练脚本|能力画像/.test(title) ? '自定义场景' : title
}
