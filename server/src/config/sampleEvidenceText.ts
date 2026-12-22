import { isRecordedScore, PROFILE_BASIS, SAMPLE_SCORING_ANCHORS, type ProfileBasisKey } from './profileBasis.js'

/** 新旧样本分析的展示格式，历史完整文档仍留在原记录。 */
export function sampleEvidenceSections(text: string) {
  const descriptions: string[] = []
  const reasons: string[] = []
  let channel = ''
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^本次观察：/u, '').replace(/　观察依据：.*$/u, '').trim()
    if (!line || /^(维度参考|任务与评分标准)｜/u.test(line)) continue
    const joint = line.match(/^(.+?)视角｜模型评分 (.+)$/u)
    if (joint) {
      channel = joint[1]
      reasons.push(`${channel} ${joint[2]}`)
      continue
    }
    const scoped = (value: string) => channel ? `${channel}：${value}` : value
    if (/^(评分理由|评分依据)｜/u.test(line)) {
      let reason = line.replace(/^(评分理由|评分依据)｜(?:\d(?:\.\d)?\s*\/\s*5[，。\s]*)?/u, '')
      const anchor = Object.values(SAMPLE_SCORING_ANCHORS).flat().find((part) => reason.startsWith(`${part}。`))
      if (anchor && reason.length > anchor.length + 1) reason = reason.slice(anchor.length + 1)
      reasons.push(scoped(reason))
    } else if (line.startsWith('联合分按')) {
      reasons.push(line.split('。')[0])
    } else {
      descriptions.push(scoped(line.replace(/^(样本描述|本次样本证据)｜/u, '')))
    }
  }
  const joinLines = (lines: string[]) => lines.join('；').replace(/([。！？])；/gu, '$1')
  return { description: joinLines(descriptions), reason: joinLines(reasons) }
}

export function formatSampleEvidence(description: string, reason: string): string {
  return [description && `样本描述｜${description}`, reason && `评分理由｜${reason}`].filter(Boolean).join('\n')
}

export function describeProfileFusion(
  dimensions: ReadonlyArray<{ key: ProfileBasisKey; score: number | null; evidenceRefs: string[] }>,
  evidence: ReadonlyArray<{ id: string; source: string; summary: string; createdAt: Date | string }>,
) {
  const evidenceById = new Map(evidence.map((item) => [item.id, item]))
  const dimensionInsights: Partial<Record<ProfileBasisKey, string>> = {}
  let latest: { key: ProfileBasisKey; timestamp: number; text: string } | undefined
  let questionnaireCount = 0
  for (const { key, score, evidenceRefs } of dimensions) {
    if (score === null) {
      dimensionInsights[key] = '暂无评分记录。'
      continue
    }

    const records = evidenceRefs.flatMap((id) => {
      const row = evidenceById.get(id)
      return row ? [row] : []
    })
    const observation = records.filter((row) => row.source !== 'questionnaire' && row.summary.trim()).at(-1)
    if (observation) {
      const { description, reason } = sampleEvidenceSections(observation.summary)
      dimensionInsights[key] = [...new Set([description, reason].filter(Boolean))].join('\n') || observation.summary
      const timestamp = new Date(observation.createdAt).getTime()
      if (!latest || timestamp > latest.timestamp) {
        latest = { key, timestamp, text: description || reason || observation.summary }
      }
    } else {
      const questionnaireOnly = records.some((row) => row.source === 'questionnaire')
      if (questionnaireOnly) questionnaireCount++
      dimensionInsights[key] = `${questionnaireOnly ? '测试题参考分' : '记录分'} ${score.toFixed(1)}/5。`
    }
  }
  let summary = '有了可评分的样本或训练观察后，这里会显示具体表现。'
  if (latest) {
    summary = `${PROFILE_BASIS[latest.key].shortName} · 最近一条记录\n${latest.text}`
  } else if (questionnaireCount) {
    summary = `当前有 ${questionnaireCount} 个维度可参考测试题评分。有对应的样本或训练记录后，可以在画像里看到具体表现。`
  }
  return {
    summary,
    dimensionInsights,
    strengths: [],
    developmentAreas: [],
    recommendations: [],
  }
}

type ProfileScore = { key: ProfileBasisKey; score: number | null; insufficient: boolean }

export function describeProfileScoreChanges(
  previous: ReadonlyArray<ProfileScore> | undefined,
  current: ReadonlyArray<ProfileScore>,
): string {
  const readScore = ({ score, insufficient }: ProfileScore) => !insufficient && isRecordedScore(score) ? score : null
  if (!previous) {
    const count = current.filter((item) => readScore(item) !== null).length
    return count ? `这版画像有 ${count} 个维度的评分。` : '目前还没有可用的维度评分。'
  }

  const before = new Map(previous.map((item) => [item.key, readScore(item)]))
  const changed: string[] = []
  const added: string[] = []
  const missing: string[] = []
  for (const item of current) {
    const old = before.get(item.key) ?? null
    const score = readScore(item)
    if (old === score) continue

    const name = PROFILE_BASIS[item.key].shortName
    if (score === null) missing.push(name)
    else if (old === null) added.push(`${name} ${score.toFixed(1)}`)
    else changed.push(`${name} ${old.toFixed(1)} → ${score.toFixed(1)}`)
  }
  return [
    changed.length > 0 && `分数变化 ${changed.join('、')}`,
    added.length > 0 && `新增评分 ${added.join('、')}`,
    missing.length > 0 && `暂缺评分 ${missing.join('、')}`,
  ].filter(Boolean).join('\n') || '各维度的分数和上次相同。'
}
