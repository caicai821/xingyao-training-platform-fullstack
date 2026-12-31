import { describe, expect, it } from 'vitest'
import { dailySeries, weeklySeries } from '../../src/lib/metrics'
import { latestAssessmentFor, latestProfileFor, learnerSummaries, matchesTask, trainingAction, isTaskActive, taskStatusLabel, pendingConfirmations } from '../../src/lib/selectors'
import { groupById } from '../../src/lib/utils'
import type { AbilityAssessment, AbilityProfile, Learner, SceneTask, SceneAsset, TrainingScript } from '../../src/types'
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

describe('统一操作入口', () => {
  it('只有可播放、已编排、与当前学员一致的分步脚本可以记录训练', () => {
    const learner = { id: 'a', status: 'active' } as Learner
    const script = { id: 's', status: 'confirmed', learnerId: 'a', steps: [{ id: 'first' }] } as TrainingScript
    const asset = { scriptId: 's', learnerId: 'a', previewUrl: '/a.jpg', planJson: { steps: [{}] } } as SceneAsset
    expect(trainingAction(asset, script, learner)).toBe('record')
    expect(trainingAction({ ...asset, isDemo: true }, script, learner)).toBe('demo')
    expect(trainingAction({ ...asset, representation: 'glb', sceneFileUrl: '/file.glb' }, script, learner)).toBe('preview')
    expect(trainingAction({ ...asset, planJson: undefined }, script, learner)).toBe('arrange')
    expect(trainingAction(asset, { ...script, source: 'goal' }, learner)).toBe('preview')
    expect(trainingAction(asset, { ...script, source: 'profile' }, learner)).toBe('preview')
    expect(trainingAction(asset, script, { ...learner, id: 'b' })).toBe('observe')
    expect(trainingAction(asset, script, { ...learner, status: 'archived' })).toBe('observe')
    expect(trainingAction(asset, undefined, learner)).toBe('observe')
    expect(trainingAction(asset, script, learner, { result: { roamPreview: {} } } as SceneTask)).toBe('roam')
  })

  it('待确认事项排除已归档学员，取消中的任务继续刷新直到得到结论', () => {
    const learners = new Map([['a', { id: 'a', status: 'active' } as Learner], ['b', { id: 'b', status: 'archived' } as Learner]])
    const scripts = ['a', 'b'].map(learnerId => ({ learnerId, status: 'generated' } as TrainingScript))
    expect(pendingConfirmations(learners, [], scripts).pending).toEqual([scripts[0]])
    const cancelled = { status: 'cancelled' } as SceneTask
    const stopping = { ...cancelled, notice: { code: 'CANCEL_PENDING', message: '等待确认' } }
    const unknown = { ...cancelled, notice: { code: 'CANCEL_UNCONFIRMED', message: '未确认' } }
    expect([stopping, unknown, cancelled].map(isTaskActive)).toEqual([true, false, false])
    expect([stopping, unknown, cancelled].map(taskStatusLabel)).toEqual(['正在停止', '平台已取消，外部停止未确认', '已停止'])
  })
})
