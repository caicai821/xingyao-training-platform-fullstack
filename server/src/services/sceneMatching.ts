type Concept = { label: string; aliases: string[] }

const groups = [
  {
    title: '场景空间',
    concepts: [
      { label: '教室', aliases: ['课堂', '上课', '教学空间'] },
      { label: '小学课堂', aliases: ['小学教室', '小学班级', '小学生上课'] },
      { label: '幼儿园教室', aliases: ['幼儿园', '幼儿教室', '幼儿活动室'] },
      { label: '家庭客厅', aliases: ['客厅', '居家', '在家里', '家里', '家庭环境'] },
      { label: '安静休息区', aliases: ['休息区', '安静角', '冷静角', '休息角'] },
      { label: '感统训练室', aliases: ['感统室', '感觉统合训练室', '感觉统合教室'] },
      { label: '阅读空间', aliases: ['阅读区', '阅览室', '图书角', '读书角', '阅读室', '读书的地方', '看书', '读书'] },
      { label: '商店', aliases: ['超市', '便利店', '小卖部'] },
      { label: '户外活动区', aliases: ['户外', '操场', '公园', '室外活动'] },
      { label: '活动游戏区', aliases: ['游戏区', '游戏角'] },
    ],
  },
  {
    title: '训练目标',
    concepts: [
      { label: '轮流互动', aliases: ['轮流', '轮替', '轮流发言', '一个一个来'] },
      { label: '表达与交流', aliases: ['表达', '沟通', '开口交流', '对话', '交流'] },
      { label: '主动求助', aliases: ['请求帮助', '寻求帮助', '请人帮忙'] },
      { label: '同伴合作', aliases: ['合作游戏', '小组合作', '一起完成任务'] },
      { label: '多步指令', aliases: ['连续三步任务', '多步骤任务', '按步骤完成'] },
      { label: '生活自理', aliases: ['餐前准备', '整理物品', '穿衣练习'] },
      { label: '兴趣引导', aliases: ['兴趣材料', '保持学习参与', '从兴趣入手'] },
      { label: '情绪识别', aliases: ['辨认情绪', '情绪辨认', '看表情', '识别表情', '辨认表情', '情绪表达与识别', '识别并表达基本情绪'] },
      { label: '情绪表达', aliases: ['表达情绪', '表达基本情绪', '表达感受', '说出感受', '情绪命名'] },
      { label: '情绪练习', aliases: ['情绪', '练习表情', '感受练习'] },
      { label: '休息放松', aliases: ['休息', '放松', '歇一会', '缓一缓', '冷静一下'] },
      { label: '活动过渡', aliases: ['过渡', '过渡提示', '活动切换', '换活动', '转换活动'] },
      { label: '感统活动', aliases: ['感统', '感觉统合', '感统训练'] },
      { label: '自由探索', aliases: ['场景探索', '到处看看', '随便看看', '四处看看', '环视'] },
      { label: '物品识别', aliases: ['认东西', '认物', '认识物品', '辨认物品', '物品辨认'] },
    ],
  },
  {
    title: '感官偏好',
    concepts: [
      { label: '安静', aliases: ['安静一点', '清静', '不吵', '安静点', '不太吵', '不那么吵', '少一点噪音', '降低背景噪音'] },
      { label: '柔和光照', aliases: ['柔和自然光', '柔和光线', '不刺眼', '柔光', '光线柔和'] },
      { label: '低视觉干扰', aliases: ['减少视觉干扰', '低干扰', '视觉刺激少'] },
      { label: '低饱和配色', aliases: ['低饱和', '配色柔和', '浅色调'] },
      { label: '明亮', aliases: ['亮堂', '敞亮', '光线好', '光线充足', '自然光充足', '采光好', '亮一点'] },
    ],
  },
  {
    title: '环境与风格',
    concepts: [
      { label: '简洁布置', aliases: ['简洁', '清爽', '布置简单', '东西少', '简单一点'] },
      { label: '写实风格', aliases: ['写实', '接近实拍', '像真的一样', '真实感'] },
      { label: '自然柔和', aliases: ['自然清新'] },
      { label: '温暖居家', aliases: ['温馨', '温暖的家庭', '家的感觉'] },
      { label: '动线清晰', aliases: ['空间动线清晰', '通道宽敞'] },
      { label: '防滑地面', aliases: ['防滑垫', '地面防滑'] },
    ],
  },
  {
    title: '场景物品',
    concepts: [
      { label: '书架', aliases: ['图书架', '书柜', '放书的架子'] },
      { label: '座椅', aliases: ['椅子', '座位', '凳子', '坐的地方', '可以坐'] },
      { label: '绿植', aliases: ['盆栽', '植物', '花盆'] },
      { label: '储物柜', aliases: ['柜子', '收纳柜', '储物柜子'] },
      { label: '桌子', aliases: ['课桌', '书桌', '活动桌'] },
      { label: '黑板或白板', aliases: ['黑板', '白板', '写字板'] },
      { label: '积木', aliases: ['拼搭积木', '搭积木'] },
      { label: '绘本', aliases: ['图画书', '儿童绘本', '儿童故事书'] },
      { label: '感官玩具', aliases: ['感统玩具', '触觉玩具'] },
      { label: '情绪卡', aliases: ['情绪表情卡', '表情卡'] },
      { label: '视觉提示卡', aliases: ['视觉流程卡', '流程卡', '任务卡', '轮次图卡'] },
      { label: '软垫', aliases: ['软体垫'] },
      { label: '地垫或地毯', aliases: ['地垫', '地毯'] },
      { label: '触觉垫', aliases: ['触感垫'] },
      { label: '平衡木', aliases: ['平衡板'] },
      { label: '软球', aliases: ['海绵球'] },
      { label: '沙发', aliases: ['软沙发'] },
      { label: '点心桌', aliases: ['点心区', '茶点桌'] },
      { label: '收纳篮', aliases: ['收纳筐'] },
      { label: '材料托盘', aliases: ['教具托盘'] },
    ],
  },
] satisfies { title: string; concepts: Concept[] }[]

export interface SceneSearchGroup {
  title: string
  options: string[]
}

export interface SceneSearchAsset {
  id: string
  name: string
  sceneType: string
  description: string
  tags: string[]
  searchableDetails?: string[]
}

export function sceneConfigSearchDetails(config?: {
  visualStyle?: readonly string[]
  sensoryPrefs?: readonly string[]
  keyElements?: readonly string[]
}): string[] {
  return [...(config?.visualStyle ?? []), ...(config?.sensoryPrefs ?? []), ...(config?.keyElements ?? [])]
}

const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const concepts = groups.flatMap((group) => group.concepts.map(({ label, aliases }) => ({
  label, terms: [label, ...aliases].map(normalize),
})))
const lookup = new Map(concepts.flatMap((concept) => concept.terms.map((term) => [term, concept] as const)))

const termsByLength = [...lookup.entries()].sort(([left], [right]) => right.length - left.length)

type Reference = { label: string; exact: string; related: string[] }

function referencesFor(keywords: string[], query?: string): Reference[] {
  const selected = new Map<string, Reference>()
  for (const part of [...keywords, ...(query?.split(/[\s，,、；;。！？!?]+/) ?? [])]) {
    const text = normalize(part)
    if (!text || /^(不要|不需要|不想|不希望|避免|排除|别有|不能有|不含|没有)/.test(text)) continue
    const exact = lookup.get(text)
    if (exact) {
      selected.set(exact.label, { label: exact.label, exact: text, related: exact.terms })
      continue
    }

    let remaining = text
    for (const [term, concept] of termsByLength) {
      if (!remaining.includes(term)) continue
      if (!selected.has(concept.label)) {
        selected.set(concept.label, { label: concept.label, exact: term, related: concept.terms })
      }
      remaining = remaining.replaceAll(term, ' ')
    }
    if (remaining === text) {
      const stripped = part.trim()
        .replace(/^(我)?(想(要|找|看看)?|希望有|找一个|找个|有没有)/, '')
        .replace(/(一点儿?|一些|的?(场景|空间|地方|环境))$/, '')
      for (const word of stripped.split(/\s+/).filter(Boolean)) {
        const exact = normalize(word)
        selected.set(exact, { label: word, exact, related: [] })
      }
    }
  }
  return [...selected.values()]
}

// 字段按权重从高到低排列，精确匹配加 2 分，同义词只取字段权重。
function searchFields(asset: SceneSearchAsset) {
  return [
    normalize([asset.name, asset.sceneType, ...(asset.searchableDetails ?? [])].join('|')),
    normalize(asset.description),
    normalize(asset.tags.join('|')),
  ]
}

function weight(fields: string[], reference: Reference) {
  // 最低精确分与最高同义词分相同，按优先级查到即可结束。
  for (let index = 0; index < fields.length; index++) {
    if (fields[index].includes(reference.exact)) return 6 - index
  }
  for (let index = 0; index < fields.length; index++) {
    const text = fields[index]
    for (const term of reference.related) {
      if (text.includes(term)) return 4 - index
    }
  }
  return 0
}

export function matchSceneAssets<T extends SceneSearchAsset>(assets: T[], keywords: string[], query?: string) {
  const references = referencesFor(keywords, query)
  if (!references.length) return []
  const matches = []
  for (const asset of assets) {
    const fields = searchFields(asset)
    const matchedKeywords: string[] = []
    let score = 0
    for (const reference of references) {
      const points = weight(fields, reference)
      if (!points) continue
      matchedKeywords.push(reference.label)
      score += points
    }
    if (score) matches.push({ asset, matchedKeywords, score })
  }
  return matches.sort((a, b) => b.matchedKeywords.length - a.matchedKeywords.length || b.score - a.score)
}

export function sceneSearchGroups(assets: SceneSearchAsset[]): SceneSearchGroup[] {
  // 选项只关心是否出现，字段间隔开，避免跨字段拼出不存在的词。
  const texts = assets.map((asset) => searchFields(asset).join('\0'))
  return groups.flatMap(({ title, concepts }) => {
    const options = concepts.flatMap(({ label }) => {
      const terms = lookup.get(normalize(label))!.terms
      return texts.some((text) => terms.some((term) => text.includes(term))) ? [label] : []
    })
    if (title === '场景空间') {
      // 自定义类型本身就在来源资产的可搜索字段中，只须排除空词和否定条件。
      const types = new Set(assets.map((asset) => asset.sceneType.trim()))
      for (const type of types) {
        if (type.length >= 2 && type.length <= 24 && !lookup.has(normalize(type)) && referencesFor([type]).length) {
          options.push(type)
        }
      }
    }
    return options.length ? [{ title, options }] : []
  })
}

/** 草稿明确排除的元素只能由已核验为不存在的元数据放行。 */
export function respectsExclusions(avoid: string[], absent: string[] = []) {
  if (!avoid.length) return true
  const term = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  const verified = new Set(absent.map(term))
  return avoid.every(item => verified.has(term(item)))
}
