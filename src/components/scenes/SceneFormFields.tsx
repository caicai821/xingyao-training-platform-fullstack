import { useState, type ReactNode } from 'react'
import { ChevronDown, Save, Send } from 'lucide-react'
import { Button, Field, Input, SectionCard, Select, TagInput, Textarea } from '@/components/ui'
import type { DescriptionForm, SceneForm } from '@/hooks/useSceneForm'
import { COMPLEXITY_OPTIONS, SCENE_ELEMENT_VOCAB, SCENE_TYPES } from '@/lib/constants'
import { cn } from '@/lib/utils'
import type { SceneTaskRelationsState } from './SceneTaskRelations'

export function SceneActions({
  busy, onSave, disabled, submitLabel = '提交生成',
}: {
  busy: 'draft' | 'submit' | null
  onSave: (submit: boolean) => void
  disabled?: boolean
  submitLabel?: string
}) {
  return (
    <>
      <Button
        variant="outline"
        icon={<Save />}
        onClick={() => onSave(false)}
        loading={busy === 'draft'}
        disabled={busy === 'submit' || disabled}
      >
        保存草稿
      </Button>
      <Button
        icon={<Send />}
        onClick={() => onSave(true)}
        loading={busy === 'submit'}
        disabled={busy === 'draft' || disabled}
      >
        {submitLabel}
      </Button>
    </>
  )
}

const tagFields = [
  ['visualStyle', '视觉风格'],
  ['sensoryPrefs', '感官与环境偏好'],
  ['keyElements', '关键环境元素'],
  ['avoidElements', '需要避免的环境元素'],
] as const

interface FieldProps<T extends SceneForm> {
  form: T
  update: <K extends keyof T & string>(key: K, value: T[K]) => void
}

export function SceneParameterFields({
  form, update, children, height = 'min-h-[76px]',
}: FieldProps<SceneForm> & { children?: ReactNode; height?: string }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="场景用途">
          <Input
            value={form.scenePurpose}
            onChange={(event) => update('scenePurpose', event.target.value)}
            maxLength={40}
          />
        </Field>
        {children}
        <Field label="场景类型">
          <Select
            value={form.sceneType}
            onChange={(event) => update('sceneType', event.target.value)}
          >
            {SCENE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="环境复杂程度">
          <div className="flex gap-2">
            {COMPLEXITY_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => update('complexity', option)}
                className={cn(
                  'flex-1 rounded-lg border px-2 py-2 text-label transition',
                  form.complexity === option
                    ? 'border-brand-300 bg-brand-50 font-medium text-brand-700'
                    : 'border-line text-ink-500 hover:border-brand-200',
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </Field>
        {tagFields.map(([key, label]) => (
          <Field key={key} label={label}>
            <TagInput
              value={form[key]}
              onChange={(value) => update(key, value)}
              suggestions={[...SCENE_ELEMENT_VOCAB[key]]}
            />
          </Field>
        ))}
      </div>
      <Field label="场景角色需求">
        <Textarea
          value={form.characters}
          onChange={(event) => update('characters', event.target.value)}
          className={height}
        />
      </Field>
    </>
  )
}

export function SceneAdjustment({
  form, update, relations: { learner, goal, script }, height,
}: FieldProps<DescriptionForm> & { relations: SceneTaskRelationsState; height?: string }) {
  const [adjustOpen, setAdjustOpen] = useState(false)
  return (
    <>
      <SectionCard
        title="调整场景参数"
        description="默认采用画像派生值，展开后可按需微调。"
        actions={
          <Button
            size="sm"
            variant="ghost"
            icon={
              <ChevronDown
                className={cn('transition-transform', adjustOpen && 'rotate-180')}
              />
            }
            onClick={() => setAdjustOpen((previous) => !previous)}
          >
            {adjustOpen ? '收起' : '展开'}
          </Button>
        }
        contentClassName={adjustOpen ? undefined : 'hidden'}
      >
        {adjustOpen && (
          <div className="space-y-4">
            <SceneParameterFields form={form} update={update} height={height}>
              <Field label="场景主题">
                <Input
                  value={form.theme}
                  onChange={(event) => update('theme', event.target.value)}
                  maxLength={50}
                />
              </Field>
            </SceneParameterFields>
          </div>
        )}
      </SectionCard>

      <SectionCard title="关联信息" description="由当前训练上下文自动带入。">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            ['关联学员', learner?.name ?? '未关联'],
            ['训练目标', goal?.title ?? '未关联'],
            ['训练脚本', script?.name ?? '未关联'],
          ].map(([label, value]) => (
            <div key={label}>
              <p className="text-caption text-ink-400">{label}</p>
              <p className="mt-0.5 text-label text-ink-700">{value}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </>
  )
}
