import { useId } from 'react'
import { Field, Input, Select, TagInput } from '@/components/ui'
import { SCENE_ELEMENT_VOCAB } from '@/lib/constants'
import type { SceneLibraryCriteria } from '@/types/sceneLibrary'

const tags = [
  { key: 'purposes', label: '使用目标', suggestions: ['物品识别', '位置辨认', '自由探索'] },
  { key: 'lighting', label: '光照与氛围', suggestions: ['明亮', '柔和自然光', '温馨'] },
  { key: 'presentElements', label: '包含的元素', suggestions: SCENE_ELEMENT_VOCAB.keyElements },
  { key: 'absentElements', label: '排除的元素', suggestions: SCENE_ELEMENT_VOCAB.avoidElements },
] as const

const abilities = ['观看', '环视'] as const

export function SceneCriteriaFields({
  value, onChange, reviewing = false,
}: {
  value: SceneLibraryCriteria
  onChange: (value: SceneLibraryCriteria) => void
  reviewing?: boolean
}) {
  const prefix = useId()
  const selected = value.interactions ?? []
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="场景类别" required={reviewing}>
        <Input maxLength={80} required={reviewing} placeholder="例如：教室"
          value={value.category ?? ''} onChange={(event) => onChange({ ...value, category: event.target.value || undefined })} />
      </Field>
      <Field label="视觉风格">
        <Input maxLength={80} placeholder="例如：写实风格"
          value={value.style ?? ''} onChange={(event) => onChange({ ...value, style: event.target.value || undefined })} />
      </Field>
      <Field label="环境复杂度">
        <Select value={value.complexity ?? ''} onChange={(event) => {
          const complexity = event.target.value as SceneLibraryCriteria['complexity']
          onChange({ ...value, complexity: complexity || undefined })
        }}>
          <option value="">{reviewing ? '待确认' : '不限'}</option>
          <option>简洁</option>
          <option>适中</option>
          <option>丰富</option>
        </Select>
      </Field>
      {tags.map(({ key, label, suggestions }) => (
        <Field key={key} label={reviewing && key === 'absentElements' ? '已确认不存在的元素' : label}>
          <TagInput value={value[key] ?? []} suggestions={[...suggestions]}
            onChange={(items) => onChange({ ...value, [key]: items.slice(0, 20) })} />
        </Field>
      ))}
      <fieldset className="min-w-0">
        <legend className="mb-2 text-caption font-medium text-ink-700">{reviewing ? '已验证的能力' : '场景能力'}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {abilities.map((ability, index) => (
            <label key={ability} htmlFor={`${prefix}-${index}`} className="inline-flex items-center gap-2 text-label text-ink-700">
              <input id={`${prefix}-${index}`} type="checkbox" className="size-4 accent-brand-600"
                checked={selected.includes(ability)} onChange={(event) => onChange({
                  ...value,
                  interactions: event.target.checked ? [...selected, ability] : selected.filter((item) => item !== ability),
                })} />
              {ability}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
