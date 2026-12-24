import { Activity, ClipboardList, ListChecks, NotebookPen } from 'lucide-react'
import { Field, Input, SectionCard, Select, Textarea } from '@/components/ui'
import type { BciRecordContent } from '@/types'
import { AddRowButton, FormEmptyHint, RemoveRowButton } from './formControls'

export function BciForm({
  value,
  onChange,
}: {
  value: BciRecordContent
  onChange: (next: BciRecordContent) => void
}) {
  const update = (mutator: (draft: BciRecordContent) => void) => {
    const next = structuredClone(value)
    mutator(next)
    onChange(next)
  }

  return (
    <div className="space-y-5">
      <SectionCard title="训练记录摘要" icon={<ClipboardList />}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="记录中的儿童姓名">
            <Input
              value={value.snapshot.childName}
              onChange={(event) => update((draft) => { draft.snapshot.childName = event.target.value })}
              placeholder="例如：周叙"
              maxLength={40}
            />
          </Field>
          <Field label="配合度">
            <Select
              value={value.snapshot.cooperation}
              onChange={(event) => update((draft) => { draft.snapshot.cooperation = event.target.value })}
            >
              <option value="">未填写</option>
              <option value="好">好</option>
              <option value="良好">良好</option>
              <option value="一般">一般</option>
              <option value="较差">较差</option>
              <option value="不配合">不配合</option>
            </Select>
          </Field>
          <Field label="数据质量">
            <Select
              value={value.snapshot.dataQuality}
              onChange={(event) => update((draft) => { draft.snapshot.dataQuality = event.target.value })}
            >
              <option value="">未填写</option>
              <option value="优">优</option>
              <option value="良">良</option>
              <option value="可用">可用</option>
              <option value="一般">一般</option>
              <option value="差">差</option>
            </Select>
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="训练内容与机构结论" icon={<Activity />}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="训练范式 / 任务" className="sm:col-span-2">
            <Input
              value={value.training.paradigm}
              onChange={(event) => update((draft) => { draft.training.paradigm = event.target.value })}
              placeholder="例如：注意力神经反馈训练"
              maxLength={80}
            />
          </Field>
          <Field label="训练时长">
            <Input
              value={value.training.duration}
              onChange={(event) => update((draft) => { draft.training.duration = event.target.value })}
              placeholder="例如：20分钟"
              maxLength={40}
            />
          </Field>
          <Field label="训练次数 / 频率">
            <Input
              value={value.training.frequency}
              onChange={(event) => update((draft) => { draft.training.frequency = event.target.value })}
              placeholder="例如：3次/周"
              maxLength={40}
            />
          </Field>
          <Field label="训练目标" className="sm:col-span-2">
            <Textarea
              value={value.training.target}
              onChange={(event) => update((draft) => { draft.training.target = event.target.value })}
              rows={2}
              placeholder="本次或本阶段训练希望达到的目标"
            />
          </Field>
          <Field label="完成情况" className="sm:col-span-2">
            <Textarea
              value={value.training.completion}
              onChange={(event) => update((draft) => { draft.training.completion = event.target.value })}
              rows={2}
              placeholder="例如：完成全部6轮训练"
            />
          </Field>
        </div>
        <Field label="机构结论 / 摘要" className="mt-4">
          <Textarea
            value={value.training.conclusion}
            onChange={(event) => update((draft) => { draft.training.conclusion = event.target.value })}
            rows={3}
            placeholder="按机构报告原文填写"
          />
        </Field>
      </SectionCard>

      <SectionCard
        title="训练指标"
        icon={<ListChecks />}
        actions={
          <AddRowButton
            onClick={() => update((draft) => {
              draft.metrics.push({ findingKey: '', name: '', valueType: 'number', value: '', unit: '', note: '' })
            })}
          >
            添加指标
          </AddRowButton>
        }
      >
        {value.metrics.length === 0 ? (
          <FormEmptyHint>暂无结构化指标</FormEmptyHint>
        ) : (
          <div className="space-y-3">
            {value.metrics.map((metric, index) => (
              <div key={index} className="rounded-tile border border-line bg-white p-3">
                <div className="grid gap-3 sm:grid-cols-[1.2fr_0.7fr_0.9fr_0.5fr_auto] sm:items-end">
                  <Field label="指标名称">
                    <Input
                      value={metric.name}
                      onChange={(event) => update((draft) => { draft.metrics[index].name = event.target.value })}
                      placeholder="例如：训练完成率"
                      maxLength={60}
                    />
                  </Field>
                  <Field label="值类型">
                    <Select
                      value={metric.valueType}
                      onChange={(event) => update((draft) => {
                        draft.metrics[index].valueType = event.target.value as 'number' | 'text'
                      })}
                    >
                      <option value="number">数值</option>
                      <option value="text">文本</option>
                    </Select>
                  </Field>
                  <Field label="结果">
                    <Input
                      value={metric.value}
                      onChange={(event) => update((draft) => { draft.metrics[index].value = event.target.value })}
                      placeholder={metric.valueType === 'number' ? '例如：86.5' : '例如：后半程更稳定'}
                      inputMode={metric.valueType === 'number' ? 'decimal' : undefined}
                      maxLength={100}
                    />
                  </Field>
                  <Field label="单位">
                    <Input
                      value={metric.unit}
                      onChange={(event) => update((draft) => { draft.metrics[index].unit = event.target.value })}
                      placeholder="%"
                      maxLength={20}
                    />
                  </Field>
                  <RemoveRowButton
                    label="删除指标"
                    onClick={() => update((draft) => { draft.metrics.splice(index, 1) })}
                  />
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="说明">
                    <Input
                      value={metric.note}
                      onChange={(event) => update((draft) => { draft.metrics[index].note = event.target.value })}
                      placeholder="可选，例如指标口径或备注"
                      maxLength={150}
                    />
                  </Field>
                  <Field label="指标键">
                    <Input
                      value={metric.findingKey}
                      onChange={(event) => update((draft) => { draft.metrics[index].findingKey = event.target.value })}
                      placeholder="例如：bci.custom.attention"
                      maxLength={60}
                    />
                  </Field>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="备注、免责声明与签署信息" icon={<NotebookPen />}>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="报告签字人">
              <Input
                value={value.notes.signerName}
                onChange={(event) => update((draft) => { draft.notes.signerName = event.target.value })}
                placeholder="例如：周敏"
                maxLength={40}
              />
            </Field>
            <Field label="签字日期">
              <Input
                value={value.notes.signedDate}
                onChange={(event) => update((draft) => { draft.notes.signedDate = event.target.value })}
                placeholder="例如：2026-12-15"
                maxLength={20}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="备注">
              <Textarea
                value={value.notes.remark}
                onChange={(event) => update((draft) => { draft.notes.remark = event.target.value })}
                rows={2}
                placeholder="训练过程补充说明"
              />
            </Field>
            <Field label="不良事件 / 停止原因">
              <Textarea
                value={value.notes.adverseEvents}
                onChange={(event) => update((draft) => { draft.notes.adverseEvents = event.target.value })}
                rows={2}
                placeholder="没有可留空"
              />
            </Field>
          </div>
          <Field label="免责声明">
            <Textarea
              value={value.notes.disclaimer}
              onChange={(event) => update((draft) => { draft.notes.disclaimer = event.target.value })}
              rows={2}
              placeholder="按报告原文填写"
            />
          </Field>
        </div>
      </SectionCard>
    </div>
  )
}
