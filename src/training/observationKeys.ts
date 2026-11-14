import { OBSERVATION_TO_DIMENSION } from '@/lib/constants'

/**
 * 训练脚本里的观察点写法很自由（“提示次数”“进入场景的表现”…），
 * 但后端画像融合只认识 OBSERVATION_TO_DIMENSION 里的规范键。
 * 这里做一层确定性别名映射，保证训练数据能真正进入画像。
 */
const ALIASES: Record<string, string[]> = {
  提示次数: ['需要的提示次数'],
  提示次数与回应方式: ['需要的提示次数'],
  需要的提示次数: ['需要的提示次数'],
  进入场景的表现: ['参与度与停留时间'],
  参与度与停留时间: ['参与度与停留时间'],
  参与度: ['参与度与停留时间'],
  停留时间: ['参与度与停留时间'],
  目标行为出现的次数: ['主动表达次数'],
  目标行为的次数: ['主动表达次数'],
  主动表达次数: ['主动表达次数'],
  主动表达: ['主动表达次数'],
  主动发起次数: ['主动发起次数'],
  同伴轮流次数: ['同伴轮流次数'],
  轮流次数: ['同伴轮流次数'],
  等待时长: ['等待时的表现'],
  等待时的表现: ['等待时的表现'],
  等待表现: ['等待时的表现'],
  回应时的情绪状态: ['回应时的情绪状态'],
  回应情绪: ['回应时的情绪状态'],
  情绪状态: ['情绪变化'],
  情绪变化: ['情绪变化'],
  情绪: ['情绪变化'],
  回顾时的参与度: ['参与度与停留时间'],
  能否指出完成的步骤: ['完成步骤的顺序'],
  完成步骤的顺序: ['完成步骤的顺序'],
  步骤顺序: ['完成步骤的顺序'],
  步骤切换: ['步骤切换'],
  任务切换: ['步骤切换'],
}

const DEFAULT_KEYS = ['参与度与停留时间', '需要的提示次数']
const MAX_KEYS_PER_STEP = 6

function isCanonicalKey(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(OBSERVATION_TO_DIMENSION, value)
}

/** 把任意观察点文本映射成后端能识别的规范键；未知文本丢弃。 */
export function canonicalObservationKey(raw: string): string | null {
  const text = raw.trim()
  if (!text) return null
  if (isCanonicalKey(text)) return text
  for (const [alias, keys] of Object.entries(ALIASES)) {
    if (text.includes(alias)) {
      return keys.find(isCanonicalKey) ?? null
    }
  }
  return null
}

export function canonicalObservationKeys(
  points: string[] | undefined,
  fallback: string[] = DEFAULT_KEYS,
): string[] {
  const keys: string[] = []
  for (const point of points ?? []) {
    const key = canonicalObservationKey(point)
    if (key && !keys.includes(key)) keys.push(key)
    if (keys.length >= MAX_KEYS_PER_STEP) break
  }
  if (keys.length === 0) {
    for (const key of fallback) {
      if (isCanonicalKey(key) && !keys.includes(key)) keys.push(key)
    }
  }
  return keys
}

export const DEFAULT_OBSERVATION_KEYS = DEFAULT_KEYS
