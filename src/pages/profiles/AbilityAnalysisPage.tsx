import { Link } from 'react-router-dom'
import { ClipboardCheck, History, Layers, ScanLine, Sparkles, Users } from 'lucide-react'
import { useAbilityWorkspace } from '@/hooks/useAbilityWorkspace'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge, Button, Card, EmptyState, SectionCard } from '@/components/ui'
import { AbilityLearnerBar } from '@/components/domain/AbilityLearnerBar'
import { EvidenceTable } from '@/components/domain/analysis/EvidenceTable'
import { FusionWeightsTable } from '@/components/domain/analysis/FusionWeightsTable'
import { ProfileRevisionTimeline } from '@/components/domain/analysis/ProfileRevisionTimeline'
import { QuestionnaireResultPanel } from '@/components/domain/analysis/QuestionnaireResultPanel'

export default function AbilityAnalysisPage() {
  const workspace = useAbilityWorkspace({ includeSamples: true })
  const handSample = workspace.sampleHistory?.items.find((item) =>
    item.kind === 'handwriting_image' && item.status === 'succeeded',
  )
  const handEvidence = workspace.evidences.some((item) =>
    handSample && item.sampleId === handSample.id && item.status === 'active',
  )
  const handSummary = handSample && !handEvidence
    ? handSample.analyzerVersion === 'v1'
      ? '最近一份手写样本按旧规则评分，可在样本记录里重新分析。'
      : '最近一份手写样本还没有可用的评分，可在样本记录里重新分析。'
    : undefined

  const header = (
    <PageHeader
      title="分析详情"
      description="看分数依据、用到了哪些记录，以及每次更新改了哪些分数。"
      breadcrumbs={[{ label: '能力画像', to: '/profiles' }, { label: '分析详情' }]}
      actions={
        workspace.learner ? (
          <Link to={`/profiles/${workspace.learner.id}`}>
            <Button variant="outline" icon={<Sparkles />}>
              查看能力画像
            </Button>
          </Link>
        ) : undefined
      }
    />
  )

  if (!workspace.learners.length) {
    return (
      <div className="animate-fade-up">
        {header}
        <Card>
          <EmptyState
            icon={<Users />}
            title="暂无学员档案"
            description="先建立学员档案，再查看画像证据与修订记录。"
            action={
              <Link to="/learners/new">
                <Button variant="outline">新建学员档案</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  return (
    <div className="animate-fade-up">
      {header}
      <AbilityLearnerBar
        learners={workspace.learners}
        learner={workspace.learner}
        learnerId={workspace.learnerId}
        activeEvidenceCount={workspace.activeEvidenceCount}
        onChange={workspace.changeLearner}
        onRefresh={workspace.handleChanged}
      />
      <div className="space-y-5">
        <SectionCard
          title="测试题参考评分"
          icon={<ClipboardCheck />}
          actions={
            <Badge
              tone={workspace.questionnaireEvidences.length ? 'success' : 'neutral'}
            >
              问卷证据 {workspace.questionnaireEvidences.length} 条
            </Badge>
          }
        >
          <QuestionnaireResultPanel
            learnerId={workspace.learnerId}
            results={workspace.psychTests}
            syncedResultIds={workspace.syncedPsychResultIds}
            activeEvidenceCount={workspace.questionnaireEvidences.length}
            onSync={workspace.syncPsychTest}
          />
        </SectionCard>
        <SectionCard
          title="能力证据"
          icon={<ScanLine />}
          actions={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Badge tone="neutral">{workspace.evidences.length} 条</Badge>
            </div>
          }
        >
          {handSummary && (
            <p className="mb-3 flex flex-wrap items-center gap-x-2 rounded-tile border border-line bg-warm/40 px-3 py-2 text-caption text-ink-600">
              <span>{handSummary}</span>
              <Link
                to={`/profiles/collect?learner=${encodeURIComponent(workspace.learnerId)}&sampleRecords=1`}
                className="font-medium text-brand-600 hover:text-brand-700"
              >
                查看样本记录
              </Link>
            </p>
          )}
          <EvidenceTable evidences={workspace.evidences} />
        </SectionCard>
        <div className="grid gap-5 lg:grid-cols-2">
          <SectionCard title="来源权重" icon={<Layers />}>
            <FusionWeightsTable compact />
          </SectionCard>
          <SectionCard
            title="画像更新记录"
            icon={<History />}
            actions={<Badge tone="neutral">交互反馈 {workspace.feedbacks.length} 条</Badge>}
          >
            <ProfileRevisionTimeline revisions={workspace.revisions} pageSize={5} />
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
