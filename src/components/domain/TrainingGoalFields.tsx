import { useState } from 'react'
import { GOAL_SCENE_FIELDS, type GoalSceneField } from '../../../server/src/config/goalSceneOptions'
import { Field, Input, Select, Textarea } from '@/components/ui'
import type { Learner, TrainingGoalInput } from '@/types'

const presets: Pick<TrainingGoalInput, 'title' | 'category' | 'relatedDimensions'>[] = [
  { title: '主动表达需求', category: '沟通表达', relatedDimensions: ['communication'] },
  { title: '理解简单指令', category: '认知理解', relatedDimensions: ['cognition', 'attention'] },
  { title: '轮流等待', category: '社交互动', relatedDimensions: ['social', 'attention'] },
  { title: '识别和表达基本情绪', category: '情绪表达', relatedDimensions: ['emotion', 'communication'] },
  { title: '按顺序完成日常任务', category: '生活技能', relatedDimensions: ['dailyLiving', 'cognition'] },
  { title: '适应活动或场地变化', category: '环境适应', relatedDimensions: ['adaptation'] },
  { title: '按清单取用物品', category: '生活技能', relatedDimensions: ['dailyLiving', 'attention'] },
  { title: '按颜色或形状归类', category: '认知理解', relatedDimensions: ['cognition', 'attention'] },
]

export function newTrainingGoal(learnerId = ''): TrainingGoalInput {
  return {
    learnerId,
    title: '',
    category: '',
    description: '',
    successCriteria: '',
    relatedDimensions: [],
    priority: 'medium',
    status: 'planning',
  }
}

interface Props {
  value: TrainingGoalInput
  onChange(value: TrainingGoalInput): void
  learners?: Learner[]
  disabled?: boolean
  wide?: boolean
}

export function TrainingGoalFields({ value, onChange, learners, disabled, wide = false }: Props) {
  const [choice, setChoice] = useState(() => {
    const preset = presets.find((item) => item.title === value.title && item.category === value.category)
    return preset?.title ?? (value.title ? 'custom' : '')
  })

  function choose(title: string) {
    setChoice(title)
    const preset = presets.find((item) => item.title === title)
    if (preset) {
      onChange({ ...value, ...preset })
    } else {
      onChange({ ...value, title: '', category: '', relatedDimensions: [] })
    }
  }

  function changeSceneOption(key: GoalSceneField, next: string) {
    const sceneOptions = { ...value.sceneOptions }
    if (next) sceneOptions[key] = next
    else delete sceneOptions[key]
    onChange({ ...value, sceneOptions })
  }

  const notes = (
    <details className="rounded-lg border border-line px-3.5 py-2.5">
      <summary className="cursor-pointer text-sm text-ink-700">补充要求（选填）</summary>
      <div className="mt-3">
        <Textarea
          aria-label="补充要求"
          value={value.description}
          onChange={(event) => onChange({ ...value, description: event.target.value })}
          maxLength={4000}
          placeholder="可以补充练习情境或希望达到的表现"
        />
      </div>
    </details>
  )

  return (
    <fieldset className={wide ? 'grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_1fr]' : 'space-y-4'} disabled={disabled}>
      {learners && (
        <div className="min-w-0">
          <Field label="学员" required>
            <Select value={value.learnerId} onChange={(event) => onChange({ ...value, learnerId: event.target.value })}>
              <option value="">选择学员</option>
              {value.learnerId && !learners.some(item => item.id === value.learnerId && item.status !== 'archived') && (
                <option disabled value={value.learnerId}>学员不可用，请换人或恢复档案</option>
              )}
              {learners.filter(item => item.status !== 'archived').map((learner) => (
                <option key={learner.id} value={learner.id}>{learner.name}（{learner.code}）</option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      <div className={wide ? 'min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1' : 'min-w-0 space-y-4'}>
        {wide ? (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink-800">训练目标<span className="ml-0.5 text-danger-500">*</span></legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[...presets, { title: '自定义目标', category: '' }].map((option) => {
                const key = option.category ? option.title : 'custom'
                return (
                  <label key={key} className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line px-3 py-2.5 has-checked:border-brand-300 has-checked:bg-brand-50/50">
                    <input type="radio" name="goal-preset" value={key} checked={choice === key} onChange={() => choose(key)} className="mt-0.5 accent-brand-600" />
                    <span className="min-w-0 text-sm font-medium text-ink-800">
                      {option.title}
                      {option.category && <span className="mt-0.5 block text-caption font-normal text-ink-500">{option.category}</span>}
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        ) : (
          <Field label="训练目标" required>
            <Select value={choice} onChange={(event) => choose(event.target.value)}>
              <option value="">选择常用目标</option>
              {presets.map((preset) => <option key={preset.title} value={preset.title}>{preset.title}</option>)}
              <option value="custom">自定义</option>
            </Select>
          </Field>
        )}
        {choice === 'custom' && (
          <Field label="目标名称" required>
            <Input
              value={value.title}
              onChange={(event) => onChange({ ...value, title: event.target.value })}
              maxLength={160}
              placeholder="例如：在活动课上主动请求帮助"
            />
          </Field>
        )}
      </div>
      <fieldset className={wide ? 'min-w-0 lg:col-span-2 lg:row-start-3' : 'min-w-0'}>
        <legend className="mb-2 text-sm font-medium text-ink-800">场景设置 <span className="ml-1 text-caption font-normal text-ink-500">选填</span></legend>
        <div className={wide ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4' : 'grid gap-3 sm:grid-cols-2'}>
          {GOAL_SCENE_FIELDS.map(({ key, label, options }) => (
            <Field key={key} label={label}>
              <Select value={value.sceneOptions?.[key] ?? ''} onChange={(event) => changeSceneOption(key, event.target.value)}>
                <option value="">自动安排</option>
                {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Select>
            </Field>
          ))}
        </div>
      </fieldset>
      <div className={wide ? 'lg:col-start-1 lg:row-start-2' : undefined}>{notes}</div>
    </fieldset>
  )
}
