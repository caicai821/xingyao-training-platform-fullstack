import { Eye, Hand, Hourglass, MessageCircle, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { TrainingStepPlan } from '@/types/training'

const interactionMeta = {
  look: { icon: Eye, label: '看一看' },
  tap_target: { icon: Hand, label: '指一指' },
  choose_card: { icon: Hand, label: '选一选' },
  wait: { icon: Hourglass, label: '等一等' },
  sequence: { icon: Hand, label: '排一排' },
  therapist_record: { icon: MessageCircle, label: '说一说 / 做一做' },
} as const

export function TrainingHUD({
  step,
  stepIndex,
  totalSteps,
  onRepeat,
  ttsEnabled,
  ttsDisabled = false,
}: {
  step: TrainingStepPlan
  stepIndex: number
  totalSteps: number
  onRepeat: () => void
  ttsEnabled: boolean
  ttsDisabled?: boolean
}) {
  const meta = interactionMeta[step.interaction.kind] ?? interactionMeta.therapist_record
  const Icon = meta.icon
  const hasPrompt = Boolean(step.promptText.trim())
  return (
    <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-white/15 bg-ink-950/72 p-5 text-white shadow-2xl backdrop-blur-md sm:p-6">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/55">
        <span className="rounded-full bg-white/10 px-2.5 py-1">
          第 {stepIndex + 1} / {totalSteps} 步
        </span>
        <span className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1">
          <Icon className="size-3.5" />
          {meta.label}
        </span>
        {step.interaction.kind === 'wait' && (
          <span className="rounded-full bg-amber-300/15 px-2.5 py-1 text-amber-100/80">
            不显示倒计时
          </span>
        )}
      </div>
      <p className="mt-3 text-[13px] font-medium text-white/60">{step.title}</p>
      {hasPrompt ? (
        <p className="mt-2 text-balance text-[22px] font-semibold leading-9 text-white sm:text-[26px] sm:leading-10">
          {step.promptText}
        </p>
      ) : (
        <p className="mt-2 text-[13px] leading-6 text-white/45">
          本步骤不播放语音，治疗师按画面与观察点记录即可。
        </p>
      )}
      {hasPrompt && !ttsDisabled && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            icon={<Volume2 />}
            onClick={onRepeat}
            disabled={!ttsEnabled}
            className={cn(
              'border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white',
              !ttsEnabled && 'opacity-40',
            )}
          >
            再听一遍
          </Button>
          <span className="text-[10px] text-white/35">
            提示一次只呈现一个指令；治疗师可暂停、重复或降级提示。
          </span>
        </div>
      )}
    </div>
  )
}
