import { BookOpenCheck, CalendarDays, ClipboardList, HeartHandshake, Home, NotebookPen, Target } from 'lucide-react'
import { Field, Input, SectionCard, Select, Textarea, Toggle } from '@/components/ui'
import {
  NEURO_GRADES,
  NEURO_GRADE_LABELS,
  NEURO_PRIORITIES,
  NEURO_PRIORITY_LABELS,
  NEURO_SCHEDULE_DAYS,
  type FnirsReportContent,
  type NeuroEvaluationItem,
  type NeuroFindingDefinition,
  type NeuroGrade,
  type NeuroPriority,
} from '@/types'
import { AddRowButton, FormEmptyHint, LinesTextarea, RemoveRowButton, SubCard } from './formControls'

const CUSTOM_OPTION = '__custom__'

function evaluationSelectValue(item: NeuroEvaluationItem, catalog: NeuroFindingDefinition[]) {
  if (!item.findingKey) return CUSTOM_OPTION
  return catalog.some((entry) => entry.key === item.findingKey) ? item.findingKey : CUSTOM_OPTION
}

export function FnirsForm({
  value,
  onChange,
  catalog,
}: {
  value: FnirsReportContent
  onChange: (next: FnirsReportContent) => void
  catalog: NeuroFindingDefinition[]
}) {
  const update = (mutator: (draft: FnirsReportContent) => void) => {
    const next = structuredClone(value)
    mutator(next)
    onChange(next)
  }

  const groups = Array.from(new Set(catalog.map((item) => item.groupLabel || '评估项目')))

  return (
    <div className="space-y-5">
      <SectionCard title="评估摘要" icon={<ClipboardList />}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="报告中的儿童姓名">
            <Input
              value={value.snapshot.childName}
              onChange={(event) => update((draft) => { draft.snapshot.childName = event.target.value })}
              placeholder="例如：林小满"
              maxLength={40}
            />
          </Field>
          <Field label="年龄">
            <Input
              value={value.snapshot.age}
              onChange={(event) => update((draft) => { draft.snapshot.age = event.target.value })}
              placeholder="例如：7岁"
              maxLength={20}
            />
          </Field>
          <Field label="性别">
            <Select
              value={value.snapshot.sex}
              onChange={(event) => update((draft) => { draft.snapshot.sex = event.target.value })}
            >
              <option value="">未填写</option>
              <option value="男">男</option>
              <option value="女">女</option>
              <option value="其他">其他</option>
            </Select>
          </Field>
          <Field label="诊断分层 / 分型">
            <Input
              value={value.snapshot.diagnosis}
              onChange={(event) => update((draft) => { draft.snapshot.diagnosis = event.target.value })}
              placeholder="例如：中度ASD / ADHD-I"
              maxLength={60}
            />
          </Field>
          <Field label="严重程度">
            <Input
              value={value.snapshot.severity}
              onChange={(event) => update((draft) => { draft.snapshot.severity = event.target.value })}
              placeholder="例如：中度"
              maxLength={40}
            />
          </Field>
          <Field label="亚型 / 备注分型">
            <Input
              value={value.snapshot.subtype}
              onChange={(event) => update((draft) => { draft.snapshot.subtype = event.target.value })}
              placeholder="例如：注意缺陷型（ADHD-I）"
              maxLength={40}
            />
          </Field>
          <Field label="利手">
            <Input
              value={value.snapshot.handedness}
              onChange={(event) => update((draft) => { draft.snapshot.handedness = event.target.value })}
              placeholder="例如：右利手"
              maxLength={20}
            />
          </Field>
          <Field label="用药状态">
            <Input
              value={value.snapshot.medication}
              onChange={(event) => update((draft) => { draft.snapshot.medication = event.target.value })}
              placeholder="例如：未用药"
              maxLength={40}
            />
          </Field>
          <Field label="共病数量">
            <Input
              value={value.snapshot.comorbidityCount}
              onChange={(event) => update((draft) => { draft.snapshot.comorbidityCount = event.target.value })}
              placeholder="例如：1项"
              maxLength={20}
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
              <option value="一般">一般</option>
              <option value="差">差</option>
            </Select>
          </Field>
        </div>

        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-label font-medium text-ink-700">量表记录</p>
            </div>
            <AddRowButton
              onClick={() => update((draft) => {
                draft.snapshot.scales.push({ name: '', value: '', unit: '', note: '' })
              })}
            >
              添加量表
            </AddRowButton>
          </div>
          {value.snapshot.scales.length === 0 ? (
            <FormEmptyHint>暂未填写量表记录</FormEmptyHint>
          ) : (
            <div className="space-y-2.5">
              {value.snapshot.scales.map((scale, index) => (
                <div key={index} className="grid grid-cols-2 items-end gap-3 rounded-tile border border-line bg-white p-3 sm:grid-cols-[1.3fr_0.7fr_0.6fr_1.6fr_auto]">
                  <Field label="量表名称">
                    <Input
                      value={scale.name}
                      onChange={(event) => update((draft) => { draft.snapshot.scales[index].name = event.target.value })}
                      placeholder="例如：CARS"
                      maxLength={60}
                    />
                  </Field>
                  <Field label="结果">
                    <Input
                      value={scale.value}
                      onChange={(event) => update((draft) => { draft.snapshot.scales[index].value = event.target.value })}
                      placeholder="例如：33"
                      maxLength={40}
                    />
                  </Field>
                  <Field label="单位">
                    <Input
                      value={scale.unit}
                      onChange={(event) => update((draft) => { draft.snapshot.scales[index].unit = event.target.value })}
                      placeholder="分"
                      maxLength={20}
                    />
                  </Field>
                  <Field label="说明">
                    <Input
                      value={scale.note}
                      onChange={(event) => update((draft) => { draft.snapshot.scales[index].note = event.target.value })}
                      placeholder="可选"
                      maxLength={150}
                    />
                  </Field>
                  <RemoveRowButton
                    label="删除量表"
                    onClick={() => update((draft) => { draft.snapshot.scales.splice(index, 1) })}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <LinesTextarea
          className="mt-5"
          label="主要困扰症状 / 行为表现"
          value={value.snapshot.symptoms}
          onChange={(next) => update((draft) => { draft.snapshot.symptoms = next })}
          placeholder={'模仿困难\n情绪识别较差\n社交回避'}
          rows={3}
        />
      </SectionCard>

      <SectionCard title="近红外神经功能评估" icon={<Target />}>
        <div className="space-y-3">
          {value.evaluation.items.length === 0 ? (
            <FormEmptyHint>暂无评估项</FormEmptyHint>
          ) : (
            value.evaluation.items.map((item, index) => {
              const selectValue = evaluationSelectValue(item, catalog)
              const isCustom = selectValue === CUSTOM_OPTION
              return (
                <div key={index} className="grid gap-3 rounded-tile border border-line bg-white p-3 sm:grid-cols-[1.1fr_1.1fr_0.75fr_auto] sm:items-end">
                  <Field label="评估项">
                    <Select
                      value={selectValue}
                      onChange={(event) => update((draft) => {
                        const target = draft.evaluation.items[index]
                        if (event.target.value === CUSTOM_OPTION) {
                          target.findingKey = ''
                          target.group = ''
                          return
                        }
                        const definition = catalog.find((entry) => entry.key === event.target.value)
                        if (definition) {
                          target.findingKey = definition.key
                          target.label = definition.label
                          target.group = definition.groupLabel
                        }
                      })}
                    >
                      <option value={CUSTOM_OPTION}>自定义评估项</option>
                      {groups.map((group) => (
                        <optgroup key={group} label={group}>
                          {catalog
                            .filter((entry) => (entry.groupLabel || '评估项目') === group)
                            .map((entry) => (
                              <option key={entry.key} value={entry.key}>
                                {entry.label}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </Select>
                  </Field>
                  <Field label={isCustom ? '评估项名称' : '报告中的名称'}>
                    {isCustom ? (
                      <Input
                        value={item.label}
                        onChange={(event) => update((draft) => { draft.evaluation.items[index].label = event.target.value })}
                        placeholder="例如：视听整合反应"
                        maxLength={60}
                      />
                    ) : (
                      <Input
                        value={item.label}
                        readOnly
                        className="bg-ink-50 text-ink-600"
                        aria-label="目录评估项名称"
                      />
                    )}
                  </Field>
                  <Field label="缺陷分级">
                    <Select
                      value={item.grade}
                      onChange={(event) => update((draft) => {
                        draft.evaluation.items[index].grade = event.target.value as NeuroGrade
                      })}
                    >
                      {NEURO_GRADES.map((grade) => (
                        <option key={grade} value={grade}>{NEURO_GRADE_LABELS[grade]}</option>
                      ))}
                    </Select>
                  </Field>
                  <RemoveRowButton
                    label="删除评估项"
                    onClick={() => update((draft) => { draft.evaluation.items.splice(index, 1) })}
                  />
                  <div className="sm:col-span-3">
                    <Field label="补充说明">
                      <Input
                        value={item.note}
                        onChange={(event) => update((draft) => { draft.evaluation.items[index].note = event.target.value })}
                        placeholder="可选，例如具体异常脑区或补充观察"
                        maxLength={250}
                      />
                    </Field>
                  </div>
                </div>
              )
            })
          )}
          <AddRowButton
            onClick={() => update((draft) => {
              draft.evaluation.items.push({ findingKey: '', label: '', grade: 'unknown', group: '', note: '' })
            })}
          >
            添加评估项
          </AddRowButton>
        </div>
        <Field label="主要缺陷总结" className="mt-4">
          <Textarea
            value={value.evaluation.summary}
            onChange={(event) => update((draft) => { draft.evaluation.summary = event.target.value })}
            placeholder="按报告原文整理主要缺陷总结"
            rows={3}
            maxLength={2000}
          />
        </Field>
      </SectionCard>

      <SectionCard
        title="训练模块与优先级"
        icon={<BookOpenCheck />}
        actions={
          <AddRowButton
            onClick={() => update((draft) => {
              draft.modules.push({
                name: '',
                paradigm: '',
                grade: 'unknown',
                priority: 'P3',
                included: true,
                frequency: '',
                startLevel: '',
                targets: [],
                abnormalities: [],
                goals: { short: '', mid: '', long: '' },
                startTask: '',
                progression: [],
                supportLevel: '',
                peerStrategy: '',
                durationNote: '',
                note: '',
              })
            })}
          >
            添加训练模块
          </AddRowButton>
        }
      >
        {value.modules.length === 0 ? (
          <FormEmptyHint>暂无训练模块</FormEmptyHint>
        ) : (
          <div className="space-y-4">
            {value.modules.map((module, index) => (
              <SubCard
                key={index}
                title={`训练模块 ${index + 1}${module.name.trim() ? ` · ${module.name.trim()}` : ''}`}
                actions={
                  <RemoveRowButton
                    label="删除训练模块"
                    onClick={() => update((draft) => { draft.modules.splice(index, 1) })}
                  />
                }
              >
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="模块名称">
                    <Input
                      value={module.name}
                      onChange={(event) => update((draft) => { draft.modules[index].name = event.target.value })}
                      placeholder="例如：动作-知觉绑定（MNS）"
                      maxLength={80}
                    />
                  </Field>
                  <Field label="对应范式 / 任务">
                    <Input
                      value={module.paradigm}
                      onChange={(event) => update((draft) => { draft.modules[index].paradigm = event.target.value })}
                      placeholder="例如：CPT、视觉搜索"
                      maxLength={60}
                    />
                  </Field>
                  <Field label="缺陷分级">
                    <Select
                      value={module.grade}
                      onChange={(event) => update((draft) => {
                        draft.modules[index].grade = event.target.value as NeuroGrade
                      })}
                    >
                      {NEURO_GRADES.map((grade) => (
                        <option key={grade} value={grade}>{NEURO_GRADE_LABELS[grade]}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="优先级">
                    <Select
                      value={module.priority}
                      onChange={(event) => update((draft) => {
                        draft.modules[index].priority = event.target.value as NeuroPriority
                      })}
                    >
                      {NEURO_PRIORITIES.map((priority) => (
                        <option key={priority} value={priority}>{NEURO_PRIORITY_LABELS[priority]}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="每周次数 / 频率">
                    <Input
                      value={module.frequency}
                      onChange={(event) => update((draft) => { draft.modules[index].frequency = event.target.value })}
                      placeholder="例如：2次/周"
                      maxLength={40}
                    />
                  </Field>
                  <Field label="起始级别">
                    <Input
                      value={module.startLevel}
                      onChange={(event) => update((draft) => { draft.modules[index].startLevel = event.target.value })}
                      placeholder="例如：Level 2"
                      maxLength={40}
                    />
                  </Field>
                  <div className="flex items-end pb-1.5">
                    <Toggle
                      checked={module.included}
                      onChange={(checked) => update((draft) => { draft.modules[index].included = checked })}
                      label="纳入训练计划"
                    />
                  </div>
                  <Field label="每次时长 / 频率说明">
                    <Input
                      value={module.durationNote}
                      onChange={(event) => update((draft) => { draft.modules[index].durationNote = event.target.value })}
                      placeholder="例如：每次20–25分钟"
                      maxLength={100}
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <LinesTextarea
                    label="神经靶点"
                    value={module.targets}
                    onChange={(next) => update((draft) => { draft.modules[index].targets = next })}
                    placeholder={'IFG(BA44)\nIPL(BA40)'}
                    rows={2}
                  />
                  <LinesTextarea
                    label="主要异常"
                    value={module.abnormalities}
                    onChange={(next) => update((draft) => { draft.modules[index].abnormalities = next })}
                    placeholder={'IFG(BA44/45) 激活轻度减弱'}
                    rows={2}
                  />
                </div>

                <div className="grid gap-4 lg:grid-cols-3">
                  <Field label="短期目标">
                    <Textarea
                      value={module.goals.short}
                      onChange={(event) => update((draft) => { draft.modules[index].goals.short = event.target.value })}
                      rows={3}
                      placeholder="例如：4周内……"
                    />
                  </Field>
                  <Field label="中期目标">
                    <Textarea
                      value={module.goals.mid}
                      onChange={(event) => update((draft) => { draft.modules[index].goals.mid = event.target.value })}
                      rows={3}
                      placeholder="例如：8周内……"
                    />
                  </Field>
                  <Field label="长期目标">
                    <Textarea
                      value={module.goals.long}
                      onChange={(event) => update((draft) => { draft.modules[index].goals.long = event.target.value })}
                      rows={3}
                      placeholder="例如：16周内……"
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="推荐起始任务">
                    <Textarea
                      value={module.startTask}
                      onChange={(event) => update((draft) => { draft.modules[index].startTask = event.target.value })}
                      rows={2}
                      placeholder="例如：L2 物体操作模仿"
                    />
                  </Field>
                  <LinesTextarea
                    label="进阶路径"
                    value={module.progression}
                    onChange={(next) => update((draft) => { draft.modules[index].progression = next })}
                    placeholder={'L2 物体操作模仿\nL3 动作观察训练'}
                    rows={3}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="辅助等级">
                    <Input
                      value={module.supportLevel}
                      onChange={(event) => update((draft) => { draft.modules[index].supportLevel = event.target.value })}
                      placeholder="例如：示范辅助 / 手势提示"
                      maxLength={100}
                    />
                  </Field>
                  <Field label="PEER 策略">
                    <Input
                      value={module.peerStrategy}
                      onChange={(event) => update((draft) => { draft.modules[index].peerStrategy = event.target.value })}
                      placeholder="例如：简化 PEER（P-E-R）"
                      maxLength={250}
                    />
                  </Field>
                  <Field label="模块备注">
                    <Input
                      value={module.note}
                      onChange={(event) => update((draft) => { draft.modules[index].note = event.target.value })}
                      placeholder="可选"
                      maxLength={500}
                    />
                  </Field>
                </div>
              </SubCard>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="fNIRS-NFT 方案" icon={<Target />}>
        <div className="space-y-4">
          <Toggle
            checked={value.nftPlan.included}
            onChange={(checked) => update((draft) => { draft.nftPlan.included = checked })}
            label="纳入 fNIRS-NFT 方案"
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="单次时长">
              <Input
                value={value.nftPlan.sessionDuration}
                onChange={(event) => update((draft) => { draft.nftPlan.sessionDuration = event.target.value })}
                placeholder="例如：20分钟"
                maxLength={40}
              />
            </Field>
            <Field label="训练频率">
              <Input
                value={value.nftPlan.frequency}
                onChange={(event) => update((draft) => { draft.nftPlan.frequency = event.target.value })}
                placeholder="例如：2次/周"
                maxLength={40}
              />
            </Field>
            <Field label="训练周期">
              <Input
                value={value.nftPlan.cycle}
                onChange={(event) => update((draft) => { draft.nftPlan.cycle = event.target.value })}
                placeholder="例如：8周/周期"
                maxLength={40}
              />
            </Field>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-label font-medium text-ink-700">靶点脑区</p>
              <AddRowButton
                onClick={() => update((draft) => {
                  draft.nftPlan.targets.push({ target: '', brainRegion: '', rationale: '' })
                })}
              >
                添加靶点
              </AddRowButton>
            </div>
            {value.nftPlan.targets.length === 0 ? (
              <FormEmptyHint>暂未填写靶点</FormEmptyHint>
            ) : (
              value.nftPlan.targets.map((target, index) => (
                <div key={index} className="grid gap-3 rounded-tile border border-line bg-white p-3 sm:grid-cols-[0.7fr_1fr_1.5fr_auto] sm:items-end">
                  <Field label="靶点">
                    <Input
                      value={target.target}
                      onChange={(event) => update((draft) => { draft.nftPlan.targets[index].target = event.target.value })}
                      placeholder="靶点1"
                      maxLength={40}
                    />
                  </Field>
                  <Field label="脑区">
                    <Input
                      value={target.brainRegion}
                      onChange={(event) => update((draft) => { draft.nftPlan.targets[index].brainRegion = event.target.value })}
                      placeholder="例如：IFG(BA44)"
                      maxLength={60}
                    />
                  </Field>
                  <Field label="选择依据">
                    <Input
                      value={target.rationale}
                      onChange={(event) => update((draft) => { draft.nftPlan.targets[index].rationale = event.target.value })}
                      placeholder="可选"
                      maxLength={500}
                    />
                  </Field>
                  <RemoveRowButton
                    label="删除靶点"
                    onClick={() => update((draft) => { draft.nftPlan.targets.splice(index, 1) })}
                  />
                </div>
              ))
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="反馈形式建议">
              <Textarea
                value={value.nftPlan.feedbackForm}
                onChange={(event) => update((draft) => { draft.nftPlan.feedbackForm = event.target.value })}
                rows={2}
                placeholder="例如：视觉反馈为主，配合声音奖励"
              />
            </Field>
            <LinesTextarea
              label="效果监测指标"
              value={value.nftPlan.monitoringIndicators}
              onChange={(next) => update((draft) => { draft.nftPlan.monitoringIndicators = next })}
              placeholder={'靶点激活水平变化\n训练时长\n儿童配合度'}
              rows={3}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="复评安排">
              <Textarea
                value={value.nftPlan.reassessmentNote}
                onChange={(event) => update((draft) => { draft.nftPlan.reassessmentNote = event.target.value })}
                rows={2}
                placeholder="例如：第8周中期复评，第16周终点复评"
              />
            </Field>
            <Field label="方案备注">
              <Textarea
                value={value.nftPlan.note}
                onChange={(event) => update((draft) => { draft.nftPlan.note = event.target.value })}
                rows={2}
                placeholder="例如：符合纳入条件，推荐神经反馈训练"
              />
            </Field>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="每周课程编排"
        icon={<CalendarDays />}
        actions={
          <AddRowButton
            onClick={() => update((draft) => {
              draft.schedule.rows.push({ timeSlot: '', days: ['', '', '', '', ''] })
            })}
          >
            添加时段
          </AddRowButton>
        }
      >
        {value.schedule.rows.length === 0 ? (
          <FormEmptyHint>暂未填写每周课表</FormEmptyHint>
        ) : (
          <div className="space-y-3">
            {value.schedule.rows.map((row, rowIndex) => (
              <div key={rowIndex} className="rounded-tile border border-line bg-white p-3">
                <div className="mb-2 flex items-end justify-between gap-2">
                  <div className="w-32">
                    <Field label="时段">
                      <Input
                        value={row.timeSlot}
                        onChange={(event) => update((draft) => {
                          draft.schedule.rows[rowIndex].timeSlot = event.target.value
                        })}
                        placeholder="上午 / 下午"
                        maxLength={40}
                      />
                    </Field>
                  </div>
                  <RemoveRowButton
                    label="删除时段"
                    onClick={() => update((draft) => { draft.schedule.rows.splice(rowIndex, 1) })}
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                  {NEURO_SCHEDULE_DAYS.map((day, dayIndex) => (
                    <label key={day} className="block min-w-0">
                      <span className="mb-1 block text-caption text-ink-500">{day}</span>
                      <Input
                        value={row.days[dayIndex] ?? ''}
                        onChange={(event) => update((draft) => {
                          const days = draft.schedule.rows[rowIndex].days
                          while (days.length < 5) days.push('')
                          days[dayIndex] = event.target.value
                        })}
                        placeholder="—"
                        maxLength={150}
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <Field label="课表说明" className="mt-4">
          <Input
            value={value.schedule.note}
            onChange={(event) => update((draft) => { draft.schedule.note = event.target.value })}
            placeholder="例如：课程表为推荐编排，可根据当日状态调整"
            maxLength={500}
          />
        </Field>
      </SectionCard>

      <div className="grid gap-5 xl:grid-cols-2">
        <SectionCard title="家庭泛化建议" icon={<Home />}>
          <div className="space-y-4">
            <LinesTextarea
              label="家庭活动建议"
              value={value.family.suggestions}
              onChange={(next) => update((draft) => { draft.family.suggestions = next })}
              placeholder={'玩“跟我做”模仿游戏\n用情绪卡片练习识别情绪'}
              rows={4}
            />
            <Field label="频率 / 时长建议">
              <Input
                value={value.family.frequencyNote}
                onChange={(event) => update((draft) => { draft.family.frequencyNote = event.target.value })}
                placeholder="例如：每周至少5天，每天15–30分钟"
                maxLength={150}
              />
            </Field>
          </div>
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
                  placeholder="例如：2026-11-20"
                  maxLength={20}
                />
              </Field>
            </div>
            <Field label="方案备注">
              <Textarea
                value={value.notes.remark}
                onChange={(event) => update((draft) => { draft.notes.remark = event.target.value })}
                rows={2}
                placeholder="例如：训练中如出现明显情绪问题应暂停并评估原因"
              />
            </Field>
            <Field label="免责声明">
              <Textarea
                value={value.notes.disclaimer}
                onChange={(event) => update((draft) => { draft.notes.disclaimer = event.target.value })}
                rows={3}
                placeholder="按报告原文填写"
              />
            </Field>
          </div>
        </SectionCard>
      </div>

      <SectionCard title="复评与疗效监测" icon={<HeartHandshake />}>
        <div className="space-y-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-label font-medium text-ink-700">复评计划</p>
              <AddRowButton
                onClick={() => update((draft) => {
                  draft.followUps.push({ timepoint: '', items: [], note: '' })
                })}
              >
                添加复评节点
              </AddRowButton>
            </div>
            {value.followUps.length === 0 ? (
              <FormEmptyHint>暂未填写复评计划</FormEmptyHint>
            ) : (
              value.followUps.map((followUp, index) => (
                <div key={index} className="grid gap-3 rounded-tile border border-line bg-white p-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-start">
                  <Field label="复评时间点">
                    <Input
                      value={followUp.timepoint}
                      onChange={(event) => update((draft) => { draft.followUps[index].timepoint = event.target.value })}
                      placeholder="例如：第8周 · 中期复评"
                      maxLength={80}
                    />
                  </Field>
                  <LinesTextarea
                    label="复评内容"
                    value={followUp.items}
                    onChange={(next) => update((draft) => { draft.followUps[index].items = next })}
                    placeholder={'行为量表复评\nfNIRS 靶向复测'}
                    rows={2}
                  />
                  <RemoveRowButton
                    label="删除复评节点"
                    onClick={() => update((draft) => { draft.followUps.splice(index, 1) })}
                  />
                </div>
              ))
            )}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <LinesTextarea
              label="疗效监测指标"
              value={value.efficacy.indicators}
              onChange={(next) => update((draft) => { draft.efficacy.indicators = next })}
              placeholder={'fNIRS 靶点脑区激活水平变化\n各维度行为测试正确率'}
              rows={4}
            />
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-label font-medium text-ink-700">方案内疗效判定标准</p>
                </div>
                <AddRowButton
                  onClick={() => update((draft) => {
                    draft.efficacy.criteria.push({ level: '', criteria: '' })
                  })}
                >
                  添加等级
                </AddRowButton>
              </div>
              {value.efficacy.criteria.length === 0 ? (
                <FormEmptyHint>暂未填写判定标准</FormEmptyHint>
              ) : (
                value.efficacy.criteria.map((criterion, index) => (
                  <div key={index} className="grid gap-3 rounded-tile border border-line bg-white p-3 sm:grid-cols-[0.7fr_1.8fr_auto] sm:items-end">
                    <Field label="等级">
                      <Input
                        value={criterion.level}
                        onChange={(event) => update((draft) => { draft.efficacy.criteria[index].level = event.target.value })}
                        placeholder="例如：有效"
                        maxLength={40}
                      />
                    </Field>
                    <Field label="判定标准">
                      <Input
                        value={criterion.criteria}
                        onChange={(event) => update((draft) => { draft.efficacy.criteria[index].criteria = event.target.value })}
                        placeholder="按报告原文填写"
                        maxLength={500}
                      />
                    </Field>
                    <RemoveRowButton
                      label="删除判定等级"
                      onClick={() => update((draft) => { draft.efficacy.criteria.splice(index, 1) })}
                    />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  )
}
