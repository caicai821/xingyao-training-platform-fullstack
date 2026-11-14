import { useState } from 'react'
import { Workflow } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { Button, SectionCard } from '@/components/ui'

export function InteractionRecorder({
  learnerId,
  scriptId,
  onDone,
}: {
  learnerId: string
  scriptId?: string
  onDone?: () => void
}) {
  const { services } = useAppData()
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!learnerId || busy) return
    setBusy(true)
    try {
      await services.evidence.submitInteraction({
        learnerId,
        sessionId: `session-${Date.now()}`,
        scriptId,
        eventType: 'task_completed',
        metrics: {
          completed: true,
          attempts: 1,
          promptCount: 2,
          durationMs: 96_000,
          accuracy: 0.72,
          helpLevel: 1,
        },
        observationScores: [
          {
            key: '需要的提示次数',
            score: 2,
            confidence: 0.72,
            indicators: { promptCount: 2 },
            evidenceText: '完成第 2 步时共需 2 次口头提示。',
          },
          {
            key: '等待时的表现',
            score: 3,
            confidence: 0.68,
            indicators: { durationMs: 96_000 },
            evidenceText: '等待轮次时能保持在座位。',
          },
          {
            key: '同伴轮流次数',
            score: 3,
            confidence: 0.65,
            indicators: {},
            evidenceText: '与同伴完成了 3 轮轮流。',
          },
        ],
        idempotencyKey: `interaction:${learnerId}:${Date.now()}`,
      })
      onDone?.()
      toast({
        title: '场景交互已上报',
        description: '能力画像已根据最新交互数据自动更新。',
      })
    } catch (cause) {
      toast({ tone: 'error', title: '提交失败', description: errorMessage(cause) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SectionCard
      title="场景交互"
      icon={<Workflow />}
      actions={
        <Button size="sm" variant="outline" loading={busy} onClick={() => void submit()}>
          提交一次交互记录
        </Button>
      }
    >
      <p className="text-caption leading-6 text-ink-500">
        场景任务完成后上报交互证据，系统会自动更新并确认能力画像。当前可先提交一条交互记录验证闭环。
      </p>
    </SectionCard>
  )
}
