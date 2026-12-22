import { selectedGoalSceneOptions } from '../../../server/src/config/goalSceneOptions'
import { Badge } from '@/components/ui/feedback'
import { ABILITY_DIMENSIONS } from '@/lib/constants'
import type { ScriptSourceDetails } from '@/types'

export type GoalSourceDetails = Extract<ScriptSourceDetails, { kind: 'goal' }>

export function GoalSceneOptionsSummary({ options }: { options: GoalSourceDetails['sceneOptions'] }) {
  const selections = selectedGoalSceneOptions(options)
  if (!selections.length) return null
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
      {selections.map(({ field, label }) => (
        <div key={field}>
          <dt className="text-caption text-ink-500">{field}</dt>
          <dd className="mt-1 text-body text-ink-800">{label}</dd>
        </div>
      ))}
    </dl>
  )
}

export function GoalSourceContent({ title, category, relatedDimensions, description, successCriteria, sceneOptions }: Omit<GoalSourceDetails, 'kind'>) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      <div>
        <dt className="text-caption text-ink-500">训练目标</dt>
        <dd className="mt-1 break-words text-body font-medium text-ink-900">{title}</dd>
      </div>
      {category && (
        <div>
          <dt className="text-caption text-ink-500">目标分类</dt>
          <dd className="mt-1 text-body text-ink-700">{category}</dd>
        </div>
      )}
      {relatedDimensions.length > 0 && (
        <div className="sm:col-span-2">
          <dt className="text-caption text-ink-500">相关能力维度</dt>
          <dd className="mt-1.5 flex flex-wrap gap-1.5">
            {relatedDimensions.map((key) => (
              <Badge key={key} tone="brand">{ABILITY_DIMENSIONS.find((dimension) => dimension.key === key)?.name ?? key}</Badge>
            ))}
          </dd>
        </div>
      )}
      {selectedGoalSceneOptions(sceneOptions).length > 0 && (
        <div className="border-t border-line pt-4 sm:col-span-2">
          <dt className="mb-3 text-sm font-medium text-ink-800">场景设置</dt>
          <dd><GoalSceneOptionsSummary options={sceneOptions} /></dd>
        </div>
      )}
      {[
        { label: '补充要求', value: description },
        { label: '完成标准', value: successCriteria },
      ].filter(({ value }) => value.trim()).map(({ label, value }) => (
        <div className="border-t border-line pt-4 sm:col-span-2" key={label}>
          <dt className="text-caption text-ink-500">{label}</dt>
          <dd className="mt-1 whitespace-pre-wrap break-words text-body leading-7 text-ink-700">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ProfileSourceContent({ descriptions }: { descriptions: { name: string; text: string }[] }) {
  return (
    <dl className="divide-y divide-line">
      {descriptions.map(({ name, text }) => (
        <div className="py-3 first:pt-0 last:pb-0" key={name}>
          <dt className="text-sm font-medium text-ink-900">{name}</dt>
          <dd className="mt-1 whitespace-pre-wrap break-words text-body leading-7 text-ink-700">{text}</dd>
        </div>
      ))}
    </dl>
  )
}
