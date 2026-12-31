import type { Quality } from '@/services/fnirs'
import { fmt } from '@/services/fnirs'
import { cn } from '@/lib/utils'

export type QualityLevel = 'GOOD' | 'REVIEW' | 'BAD' | 'INSUFFICIENT'

export const levelText: Record<string, string> = {
  GOOD: '良好',
  REVIEW: '待复核',
  BAD: '不合格',
  INSUFFICIENT: '数据不足',
}

export const levelBadge: Record<string, string> = {
  GOOD: 'bg-brand-50 text-brand-700 ring-brand-200',
  REVIEW: 'bg-warning-50 text-warning-600 ring-warning-500/30',
  BAD: 'bg-danger-50 text-danger-600 ring-danger-300/60',
  INSUFFICIENT: 'bg-muted text-ink-500 ring-line-strong',
}

export function qualityLevel(level: string): QualityLevel {
  return level === 'GOOD' || level === 'REVIEW' || level === 'BAD' ? level : 'INSUFFICIENT'
}

const pad = (n: number) => String(n).padStart(2, '0')

function tone(level: string, included: boolean) {
  const key = qualityLevel(level)
  if (!included) return 'border-line bg-muted text-ink-400'
  if (key === 'GOOD') return 'border-brand-200/80 bg-brand-50 text-ink-700'
  if (key === 'REVIEW') return 'border-warning-500/30 bg-warning-50 text-warning-600'
  if (key === 'BAD') return 'border-danger-300/60 bg-danger-50 text-danger-600'
  return 'border-line bg-muted text-ink-400'
}

const dot: Record<QualityLevel, string> = {
  GOOD: 'bg-brand-500',
  REVIEW: 'bg-warning-500',
  BAD: 'bg-danger-500',
  INSUFFICIENT: 'bg-ink-300',
}

const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0)

export function ChannelRail({
  channels,
  channel,
  select,
}: {
  channels: Quality[]
  channel: number
  select: (n: number) => void
}) {
  const qc = channels.find((c) => c.channel === channel) ?? channels[channel - 1]
  const counts: Record<QualityLevel, number> = { GOOD: 0, REVIEW: 0, BAD: 0, INSUFFICIENT: 0 }
  for (const row of channels) counts[qualityLevel(row.level)]++
  if (!qc)
    return (
      <div className="rounded-card border border-line bg-surface p-3 shadow-card text-label text-ink-500">
        通道质量读取中…
      </div>
    )
  const level = qualityLevel(qc.level)
  const paired = pct(qc.paired, qc.expected)
  const valid = pct(qc.validCount, qc.expected)
  const motion = qc.motionCount ?? 0
  const jumps = qc.jumpCount ?? 0
  const motionPct = pct(motion, qc.expected)
  return (
    <div className="rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h2 className="text-label font-semibold text-ink-900">通道质量</h2>
        <span className="text-[11px] text-ink-400">按采集编号</span>
      </div>
      <div className="space-y-2.5 p-3">
        <div className="grid grid-cols-6 gap-1" role="group" aria-label="48 通道质量">
          {channels.map((row) => {
            const active = row.channel === channel
            return (
              <button
                key={row.channel}
                type="button"
                onClick={() => select(row.channel)}
                title={
                  'CH' +
                  pad(row.channel) +
                  ' · ' +
                  (levelText[qualityLevel(row.level)] ?? row.level) +
                  (row.included ? ' · 纳入' : ' · 排除') +
                  ' · S' +
                  row.source +
                  '–D' +
                  row.detector
                }
                aria-pressed={active}
                aria-label={'通道 ' + row.channel}
                className={cn(
                  'tnum h-8 rounded-md border text-[11px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
                  active
                    ? 'border-brand-700 bg-brand-600 text-white shadow-sm'
                    : cn(tone(row.level, row.included), 'hover:brightness-[0.97]'),
                  !row.included && !active && 'line-through',
                )}
              >
                {pad(row.channel)}
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-control border border-line/70 bg-warm px-2.5 py-2 text-[11px] text-ink-600">
          {(
            [
              ['GOOD', '良好'],
              ['REVIEW', '待复核'],
              ['BAD', '不合格'],
              ['INSUFFICIENT', '数据不足'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <span className={cn('size-1.5 rounded-full', dot[key])} />
                {label}
              </span>
              <strong className="tnum font-semibold text-ink-800">{counts[key]}</strong>
            </div>
          ))}
        </div>
        <div className="border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <strong className="text-label text-ink-900">
              CH{qc.channel} · S{qc.source}–D{qc.detector}
            </strong>
            <span className="inline-flex items-center gap-1">
              <span
                className={cn(
                  'rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset',
                  levelBadge[level],
                )}
              >
                {levelText[level]}
              </span>
              <span className="text-[10px] text-ink-400">{qc.included ? '纳入' : '排除'}</span>
            </span>
          </div>
          <div
            className={cn(
              'mt-1 text-[11px] leading-4',
              qc.reasons.length ? 'text-warning-600' : 'text-ink-500',
            )}
          >
            {qc.reasons.length ? qc.reasons.join('、') : '未发现主波长异常'}
          </div>
          <dl className="mt-1.5 text-[11px] leading-4">
            {[
              ['光强配对有效率', paired.toFixed(1) + '%'],
              ['浓度有效率', valid.toFixed(1) + '%'],
              ['光强突变', jumps + ' 点'],
              ['疑似运动伪迹', motion + ' 点 · ' + motionPct.toFixed(1) + '%'],
              ['探头间距 / PPF', fmt(qc.distanceMm, 2) + ' mm / ' + qc.ppf],
              ['浓度输出', qc.validCount.toLocaleString() + ' 点'],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex items-baseline justify-between gap-2 border-b border-line/60 py-1 last:border-0"
              >
                <dt className="text-ink-500">{label}</dt>
                <dd className="tnum font-medium text-ink-800">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-2 grid grid-cols-3 gap-1">
            {qc.waves.map((wave) => (
              <div
                key={wave.wave}
                title={
                  wave.wave +
                  ' nm · CV ' +
                  fmt(wave.cv, 2) +
                  '% · 偏低 ' +
                  wave.low +
                  ' · 偏高 ' +
                  wave.high +
                  ' · 缺失 ' +
                  wave.missing +
                  ' · 突变 ' +
                  wave.jumps +
                  ' · 参考光强 ' +
                  fmt(wave.reference, 1) +
                  ' · ' +
                  (wave.usable ? '可用' : '复核')
                }
                className={cn(
                  'rounded-md border px-1.5 py-1 text-center',
                  wave.usable
                    ? 'border-brand-200/70 bg-brand-50/70 text-brand-700'
                    : 'border-warning-500/30 bg-warning-50 text-warning-600',
                )}
              >
                <div className="text-[9px] leading-none opacity-70">{wave.wave} nm</div>
                <div className="tnum mt-0.5 text-[11px] font-semibold leading-none">
                  {fmt(wave.cv, 2)}%
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
