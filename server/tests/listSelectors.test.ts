import { describe, expect, it } from 'vitest'
import { dailySeries, weeklySeries } from '../../src/lib/metrics'
import { latestAssessmentFor, latestProfileFor, learnerSummaries, matchesTask } from '../../src/lib/selectors'
import { groupById } from '../../src/lib/utils'
import type { AbilityAssessment, AbilityProfile, Learner, SceneTask } from '../../src/types'
import { matchSceneAssets, sceneSearchGroups } from '../src/services/sceneMatching.js'

describe('列表关联与趋势', () => {
  it('单人和批量取值一致，排除演示评估，同一时刻保留先出现的记录', () => {
    const learners = [{ id: 'b' }, { id: 'a' }, { id: 'c' }] as Learner[]
    const rows = [
      { id: 'old', learnerId: 'a', createdAt: '2026-01-02T00:00:00+08:00' },
      { id: 'recent', learnerId: 'a', createdAt: '2026-01-01T20:00:00Z' },
      { id: 'tie', learnerId: 'a', createdAt: '2026-01-01T20:00:00Z' },
      { id: 'demo', learnerId: 'b', createdAt: '2026-01-03T00:00:00Z', isDemo: true },
    ]
    const assessments = rows as AbilityAssessment[]
    const profiles = rows as AbilityProfile[]
    const result = learnerSummaries(learners, assessments, profiles)
    expect(result.map(({ assessment }) => assessment?.id)).toEqual([undefined, 'recent', undefined])
    expect(result.map(({ profile }) => profile?.id)).toEqual(['demo', 'recent', undefined])
    for (const { learner, assessment, profile } of result) {
      expect(assessment).toBe(latestAssessmentFor(assessments, learner.id))
      expect(profile).toBe(latestProfileFor(profiles, learner.id))
    }
  })

  it('按脚本分组保留原顺序，脚本任务的私有提示词不参与搜索', () => {
    const tasks = [
      { id: 't1', scriptId: 's', sceneName: '教室', code: 'A', sourceType: 'script', prompt: '私有内容' },
      { id: 't2', sceneName: '走廊', code: 'B', sourceType: 'text', prompt: '走廊' },
      { id: 't3', scriptId: 's', sceneName: '活动室', code: 'C', sourceType: 'text', prompt: '桌子' },
    ] as SceneTask[]
    const grouped = groupById(tasks, (task) => task.scriptId)
    expect([...grouped.keys()]).toEqual(['s'])
    expect(grouped.get('s')).toEqual([tasks[0], tasks[2]])
    expect(matchesTask(tasks[0], '私有')).toBe(false)
    expect(matchesTask(tasks[2], '桌子')).toBe(true)
  })

  it('按天和周分桶，包含左边界，跳过无效值和右边界', () => {
    const now = new Date(2026, 0, 15).getTime()
    const date = (days: number) => new Date(now + days * 86_400_000).toISOString()
    const dates = [undefined, '无效', date(-14), date(-7), date(-1), date(0), date(1)]
    expect(dailySeries(dates, 2, now)).toEqual([1, 1])
    expect(weeklySeries(dates, 2, now)).toEqual([1, 2])
  })

  it('自定义场景类型去重，排除否定词，不跨字段拼词，精确匹配优先', () => {
    const assets = ['纸艺工坊', '纸艺工坊', '不要绿植'].map((sceneType, index) => ({
      id: String(index), name: '书', sceneType, description: '架', tags: [] as string[],
    }))
    const options = sceneSearchGroups(assets).flatMap((group) => group.options)
    expect(options.filter((item) => item === '纸艺工坊')).toHaveLength(1)
    expect(options).not.toContain('不要绿植')
    expect(options).not.toContain('书架')
    assets[0].name = '书柜'
    assets[1].description = '书架'
    expect(matchSceneAssets(assets, ['书架']).map(({ score }) => score)).toEqual([5, 4])
  })
})
