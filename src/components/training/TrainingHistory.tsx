import { useEffect, useState } from 'react'
import { useAppData, useLearnerMap, useScriptMap } from '@/context/AppDataContext'
import { Badge, Button } from '@/components/ui'
import { errorMessage } from '@/hooks/useAsyncAction'
import { helpLevelLabel } from '@/training/session'
import { TRAINING_SYNC, pendingSessions, sendSession, useTrainingScope } from '@/training/pending'
import type { InteractionEvidence } from '@/types'

export function TrainingSync() {
  const scope = useTrainingScope()
  const { services, refreshAll } = useAppData()
  useEffect(() => {
    if (!scope) return
    let active = true
    const flush = async () => {
      let changed = false
      for (const item of pendingSessions(scope)) {
        if (!active) return
        try {
          await sendSession(scope, services.evidence, item)
          changed = true
        } catch { /* 保留原会话，供下次联网或手动重试 */ }
      }
      if (active && changed) void refreshAll(true)
    }
    const retry = () => { if (!document.hidden) void flush() }
    void flush()
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', retry)
    return () => {
      active = false
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', retry)
    }
  }, [scope, services, refreshAll])
  return null
}

export function TrainingHistory({ learner }: { learner: string }) {
  const scope = useTrainingScope()
  const { services, refreshAll } = useAppData()
  const learners = useLearnerMap()
  const scripts = useScriptMap()
  const [tick, setTick] = useState(0)
  const [saved, setSaved] = useState<InteractionEvidence[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const reload = () => setTick(n => n + 1)
  useEffect(() => {
    let active = true
    setError('')
    window.addEventListener(TRAINING_SYNC, reload)
    void services.evidence.listTrainingSessions().then(rows => {
      if (active) setSaved(rows)
    }).catch(cause => { if (active) setError(errorMessage(cause)) })
    return () => { active = false; window.removeEventListener(TRAINING_SYNC, reload) }
  }, [services, tick, scope])

  const known = new Set(saved?.map(item => item.idempotencyKey))
  const pending = pendingSessions(scope).filter(item => !known.has(item.idempotencyKey))
  const rows = [...pending, ...(saved ?? [])].filter(item => learner === 'all' || item.learnerId === learner)
  return (
    <div className="divide-y divide-line px-5">
      {error && <div role="alert" className="flex items-center gap-3 py-3 text-danger-600">
        {error}<Button size="sm" variant="outline" onClick={reload}>重新读取</Button>
      </div>}
      {!error && !saved && <p role="status" className="py-5">正在读取训练记录…</p>}
      {!error && saved && !rows.length && <p className="py-5 text-ink-500">暂无训练记录</p>}
      {rows.map(item => {
        const member = learners.get(item.learnerId)
        const steps = item.metrics.steps ?? []
        const offline = !known.has(item.idempotencyKey)
        return (
          <details key={item.idempotencyKey} className="py-4">
            <summary className="cursor-pointer text-label font-medium text-ink-800">
              {member ? member.name + ' · ' + member.code : '学员档案不可用'}　{scripts.get(item.scriptId ?? '')?.name}
              <span className="mx-3 text-ink-500">{steps[0] && new Date(steps[0].startedAt).toLocaleString()}</span>
              <Badge tone={offline ? 'warning' : 'success'}>{offline ? '待同步' : item.metrics.abandoned ? '提前结束' : '训练完成'}</Badge>
            </summary>
            {steps.map((step, index) => (
              <div key={index} className="mt-3 break-words text-label text-ink-700">
                {index + 1}. {step.stepTitle} · {step.result === 'abandoned' ? '退出' : step.result === 'not_completed' ? '未完成' : helpLevelLabel(step.helpLevel)}
                {step.note && <p className="mt-1 text-ink-600">{step.note}</p>}
              </div>
            ))}
            {offline && <Button size="sm" className="mt-3" loading={busy === item.idempotencyKey} disabled={!!busy}
              onClick={async () => {
                setBusy(item.idempotencyKey)
                try {
                  await sendSession(scope, services.evidence, item)
                  void refreshAll(true)
                } catch (cause) { setError(errorMessage(cause)) }
                finally { setBusy('') }
              }}>重新同步</Button>}
          </details>
        )
      })}
    </div>
  )
}
