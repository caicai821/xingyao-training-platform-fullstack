import { Link } from 'react-router-dom'
import { ClipboardCheck, FileSearch, History, Layers, ScanLine, Sparkles, Users } from 'lucide-react'
import { useAbilityWorkspace } from '@/hooks/useAbilityWorkspace'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge, Button, Card, EmptyState, SectionCard } from '@/components/ui'
import { AbilityLearnerBar } from '@/components/domain/AbilityLearnerBar'
import { EvidenceTable } from '@/components/domain/analysis/EvidenceTable'
import { SampleAnalysisList } from '@/components/domain/analysis/SampleAnalysisList'
import { FusionWeightsTable } from '@/components/domain/analysis/FusionWeightsTable'
import { ProfileRevisionTimeline } from '@/components/domain/analysis/ProfileRevisionTimeline'
import { QuestionnaireResultPanel } from '@/components/domain/analysis/QuestionnaireResultPanel'

export default function AbilityAnalysisPage() {
  const workspace = useAbilityWorkspace()

  const header = (
    <PageHeader
      title="分析详情"
      description="查看测试题参考评分、画像生效证据、来源权重与修订时间线，追踪每次画像变化的原因。"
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
          title="识别记录"
          icon={<FileSearch />}
          actions={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-caption text-ink-400">模型 · 耗时 · 识别说明</span>
              <Badge tone="neutral">{workspace.samples.length} 条</Badge>
            </div>
          }
        >
          <SampleAnalysisList samples={workspace.samples} />
        </SectionCard>
        <SectionCard
          title="证据与置信度"
          icon={<ScanLine />}
          actions={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-caption text-ink-400">按来源分栏</span>
              <Badge tone="neutral">{workspace.evidences.length} 条</Badge>
            </div>
          }
        >
          <EvidenceTable evidences={workspace.evidences} />
        </SectionCard>
        <div className="grid gap-5 lg:grid-cols-2">
          <SectionCard title="来源权重" icon={<Layers />}>
            <FusionWeightsTable compact />
          </SectionCard>
          <SectionCard
            title="修订时间线"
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
