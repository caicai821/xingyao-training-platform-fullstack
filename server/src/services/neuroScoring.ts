import type { PrismaClient } from '@prisma/client'
import type { NeuroFindingDraft, NeuroModality } from '../config/neuro.js'

/**
 * 神经报告 → 能力画像评分的预留挂载点。
 *
 * 一期只负责把“报告已经生效 / 已更正 / 已作废”以及标准化发现项交给适配器；
 * 默认适配器不做任何写入，因此不会产生 AbilityEvidence、不会触发融合重算，
 * 也不会改变十二维画像。未来评分标准确定后，在这里实现真正的评分适配器：
 *   1. 读取 NeuroFindingDraft 与规则版本；
 *   2. 映射到 FusionDimensionKey，生成证据草稿；
 *   3. 在报告生效时写入/更新 AbilityEvidence 并触发画像刷新；
 *   4. 作废或更正时停用旧证据并重算。
 */
export type NeuroScoringEvent = 'activated' | 'revised' | 'voided'

export interface NeuroScoringInput {
  learnerId: string
  recordId: string
  modality: NeuroModality
  reportDate: Date
  findings: NeuroFindingDraft[]
  event: NeuroScoringEvent
}

export interface NeuroScoringPort {
  /** 当前是否启用评分；一期默认为 false。 */
  readonly enabled: boolean
  sync(input: NeuroScoringInput, prisma: PrismaClient): Promise<void>
}

const disabledNeuroScoring: NeuroScoringPort = {
  enabled: false,
  async sync() {
    // 一期有意为空操作：评分规则尚未确定，不写任何证据或融合数据。
  },
}

export async function notifyNeuroRecordChanged(
  prisma: PrismaClient,
  input: NeuroScoringInput,
  port: NeuroScoringPort = disabledNeuroScoring,
): Promise<void> {
  if (!port.enabled) return
  await port.sync(input, prisma)
}

/** 测试和未来适配器可注入替身，生产默认保持关闭。 */
export const defaultNeuroScoringPort = disabledNeuroScoring
