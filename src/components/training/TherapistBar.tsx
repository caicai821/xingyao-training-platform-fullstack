import { Pause, Play, RotateCcw, Square } from 'lucide-react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { PromptLevel, TrainingStepResultValue } from '@/types/training'

const HELP_LABELS = ['独立', '视觉卡', '手势', '口头', '示范', '身体辅助']

export function TherapistBar({
  helpLevel,
  onHelpLevel,
  note,
  onNote,
  onResult,
  onRepeat,
  onPause,
  paused,
  onEnd,
  observationKeys,
  allowRepeat = true,
}: {
  helpLevel: PromptLevel
  onHelpLevel: (level: PromptLevel) => void
  note: string
  onNote: (value: string) => void
  onResult: (result: Extract<TrainingStepResultValue, 'independent' | 'prompted' | 'not_completed'>) => void
  onRepeat: () => void
  onPause: () => void
  paused: boolean
  onEnd: () => void
  observationKeys: string[]
  allowRepeat?: boolean
}) {
  return (
    <div className="pointer-events-auto w-full rounded-2xl border border-white/15 bg-ink-950/82 p-4 text-white shadow-2xl backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-medium tracking-wide text-white/55">治疗师控制</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {observationKeys.map((key) => (
            <span key={key} className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/60">
              观察：{key}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-2 grid grid-cols-6 gap-1.5">
        {HELP_LABELS.map((label, level) => (
          <button
            key={label}
            type="button"
            onClick={() => onHelpLevel(level as PromptLevel)}
            className={cn(
              'rounded-lg border px-1 py-1.5 text-[10px] leading-4 transition',
              helpLevel === level
                ? 'border-brand-300 bg-brand-500/25 text-white'
                : 'border-white/10 bg-white/5 text-white/55 hover:bg-white/10',
            )}
          >
            <span className="block font-medium">{level}</span>
            {label}
          </button>
        ))}
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <input
          value={note}
          onChange={(event) => onNote(event.target.value)}
          placeholder="备注：情绪、提示方式、需要下次注意的点…"
          className="h-9 rounded-lg border border-white/10 bg-white/5 px-3 text-[11px] text-white placeholder:text-white/30 focus:border-brand-300 focus:outline-none"
          maxLength={300}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            className="flex-1 bg-success-600 text-white hover:bg-success-700"
            onClick={() => onResult('independent')}
          >
            独立完成
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="flex-1 border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"
            onClick={() => onResult('prompted')}
            disabled={helpLevel === 0}
            title={helpLevel === 0 ? '请先选择 1–5 级提示' : undefined}
          >
            提示后完成
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="flex-1 text-white/60 hover:bg-white/10 hover:text-white"
            onClick={() => onResult('not_completed')}
          >
            未完成
          </Button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {allowRepeat && (
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw />}
              onClick={onRepeat}
              className="text-white/65 hover:bg-white/10 hover:text-white"
            >
              重复提示
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={paused ? <Play /> : <Pause />}
            onClick={onPause}
            className="text-white/65 hover:bg-white/10 hover:text-white"
          >
            {paused ? '继续' : '暂停'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Square />}
            onClick={onEnd}
            className="text-danger-200 hover:bg-danger-500/15 hover:text-danger-100"
          >
            结束会话
          </Button>
        </div>
        <p className="text-[9px] text-white/30">
          快捷键：0–5 提示等级 · Enter 独立 · Backspace 未完成
          {allowRepeat ? ' · R 重复' : ''} · P 暂停
        </p>
      </div>
    </div>
  )
}
