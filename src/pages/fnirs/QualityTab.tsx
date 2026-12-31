import { useState } from 'react'
import { Button, Input } from '@/components/ui'
import type { Quality, Report, Session } from '@/services/fnirs'
import { fmt } from '@/services/fnirs'
import { cn } from '@/lib/utils'
import { Cap } from './Charts'
import { levelBadge, levelText, qualityLevel } from './ChannelRail'

function pct(n: number, d: number) {
  return d > 0 ? ((n / d) * 100).toFixed(1) + '%' : '—'
}

export function QualityTab({
  session,
  r,
  qc,
  channel,
  select,
  canEdit,
  excluded,
  act,
  goSignal,
  exportHref,
}: {
  session: Session
  r: Report
  qc: Quality
  channel: number
  select: (n: number) => void
  canEdit: boolean
  excluded: boolean
  act: (endpoint: string, body?: unknown) => void
  goSignal: () => void
  exportHref?: string
}) {
  const [reason, setReason] = useState('')
  const level = qualityLevel(qc.level)
  const counts = { GOOD: 0, REVIEW: 0, BAD: 0, INSUFFICIENT: 0 }
  for (const row of r.channels) counts[qualityLevel(row.level)]++
  const waveStats = [730, 808, 850].map((wave) => {
    const checks = r.channels.flatMap((row) => row.waves.filter((entry) => entry.wave === wave))
    return {
      wave,
      total: checks.length,
      usable: checks.filter((entry) => entry.usable).length,
      noReference: checks.filter((entry) => entry.reference === null).length,
      flagged: checks.filter((entry) => entry.low || entry.high || entry.missing || entry.jumps).length,
    }
  })
  return (
    <div className="space-y-3">
      <div className="rounded-control border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h3 className="text-label font-semibold text-ink-900">本段离线波长质检</h3>
          {exportHref && <a href={exportHref} className="text-label font-medium text-brand-700">导出本段质检 CSV</a>}
        </div>
        <div className="overflow-auto">
          <table className="w-full min-w-[440px] text-left text-xs tabular-nums">
            <thead className="bg-warm text-ink-600">
              <tr>{['波长', '可用通道', '无参考光强', '有光强异常的通道'].map((label) => (
                <th key={label} className="px-3 py-1.5 font-medium">{label}</th>
              ))}</tr>
            </thead>
            <tbody>
              {waveStats.map((row) => (
                <tr key={row.wave} className="border-t border-line/60">
                  <td className="px-3 py-1.5 font-medium">{row.wave} nm</td>
                  <td className="px-3">{row.total ? row.usable + ' / ' + row.total : ''}</td>
                  <td className="px-3">{row.total ? row.noReference : ''}</td>
                  <td className="px-3">{row.total ? row.flagged : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="overflow-hidden rounded-control border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-label font-semibold text-ink-900">
              CH{qc.channel} · S{qc.source}–D{qc.detector}
            </h3>
            <span
              className={cn(
                'rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset',
                levelBadge[level],
              )}
            >
              {levelText[level]}
            </span>
            <span className="text-[11px] text-ink-500">
              {qc.included ? '纳入分析' : '排除分析'} · 配对有效 {qc.paired}/{qc.expected} · 浓度有效{' '}
              {qc.validCount}/{qc.expected}
            </span>
          </div>
          <button
            type="button"
            onClick={goSignal}
            className="text-[11px] font-medium text-brand-600 hover:text-brand-700"
          >
            查看该通道波形 →
          </button>
        </div>
        <div className="grid gap-3 p-3 sm:grid-cols-[220px_minmax(0,1fr)]">
          <div className="rounded-control border border-line bg-warm/60 p-1">
            <Cap channels={r.channels} channel={channel} select={select} />
            <div className="px-1 pb-1 text-center text-[10px] text-ink-400">头帽平面光路 · 点击通道</div>
          </div>
          <div className="min-w-0 space-y-2">
            <div
              className={cn(
                'text-[11px] leading-4',
                qc.reasons.length ? 'font-medium text-warning-600' : 'text-ink-500',
              )}
            >
              {qc.reasons.length ? qc.reasons.join('、') : '未发现主波长异常'}
            </div>
            <div className="overflow-auto rounded-control border border-line">
              <table className="w-full min-w-[620px] text-left text-[11px] tabular-nums">
                <thead className="bg-warm text-ink-500">
                  <tr className="border-b border-line">
                    {['波长', 'CV', '偏低', '偏高', '缺失', '突变', '参考点', '参考光强', '可用性'].map(
                      (head) => (
                        <th key={head} className="px-2 py-1.5 font-medium">
                          {head}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {qc.waves.map((wave) => (
                    <tr key={wave.wave} className="border-b border-line/60 last:border-0">
                      <td className="px-2 py-1.5 font-medium text-ink-800">{wave.wave} nm</td>
                      <td className="px-2 py-1.5">{wave.cv == null ? '' : fmt(wave.cv, 2) + '%'}</td>
                      <td className="px-2 py-1.5">{wave.low}</td>
                      <td className="px-2 py-1.5">{wave.high}</td>
                      <td className="px-2 py-1.5">{wave.missing}</td>
                      <td className="px-2 py-1.5">{wave.jumps}</td>
                      <td className="px-2 py-1.5">{wave.referenceCount}</td>
                      <td className="px-2 py-1.5">{fmt(wave.reference, 1)}</td>
                      <td
                        className={cn(
                          'px-2 py-1.5 font-medium',
                          wave.usable ? 'text-brand-700' : 'text-warning-600',
                        )}
                      >
                        {wave.usable ? '可用' : '复核'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-ink-500 sm:grid-cols-4">
              <div>
                光强突变 <strong className="tnum text-ink-800">{qc.jumpCount ?? 0}</strong> 点
              </div>
              <div>
                运动伪迹{' '}
                <strong className="tnum text-ink-800">{qc.motionCount ?? 0}</strong> 点
              </div>
              <div>
                间距 <strong className="tnum text-ink-800">{fmt(qc.distanceMm, 2)}</strong> mm
              </div>
              <div>
                PPF <strong className="tnum text-ink-800">{qc.ppf}</strong>
              </div>
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Input
                  placeholder="人工排除依据"
                  className="h-9 max-w-xs text-label"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!excluded && !reason.trim()}
                  onClick={() =>
                    act('/exclusions', {
                      exclusions: excluded
                        ? session.exclusions.filter((item) => item.channel !== channel)
                        : [...session.exclusions, { channel, reason }],
                    })
                  }
                >
                  {excluded ? '取消排除' : '排除当前通道'}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="overflow-hidden rounded-control border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h3 className="text-label font-semibold text-ink-900">48 通道质检总表</h3>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-ink-500">
            <span>
              良好 <strong className="tnum text-brand-700">{counts.GOOD}</strong>
            </span>
            <span>
              待复核 <strong className="tnum text-warning-600">{counts.REVIEW}</strong>
            </span>
            <span>
              不合格 <strong className="tnum text-danger-600">{counts.BAD}</strong>
            </span>
            <span>
              数据不足 <strong className="tnum text-ink-600">{counts.INSUFFICIENT}</strong>
            </span>
          </div>
        </div>
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full min-w-[980px] text-left text-[11px] tabular-nums">
            <thead className="sticky top-0 z-10 bg-warm text-ink-500">
              <tr className="border-b border-line">
                {[
                  '通道',
                  '光路',
                  '等级',
                  '纳入',
                  '配对有效',
                  '浓度有效',
                  '突变',
                  '运动',
                  '间距 mm',
                  'PPF',
                  'CV 730',
                  'CV 808',
                  'CV 850',
                  '异常原因',
                ].map((head) => (
                  <th key={head} className="whitespace-nowrap px-2 py-1.5 font-medium">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.channels.map((row) => {
                const rowLevel = qualityLevel(row.level)
                const cv = (waveNumber: number) =>
                  row.waves.find((wave) => wave.wave === waveNumber)?.cv ?? null
                const usable = (waveNumber: number) =>
                  row.waves.find((wave) => wave.wave === waveNumber)?.usable ?? false
                return (
                  <tr
                    key={row.channel}
                    onClick={() => select(row.channel)}
                    className={cn(
                      'cursor-pointer border-b border-line/60 last:border-0 hover:bg-warm',
                      row.channel === channel && 'bg-brand-50/70',
                    )}
                  >
                    <td className="px-2 py-1.5 font-medium text-ink-800">CH{row.channel}</td>
                    <td className="px-2 py-1.5 text-ink-500">
                      S{row.source}–D{row.detector}
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset',
                          levelBadge[rowLevel],
                        )}
                      >
                        {levelText[rowLevel]}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-ink-600">{row.included ? '纳入' : '排除'}</td>
                    <td className="px-2 py-1.5" title={row.paired + ' / ' + row.expected}>
                      {pct(row.paired, row.expected)}
                    </td>
                    <td className="px-2 py-1.5" title={row.validCount + ' / ' + row.expected}>
                      {pct(row.validCount, row.expected)}
                    </td>
                    <td className="px-2 py-1.5">{row.jumpCount ?? 0}</td>
                    <td className="px-2 py-1.5">{row.motionCount ?? 0}</td>
                    <td className="px-2 py-1.5">{fmt(row.distanceMm, 2)}</td>
                    <td className="px-2 py-1.5">{row.ppf}</td>
                    {[730, 808, 850].map((waveNumber) => (
                      <td
                        key={waveNumber}
                        className={cn(
                          'px-2 py-1.5',
                          usable(waveNumber) ? 'text-ink-600' : 'font-medium text-warning-600',
                        )}
                      >
                        {cv(waveNumber) == null ? '' : fmt(cv(waveNumber), 2) + '%'}
                      </td>
                    ))}
                    <td className="max-w-[220px] truncate px-2 py-1.5 text-warning-600" title={row.reasons.join('、')}>
                      {row.reasons.length ? row.reasons.join('、') : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
