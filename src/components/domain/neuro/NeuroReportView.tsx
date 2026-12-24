import type { ReactNode } from 'react'
import {
  Activity,
  BarChart3,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Home,
  ListChecks,
  NotebookPen,
  ShieldAlert,
  Target,
} from 'lucide-react'
import { Badge, EmptyState, SectionCard } from '@/components/ui'
import {
  NEURO_GRADE_RANK,
  NEURO_PRIORITY_LABELS,
  NEURO_SCHEDULE_DAYS,
  type BciRecordContent,
  type FnirsReportContent,
  type NeuroEvaluationItem,
  type NeuroPriority,
} from '@/types'
import { cn } from '@/lib/utils'
import { NeuroGradeBadge } from './NeuroGradeBadge'
import { NeuroGradeRadar } from './NeuroGradeRadar'

export function NeuroContentSection({
  title,
  icon,
  description,
  children,
  className,
}: {
  title: string
  icon?: ReactNode
  description?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <SectionCard title={title} icon={icon} description={description} className={className}>
      {children}
    </SectionCard>
  )
}

export function MetaGrid({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  const visible = items.filter((item) => item.value !== undefined && item.value !== null && item.value !== '')
  if (!visible.length) return null
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
      {visible.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-caption text-ink-400">{item.label}</dt>
          <dd className="mt-1 break-words text-label font-medium leading-5 text-ink-800">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ChipList({ items, tone = 'neutral' }: { items: string[]; tone?: 'neutral' | 'warning' }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <span
          key={item}
          className={cn(
            'rounded-md px-2 py-1 text-caption leading-5',
            tone === 'warning' ? 'bg-warning-50 text-warning-600' : 'bg-ink-100 text-ink-600',
          )}
        >
          {item}
        </span>
      ))}
    </div>
  )
}

function TextBlock({ children }: { children: ReactNode }) {
  return (
    <p className="whitespace-pre-line break-words text-caption leading-6 text-ink-700">{children}</p>
  )
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        <li key={`${item}-${index}`} className="flex gap-2 text-caption leading-6 text-ink-700">
          <span className="mt-2 size-1 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />
          <span className="min-w-0 break-words">{item}</span>
        </li>
      ))}
    </ul>
  )
}

const priorityTone: Record<NeuroPriority, 'danger' | 'warning' | 'brand' | 'neutral'> = {
  P1: 'danger',
  P2: 'warning',
  P3: 'brand',
  P4: 'neutral',
}

function EvaluationList({ items }: { items: NeuroEvaluationItem[] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {items.map((item, index) => (
        <div key={`${item.findingKey || item.label}-${index}`} className="rounded-tile border border-line bg-ink-50/50 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-label font-medium text-ink-800">{item.label}</p>
            <NeuroGradeBadge grade={item.grade} />
          </div>
          {item.note && <p className="mt-1 text-caption leading-5 text-ink-500">{item.note}</p>}
        </div>
      ))}
    </div>
  )
}

function FnirsReportView({ content }: { content: FnirsReportContent }) {
  const snapshot = content.snapshot
  const evaluationItems = content.evaluation.items.filter((item) => item.label.trim())
  const gradable = evaluationItems.filter((item) => NEURO_GRADE_RANK[item.grade] !== null)
  const nft = content.nftPlan
  const nftVisible = nft.included
    || nft.targets.length > 0
    || Boolean(nft.note.trim() || nft.feedbackForm.trim() || nft.reassessmentNote.trim() || nft.sessionDuration.trim())
  const hasNotes = Boolean(content.notes.disclaimer.trim() || content.notes.remark.trim() || content.notes.signerName.trim() || content.notes.signedDate.trim())

  return (
    <div className="space-y-5">
      <NeuroContentSection title="评估摘要" icon={<ClipboardList />}>
        <div className="space-y-5">
          <MetaGrid
            items={[
              { label: '报告中的儿童', value: snapshot.childName.trim() },
              { label: '年龄 / 性别', value: [snapshot.age.trim(), snapshot.sex.trim()].filter(Boolean).join(' / ') },
              { label: '诊断分层 / 分型', value: snapshot.diagnosis.trim() },
              { label: '严重程度', value: snapshot.severity.trim() },
              { label: '亚型', value: snapshot.subtype.trim() },
              { label: '利手', value: snapshot.handedness.trim() },
              { label: '用药状态', value: snapshot.medication.trim() },
              { label: '共病数量', value: snapshot.comorbidityCount.trim() },
              { label: '配合度', value: snapshot.cooperation.trim() },
              { label: '数据质量', value: snapshot.dataQuality.trim() },
            ]}
          />
          {snapshot.scales.length > 0 && (
            <div>
              <h3 className="mb-2 text-label font-semibold text-ink-800">量表记录</h3>
              <div className="flex flex-wrap gap-2">
                {snapshot.scales.map((scale, index) => (
                  <div key={`${scale.name}-${index}`} className="rounded-tile border border-line bg-white px-3 py-2">
                    <span className="text-caption text-ink-500">{scale.name}</span>
                    <span className="tnum ml-2 text-label font-semibold text-ink-900">
                      {scale.value || '—'}{scale.unit}
                    </span>
                    {scale.note && <p className="mt-0.5 text-caption text-ink-400">{scale.note}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {snapshot.symptoms.length > 0 && (
            <div>
              <h3 className="mb-2 text-label font-semibold text-ink-800">主要困扰症状 / 行为表现</h3>
              <ChipList items={snapshot.symptoms} tone="warning" />
            </div>
          )}
        </div>
      </NeuroContentSection>

      {(evaluationItems.length > 0 || content.evaluation.summary.trim()) && (
        <NeuroContentSection title="近红外神经功能评估" icon={<BarChart3 />}>
          <div className="space-y-5">
            {evaluationItems.length > 0 && (
              gradable.length >= 3 ? (
                <NeuroGradeRadar items={evaluationItems} />
              ) : (
                <EvaluationList items={evaluationItems} />
              )
            )}
            {content.evaluation.summary.trim() && (
              <div className="rounded-tile border border-line bg-ink-50/60 px-4 py-3">
                <p className="mb-1 text-caption font-medium text-ink-500">主要缺陷总结</p>
                <TextBlock>{content.evaluation.summary}</TextBlock>
              </div>
            )}
          </div>
        </NeuroContentSection>
      )}

      {content.modules.length > 0 && (
        <NeuroContentSection title="训练模块与优先级" icon={<Target />}>
          <div className="space-y-5">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-caption">
                <thead>
                  <tr className="border-b border-line text-ink-500">
                    <th className="px-3 py-2 font-medium">模块名称</th>
                    <th className="px-3 py-2 font-medium">对应范式</th>
                    <th className="px-3 py-2 font-medium">缺陷分级</th>
                    <th className="px-3 py-2 font-medium">优先级</th>
                    <th className="px-3 py-2 font-medium">是否纳入</th>
                    <th className="px-3 py-2 font-medium">每周次数</th>
                  </tr>
                </thead>
                <tbody>
                  {content.modules.map((module, index) => (
                    <tr key={`${module.name}-${index}`} className="border-b border-line/70 last:border-b-0">
                      <td className="px-3 py-2.5 font-medium text-ink-800">{module.name}</td>
                      <td className="px-3 py-2.5 text-ink-600">{module.paradigm || '—'}</td>
                      <td className="px-3 py-2.5">
                        <NeuroGradeBadge grade={module.grade} />
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={priorityTone[module.priority]}>{NEURO_PRIORITY_LABELS[module.priority]}</Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={module.included ? 'success' : 'neutral'}>
                          {module.included ? '纳入' : '未纳入'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-ink-600">{module.frequency || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3">
              <h3 className="text-label font-semibold text-ink-800">分模块训练方案</h3>
              {content.modules.map((module, index) => {
                const summaryItems = [
                  { label: '起始级别', value: module.startLevel },
                  { label: '每次时长 / 频率说明', value: module.durationNote },
                  { label: '辅助等级', value: module.supportLevel },
                  { label: 'PEER 策略', value: module.peerStrategy },
                ].filter((item) => item.value.trim())
                const hasGoals = Boolean(module.goals.short.trim() || module.goals.mid.trim() || module.goals.long.trim())
                const hasAnyDetail = Boolean(
                  module.paradigm.trim()
                  || summaryItems.length
                  || module.targets.length
                  || module.abnormalities.length
                  || hasGoals
                  || module.startTask.trim()
                  || module.progression.length
                  || module.note.trim(),
                )
                return (
                  <details
                    key={`${module.name}-detail-${index}`}
                    open={index === 0}
                    className="group rounded-tile border border-line bg-white"
                  >
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="tnum flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-caption font-semibold text-brand-700">
                          {index + 1}
                        </span>
                        <span className="font-medium text-ink-800">{module.name}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={priorityTone[module.priority]}>{NEURO_PRIORITY_LABELS[module.priority]}</Badge>
                        <span className="text-caption text-brand-600 group-open:hidden">展开方案</span>
                        <span className="hidden text-caption text-ink-400 group-open:inline">收起</span>
                      </span>
                    </summary>
                    {hasAnyDetail ? (
                      <div className="space-y-4 border-t border-line px-4 py-4">
                        {summaryItems.length > 0 && (
                          <MetaGrid items={summaryItems} />
                        )}
                        <div className="grid gap-4 md:grid-cols-2">
                          {module.targets.length > 0 && (
                            <div>
                              <h4 className="mb-1.5 text-caption font-semibold text-ink-700">神经靶点</h4>
                              <ChipList items={module.targets} />
                            </div>
                          )}
                          {module.abnormalities.length > 0 && (
                            <div>
                              <h4 className="mb-1.5 text-caption font-semibold text-ink-700">主要异常</h4>
                              <BulletList items={module.abnormalities} />
                            </div>
                          )}
                        </div>
                        {hasGoals && (
                          <div>
                            <h4 className="mb-2 text-caption font-semibold text-ink-700">阶段目标</h4>
                            <div className="grid gap-3 lg:grid-cols-3">
                              {([
                                ['短期', module.goals.short],
                                ['中期', module.goals.mid],
                                ['长期', module.goals.long],
                              ] as const).map(([label, text]) => (
                                <div key={label} className="rounded-tile border border-line bg-ink-50/50 px-3 py-2.5">
                                  <p className="mb-1 text-caption font-semibold text-brand-700">{label}目标</p>
                                  <TextBlock>{text || '—'}</TextBlock>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="grid gap-4 md:grid-cols-2">
                          {module.startTask.trim() && (
                            <div>
                              <h4 className="mb-1.5 text-caption font-semibold text-ink-700">推荐起始任务</h4>
                              <TextBlock>{module.startTask}</TextBlock>
                            </div>
                          )}
                          {module.progression.length > 0 && (
                            <div>
                              <h4 className="mb-1.5 text-caption font-semibold text-ink-700">进阶路径</h4>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {module.progression.map((step, stepIndex) => (
                                  <span key={`${step}-${stepIndex}`} className="flex items-center gap-1.5">
                                    <span className="rounded-md bg-brand-50 px-2 py-1 text-caption text-brand-700">{step}</span>
                                    {stepIndex < module.progression.length - 1 && (
                                      <span className="text-ink-300" aria-hidden="true">→</span>
                                    )}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                        {module.note.trim() && (
                          <div>
                            <h4 className="mb-1.5 text-caption font-semibold text-ink-700">模块备注</h4>
                            <TextBlock>{module.note}</TextBlock>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="border-t border-line px-4 py-3 text-caption text-ink-400">报告未展开该模块的详细方案。</p>
                    )}
                  </details>
                )
              })}
            </div>
          </div>
        </NeuroContentSection>
      )}

      {nftVisible && (
        <NeuroContentSection title="fNIRS-NFT 方案" icon={<Activity />}>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={nft.included ? 'success' : 'neutral'}>{nft.included ? '推荐纳入' : '未纳入'}</Badge>
              {nft.note.trim() && <span className="text-caption text-ink-600">{nft.note}</span>}
            </div>
            {nft.targets.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-caption">
                  <thead>
                    <tr className="border-b border-line text-ink-500">
                      <th className="px-3 py-2 font-medium">靶点</th>
                      <th className="px-3 py-2 font-medium">脑区</th>
                      <th className="px-3 py-2 font-medium">选择依据</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nft.targets.map((target, index) => (
                      <tr key={`${target.target}-${index}`} className="border-b border-line/70 last:border-b-0">
                        <td className="px-3 py-2.5 font-medium text-ink-800">{target.target}</td>
                        <td className="px-3 py-2.5 text-ink-700">{target.brainRegion}</td>
                        <td className="px-3 py-2.5 text-ink-600">{target.rationale || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <MetaGrid
              items={[
                { label: '单次时长', value: nft.sessionDuration.trim() },
                { label: '训练频率', value: nft.frequency.trim() },
                { label: '训练周期', value: nft.cycle.trim() },
              ]}
            />
            <div className="grid gap-4 md:grid-cols-2">
              {nft.feedbackForm.trim() && (
                <div>
                  <h4 className="mb-1.5 text-caption font-semibold text-ink-700">反馈形式建议</h4>
                  <TextBlock>{nft.feedbackForm}</TextBlock>
                </div>
              )}
              {nft.monitoringIndicators.length > 0 && (
                <div>
                  <h4 className="mb-1.5 text-caption font-semibold text-ink-700">效果监测指标</h4>
                  <BulletList items={nft.monitoringIndicators} />
                </div>
              )}
            </div>
            {nft.reassessmentNote.trim() && (
              <div>
                <h4 className="mb-1.5 text-caption font-semibold text-ink-700">复评安排</h4>
                <TextBlock>{nft.reassessmentNote}</TextBlock>
              </div>
            )}
          </div>
        </NeuroContentSection>
      )}

      {(content.schedule.rows.length > 0 || content.schedule.note.trim()) && (
        <NeuroContentSection title="每周课程编排" icon={<CalendarRange />}>
          {content.schedule.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-caption">
                <thead>
                  <tr className="border-b border-line text-ink-500">
                    <th className="w-20 px-3 py-2 font-medium">时段</th>
                    {NEURO_SCHEDULE_DAYS.map((day) => (
                      <th key={day} className="px-3 py-2 font-medium">{day}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {content.schedule.rows.map((row, index) => (
                    <tr key={`${row.timeSlot}-${index}`} className="border-b border-line/70 last:border-b-0">
                      <td className="px-3 py-2.5 font-medium text-ink-800">{row.timeSlot}</td>
                      {NEURO_SCHEDULE_DAYS.map((day, dayIndex) => (
                        <td key={day} className="px-3 py-2.5 text-ink-700">
                          {row.days[dayIndex]?.trim() || <span className="text-ink-300">—</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {content.schedule.note.trim() && (
            <p className="mt-3 text-caption leading-5 text-ink-500">{content.schedule.note}</p>
          )}
        </NeuroContentSection>
      )}

      {(content.family.suggestions.length > 0 || content.family.frequencyNote.trim()) && (
        <NeuroContentSection title="家庭泛化建议" icon={<Home />}>
          {content.family.suggestions.length > 0 && <BulletList items={content.family.suggestions} />}
          {content.family.frequencyNote.trim() && (
            <p className="mt-3 rounded-tile bg-brand-50/60 px-3 py-2 text-caption leading-5 text-brand-700">
              频率建议：{content.family.frequencyNote}
            </p>
          )}
        </NeuroContentSection>
      )}

      {(content.followUps.length > 0 || content.efficacy.indicators.length > 0 || content.efficacy.criteria.length > 0) && (
        <NeuroContentSection title="复评与疗效监测" icon={<ClipboardCheck />}>
          <div className="space-y-5">
            {content.followUps.length > 0 && (
              <div>
                <h3 className="mb-2 text-label font-semibold text-ink-800">复评计划</h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {content.followUps.map((followUp, index) => (
                    <div key={`${followUp.timepoint}-${index}`} className="rounded-tile border border-line bg-white px-4 py-3">
                      <p className="text-label font-medium text-ink-800">{followUp.timepoint}</p>
                      {followUp.items.length > 0 && <div className="mt-2"><BulletList items={followUp.items} /></div>}
                      {followUp.note.trim() && <p className="mt-2 text-caption text-ink-500">{followUp.note}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {content.efficacy.indicators.length > 0 && (
              <div>
                <h3 className="mb-2 text-label font-semibold text-ink-800">疗效监测指标</h3>
                <BulletList items={content.efficacy.indicators} />
              </div>
            )}
            {content.efficacy.criteria.length > 0 && (
              <div>
                <h3 className="mb-2 text-label font-semibold text-ink-800">方案内疗效判定标准</h3>
                <div className="overflow-hidden rounded-tile border border-line">
                  <table className="w-full border-collapse text-left text-caption">
                    <thead>
                      <tr className="border-b border-line bg-ink-50/70 text-ink-500">
                        <th className="w-32 px-3 py-2 font-medium">判定等级</th>
                        <th className="px-3 py-2 font-medium">方案约定标准</th>
                      </tr>
                    </thead>
                    <tbody>
                      {content.efficacy.criteria.map((criterion, index) => (
                        <tr key={`${criterion.level}-${index}`} className="border-b border-line/70 last:border-b-0">
                          <td className="px-3 py-2.5 font-medium text-ink-800">{criterion.level}</td>
                          <td className="px-3 py-2.5 leading-5 text-ink-700">{criterion.criteria}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </NeuroContentSection>
      )}

      {hasNotes && (
        <NeuroContentSection title="备注与声明" icon={<NotebookPen />}>
          <div className="space-y-4">
            {content.notes.remark.trim() && (
              <div>
                <h3 className="mb-1.5 text-caption font-semibold text-ink-700">方案备注</h3>
                <TextBlock>{content.notes.remark}</TextBlock>
              </div>
            )}
            {content.notes.disclaimer.trim() && (
              <div className="flex gap-2.5 rounded-tile border border-warning-100 bg-warning-50/50 px-3 py-2.5 text-caption leading-6 text-ink-600">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning-600" />
                <p className="min-w-0 break-words">{content.notes.disclaimer}</p>
              </div>
            )}
            {(content.notes.signerName.trim() || content.notes.signedDate.trim()) && (
              <MetaGrid
                items={[
                  { label: '报告签字人', value: content.notes.signerName.trim() },
                  { label: '签字日期', value: content.notes.signedDate.trim() },
                ]}
              />
            )}
          </div>
        </NeuroContentSection>
      )}
    </div>
  )
}

function BciReportView({ content }: { content: BciRecordContent }) {
  const trainingItems = [
    { label: '训练范式 / 任务', value: content.training.paradigm.trim() },
    { label: '训练时长', value: content.training.duration.trim() },
    { label: '训练次数 / 频率', value: content.training.frequency.trim() },
    { label: '配合度', value: content.snapshot.cooperation.trim() },
    { label: '数据质量', value: content.snapshot.dataQuality.trim() },
    { label: '报告中的儿童', value: content.snapshot.childName.trim() },
  ]
  const hasTraining = trainingItems.some((item) => item.value)
    || Boolean(content.training.target.trim() || content.training.completion.trim() || content.training.conclusion.trim())
  const hasNotes = Boolean(
    content.notes.remark.trim()
    || content.notes.adverseEvents.trim()
    || content.notes.disclaimer.trim()
    || content.notes.signerName.trim()
    || content.notes.signedDate.trim(),
  )

  if (!hasTraining && content.metrics.length === 0 && !hasNotes) {
    return (
      <SectionCard title="脑机接口训练记录">
        <EmptyState
          compact
          icon={<FileText />}
          title="记录内容还未填写"
        />
      </SectionCard>
    )
  }

  return (
    <div className="space-y-5">
      {hasTraining && (
        <NeuroContentSection title="训练摘要" icon={<Activity />}>
          <div className="space-y-4">
            <MetaGrid items={trainingItems} />
            {content.training.target.trim() && (
              <div>
                <h3 className="mb-1.5 text-caption font-semibold text-ink-700">训练目标</h3>
                <TextBlock>{content.training.target}</TextBlock>
              </div>
            )}
            {content.training.completion.trim() && (
              <div>
                <h3 className="mb-1.5 text-caption font-semibold text-ink-700">完成情况</h3>
                <TextBlock>{content.training.completion}</TextBlock>
              </div>
            )}
            {content.training.conclusion.trim() && (
              <div className="rounded-tile border border-line bg-ink-50/60 px-4 py-3">
                <h3 className="mb-1 text-caption font-semibold text-ink-500">机构结论 / 摘要</h3>
                <TextBlock>{content.training.conclusion}</TextBlock>
              </div>
            )}
          </div>
        </NeuroContentSection>
      )}

      {content.metrics.length > 0 && (
        <NeuroContentSection title="训练指标" icon={<ListChecks />}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left text-caption">
              <thead>
                <tr className="border-b border-line text-ink-500">
                  <th className="px-3 py-2 font-medium">指标</th>
                  <th className="px-3 py-2 font-medium">结果</th>
                  <th className="px-3 py-2 font-medium">说明</th>
                </tr>
              </thead>
              <tbody>
                {content.metrics.map((metric, index) => (
                  <tr key={`${metric.name}-${index}`} className="border-b border-line/70 last:border-b-0">
                    <td className="px-3 py-2.5 font-medium text-ink-800">{metric.name}</td>
                    <td className="tnum px-3 py-2.5 text-ink-900">
                      {metric.value || '—'}{metric.unit ? ` ${metric.unit}` : ''}
                    </td>
                    <td className="px-3 py-2.5 text-ink-500">{metric.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </NeuroContentSection>
      )}

      {hasNotes && (
        <NeuroContentSection title="备注与声明" icon={<NotebookPen />}>
          <div className="space-y-4">
            {content.notes.remark.trim() && (
              <div>
                <h3 className="mb-1.5 text-caption font-semibold text-ink-700">备注</h3>
                <TextBlock>{content.notes.remark}</TextBlock>
              </div>
            )}
            {content.notes.adverseEvents.trim() && (
              <div className="rounded-tile border border-warning-100 bg-warning-50/50 px-3 py-2.5">
                <h3 className="mb-1 text-caption font-semibold text-warning-600">不良事件 / 停止原因</h3>
                <TextBlock>{content.notes.adverseEvents}</TextBlock>
              </div>
            )}
            {content.notes.disclaimer.trim() && (
              <div className="flex gap-2.5 rounded-tile border border-warning-100 bg-warning-50/50 px-3 py-2.5 text-caption leading-6 text-ink-600">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning-600" />
                <p className="min-w-0 break-words">{content.notes.disclaimer}</p>
              </div>
            )}
            {(content.notes.signerName.trim() || content.notes.signedDate.trim()) && (
              <MetaGrid
                items={[
                  { label: '报告签字人', value: content.notes.signerName.trim() },
                  { label: '签字日期', value: content.notes.signedDate.trim() },
                ]}
              />
            )}
          </div>
        </NeuroContentSection>
      )}
    </div>
  )
}

export function NeuroReportView({ content }: { content: FnirsReportContent | BciRecordContent }) {
  return content.kind === 'fnirs' ? <FnirsReportView content={content} /> : <BciReportView content={content} />
}
