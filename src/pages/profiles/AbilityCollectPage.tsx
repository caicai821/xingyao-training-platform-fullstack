import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronDown, FileSearch, Sparkles, Upload, Users } from 'lucide-react'
import { useAbilityWorkspace } from '@/hooks/useAbilityWorkspace'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, Button, Card, EmptyState, SectionCard } from '@/components/ui'
import { AbilityLearnerBar } from '@/components/domain/AbilityLearnerBar'
import { EvidencePanel } from '@/components/domain/EvidencePanel'
import { SampleAnalysisList } from '@/components/domain/analysis/SampleAnalysisList'
import { sampleAnalysisNotice } from '@/components/domain/analysis/SampleAnalysisResultCard'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'

export default function AbilityCollectPage() {
  const [searchParams] = useSearchParams()
  const [samplesOpen, setSamplesOpen] = useState(() => searchParams.get('sampleRecords') === '1')
  const workspace = useAbilityWorkspace({ includeSamples: samplesOpen })
  const { services } = useAppData()
  const { toast } = useToast()
  const history = workspace.sampleHistory

  const analyzeSample = async (sampleId: string) => {
    try {
      const result = await services.evidence.analyzeSample(sampleId)
      workspace.handleChanged()
      if (result.status === 'failed') {
        toast({ tone: 'error', title: '样本分析失败', description: result.error?.message })
      } else {
        toast(sampleAnalysisNotice(result))
      }
    } catch (cause) {
      toast({ tone: 'error', title: '样本分析失败', description: errorMessage(cause) })
    }
  }

  const header = (
    <PageHeader
      title="采集与交互"
      description="上传样本或记录场景交互。有可评分的观察时，画像会随之更新。"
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
      <Card className="mt-4">
        <details className="group" open={samplesOpen} onToggle={(event) => setSamplesOpen(event.currentTarget.open)}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-card px-4 py-3 text-label font-semibold text-ink-800 transition-colors hover:bg-warm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-600/15 sm:px-5 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2">
              <FileSearch aria-hidden="true" className="size-4 text-ink-400" />
              查看样本记录
            </span>
            <ChevronDown aria-hidden="true" className="size-4 text-ink-400 transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-line px-4 py-4 sm:px-5">
            {!history ? (
              <p role="status" className="text-caption text-ink-500">正在加载样本记录…</p>
            ) : history.error ? (
              <Alert tone="danger" title="样本记录加载失败" description={history.error} />
            ) : (
              <SampleAnalysisList key={workspace.learnerId} samples={history.items} onAnalyze={analyzeSample} />
            )}
          </div>
        </details>
      </Card>
    </div>
  )
}
