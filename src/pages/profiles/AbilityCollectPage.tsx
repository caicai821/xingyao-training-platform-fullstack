import { Link } from 'react-router-dom'
import { Sparkles, Upload, Users } from 'lucide-react'
import { useAbilityWorkspace } from '@/hooks/useAbilityWorkspace'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button, Card, EmptyState, SectionCard } from '@/components/ui'
import { AbilityLearnerBar } from '@/components/domain/AbilityLearnerBar'
import { EvidencePanel } from '@/components/domain/EvidencePanel'

export default function AbilityCollectPage() {
  const workspace = useAbilityWorkspace()

  const header = (
    <PageHeader
      title="采集与交互"
      description="上传观察样本，或记录一次场景交互；新证据会自动进入十二维能力画像。"
      breadcrumbs={[{ label: '能力画像', to: '/profiles' }, { label: '采集与交互' }]}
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
            description="先建立学员档案，再采集样本与场景交互记录。"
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
    <div className="flex min-h-[calc(100svh-7rem)] flex-col animate-fade-up">
      {header}
      <AbilityLearnerBar
        learners={workspace.learners}
        learner={workspace.learner}
        learnerId={workspace.learnerId}
        activeEvidenceCount={workspace.activeEvidenceCount}
        onChange={workspace.changeLearner}
        onRefresh={workspace.handleChanged}
      />
      <SectionCard
        title="样本采集"
        icon={<Upload />}
        className="flex flex-1 flex-col"
        contentClassName="flex flex-1 flex-col"
      >
        <EvidencePanel learnerId={workspace.learnerId} />
      </SectionCard>
    </div>
  )
}
