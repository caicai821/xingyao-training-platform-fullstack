import { useMemo, useState, type ReactNode } from 'react'
import type { Features } from '@/services/fnirs'
import { fmt } from '@/services/fnirs'
import { cn } from '@/lib/utils'
import { FeatureBarChart, formatFeature, type BarDatum } from './Charts'
import { levelText, qualityLevel } from './ChannelRail'
import { MiniSelect, Segmented } from './controls'

export const featureItems = [
  { key: 'mean', label: '均值', unit: 'µmol/L' },
  { key: 'relative', label: '均值相对静息', unit: 'µmol/L' },
  { key: 'sd', label: '标准差', unit: 'µmol/L' },
  { key: 'max', label: '最大值', unit: 'µmol/L' },
  { key: 'min', label: '最小值', unit: 'µmol/L' },
  { key: 'range', label: '峰峰值', unit: 'µmol/L' },
  { key: 'slope', label: '斜率', unit: 'µmol/L/s' },
  { key: 'area', label: '曲线面积', unit: 'µmol·s/L' },
  { key: 'peakAt', label: '达峰时间', unit: 's' },
] as const

type FeatureKey = (typeof featureItems)[number]['key']

export type WindowPreset = { label: string; start: number; end: number }

export function windowLabelOf(start: number, end: number) {
  return start + ' – ' + end + ' s'
}

export function FeatureTab({
  features,
  error,
  channel,
  component,
  componentControl,
  start,
  end,
  presets,
  setWindow,
  select,
  goSignal,
}: {
  features?: Features
  error?: string
  channel: number
  component: string
  componentControl: ReactNode
  start: number
  end: number
  presets: WindowPreset[]
  setWindow: (start: number, end: number, mark?: number) => void
  select: (n: number) => void
  goSignal: () => void
}) {
  const [feature, setFeature] = useState<FeatureKey>('mean')
  const [view, setView] = useState<'channels' | 'trend'>('channels')
  const [sort, setSort] = useState<'channel' | FeatureKey>('channel')
  const unit = featureItems.find((item) => item.key === feature)?.unit ?? 'µmol/L'
  const metricLabel = featureItems.find((item) => item.key === feature)?.label ?? ''
  const matrix = features?.matrix ?? []
  const trend = features?.trend ?? []
  const row = matrix.find((item) => item.channel === channel) ?? matrix[channel - 1]
  const stats = row?.stats ?? null
  const presetMatch = presets.find(
    (preset) => Math.abs(preset.start - start) < 1e-6 && Math.abs(preset.end - end) < 1e-6,
  )
  const sorted = useMemo(() => {
    const list = [...matrix]
    if (sort !== 'channel')
      list.sort(
        (a, b) => (b.stats?.[sort] ?? -Infinity) - (a.stats?.[sort] ?? -Infinity),
      )
    return list
  }, [matrix, sort])
  const max = Math.max(...matrix.map((item) => Math.abs(item.stats?.[feature] ?? 0)), 1e-12)
  const validChannels = matrix.filter((item) => item.stats).length
  const channelBars: BarDatum[] = matrix.map((item) => {
    const value = item.stats?.[feature] ?? null
    return {
      key: item.channel,
      label: 'CH' + item.channel,
      value,
      active: item.channel === channel,
      title:
        'CH' +
        item.channel +
        ' · ' +
        (value == null
          ? item.reason || '无有效点'
          : metricLabel + ' ' + formatFeature(feature, value) + ' ' + unit),
      onClick: () => select(item.channel),
    }
  })
  const trendBars: BarDatum[] = trend.map((point) => {
    const value = point.stats?.[feature] ?? null
    return {
      key: point.mid,
      label: point.mid + ' s',
      value,
      active: Math.abs(point.mid - (start + end) / 2) < 1e-6 && Math.abs(end - start - 20) < 1e-6,
      title:
        point.mid +
        ' s · ' +
        (value == null
          ? point.reason || '窗口不完整'
          : metricLabel + ' ' + formatFeature(feature, value) + ' ' + unit),
      onClick: () => setWindow(point.mid - 10, point.mid + 10, point.mid),
    }
  })
  function pickPreset(value: string) {
    const preset = presets.find((item) => item.label === value)
    if (preset) setWindow(preset.start, preset.end, undefined)
  }
  function trendChart(height: number, emptyText: string) {
    if (!trend.length)
      return <div className="grid h-24 place-items-center text-label text-ink-400">{emptyText}</div>
    if (trend.length === 1) {
      const point = trend[0]
      const value = point.stats?.[feature]
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-warm/60 px-3 py-2 text-[11px] text-ink-600">
          <span>
            窗口中点 <strong className="tnum text-ink-800">{point.mid} s</strong>
          </span>
          <span>
            {metricLabel}{' '}
            <strong className="tnum text-ink-900">
              {formatFeature(feature, value)} {unit}
            </strong>
          </span>
          <span>
            {point.n}/{point.expected} 点
            {point.reason ? ' · ' + point.reason : ''}
          </span>
        </div>
      )
    }
    return (
      <FeatureBarChart
        items={trendBars}
        unit={metricLabel + ' · ' + unit}
        ariaLabel="滑窗分布"
        height={height}
      />
    )
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-label font-semibold text-ink-900">通道特征</h3>
          <MiniSelect label="窗口" value={presetMatch?.label ?? 'custom'} onChange={pickPreset}>
            {!presetMatch && <option value="custom">{windowLabelOf(start, end)}</option>}
            {presets.map((preset) => (
              <option key={preset.label} value={preset.label}>
                {preset.label}
              </option>
            ))}
          </MiniSelect>
          {componentControl}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={view}
            options={[
              { value: 'channels', label: '通道对比' },
              { value: 'trend', label: '窗口分布' },
            ]}
            onChange={setView}
          />
          <MiniSelect label="指标" value={feature} onChange={(value) => setFeature(value as FeatureKey)}>
            {featureItems.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </MiniSelect>
        </div>
      </div>
      {error && <div className="rounded-control bg-danger-50 px-3 py-2 text-label text-danger-600">{error}</div>}
      {!features ? (
        !error && <div className="py-8 text-center text-label text-ink-400">读取窗口中…</div>
      ) : (
        <>
          <div className="rounded-control border border-line bg-white p-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h4 className="text-label font-semibold text-ink-800">
                  {view === 'channels'
                    ? '通道对比 · ' + metricLabel
                    : 'CH' + channel + ' · 窗口分布 · ' + metricLabel}
                </h4>
                <span className="text-[10px] text-ink-400">{unit}</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-ink-500">
                {view === 'channels' ? (
                  <>
                    <span>
                      有效通道 <strong className="tnum text-ink-800">{validChannels}</strong> / {matrix.length}
                    </span>
                    <span className="text-ink-400">点击柱形切换通道</span>
                  </>
                ) : (
                  <span>
                    窗长 20 s · 步长 5 s · {trend.length} 个窗口
                  </span>
                )}
              </div>
            </div>
            {view === 'channels' ? (
              <FeatureBarChart
                items={channelBars}
                unit={unit}
                ariaLabel="48 通道特征对比"
              />
            ) : (
              trendChart(160, '当前窗口不足 20 秒，无滑窗分布')
            )}
          </div>
          <div className="rounded-control border border-line bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h4 className="text-label font-semibold text-ink-900">
                  CH{channel} · {presetMatch?.label ?? windowLabelOf(start, end)}
                </h4>
                <span className="text-[11px] text-ink-500">
                  {row ? row.n + ' / ' + row.expected + ' 个有效点' : '—'}
                </span>
                {row?.reason && <span className="text-[11px] text-warning-600">{row.reason}</span>}
              </div>
              <button
                type="button"
                onClick={goSignal}
                className="text-[11px] font-medium text-brand-600 hover:text-brand-700"
              >
                查看该窗曲线 →
              </button>
            </div>
            {stats ? (
              <div className="grid grid-cols-2 gap-px overflow-hidden bg-line sm:grid-cols-3">
                {featureItems.map((item) => (
                  <div key={item.key} className="min-w-0 bg-white px-3 py-2">
                    <div className="text-[10px] leading-4 text-ink-400">
                      {item.label} · {item.unit}
                    </div>
                    <div className="tnum mt-0.5 text-base font-semibold leading-6 text-ink-900">
                      {formatFeature(item.key, stats[item.key])}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-3 py-5 text-label text-warning-600">
                {row?.reason || '当前窗口无完整有效的浓度数据'}
              </div>
            )}
          </div>
          {view === 'channels' && (
            <div className="rounded-control border border-line bg-white p-2.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-label font-semibold text-ink-800">
                  CH{channel} · 滑窗趋势
                </h4>
                <span className="text-[10px] text-ink-400">窗长 20 s · 步长 5 s · 按窗口中点显示</span>
              </div>
              {trendChart(118, '当前窗口不足 20 秒，无滑窗趋势')}
            </div>
          )}
          <div className="overflow-hidden rounded-control border border-line bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
              <h4 className="text-label font-semibold text-ink-900">通道窗口特征矩阵</h4>
              <span className="text-[10px] text-ink-400">
                20 秒滑窗 · 步长 5 秒 · {metricLabel} ({unit})
              </span>
            </div>
            <div className="max-h-[360px] overflow-auto">
              <table className="w-full min-w-[880px] text-left text-[11px] tabular-nums">
                <thead className="sticky top-0 z-10 bg-warm text-ink-500">
                  <tr className="border-b border-line">
                    <th className="px-2 py-1.5 font-medium">通道</th>
                    <th className="px-2 py-1.5 font-medium">质检</th>
                    <th className="px-2 py-1.5 font-medium">点数</th>
                    {featureItems.map((item) => (
                      <th key={item.key} className="px-2 py-1.5 font-medium">
                        <button
                          type="button"
                          onClick={() => setSort(sort === item.key ? 'channel' : item.key)}
                          className={cn(
                            'hover:text-brand-700',
                            sort === item.key && 'font-semibold text-brand-700',
                            feature === item.key && 'text-ink-900',
                          )}
                        >
                          {item.label}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((item) => (
                    <tr
                      key={item.channel}
                      onClick={() => select(item.channel)}
                      className={cn(
                        'cursor-pointer border-b border-line/60 last:border-0 hover:bg-warm',
                        item.channel === channel && 'bg-brand-50/70',
                      )}
                    >
                      <td className="px-2 py-1.5 font-medium text-ink-800">CH{item.channel}</td>
                      <td className="px-2 py-1.5 text-ink-500">
                        {levelText[qualityLevel(item.level)]}
                      </td>
                      <td className="px-2 py-1.5 text-ink-500">
                        {item.n}/{item.expected}
                      </td>
                      {item.reason ? (
                        <td colSpan={9} className="px-2 py-1.5 text-warning-600">
                          {item.reason}
                        </td>
                      ) : (
                        featureItems.map((entry) => (
                          <td
                            key={entry.key}
                            className={cn(
                              'px-2 py-1.5',
                              entry.key === feature ? 'font-medium text-ink-900' : 'text-ink-600',
                            )}
                            style={
                              entry.key === feature
                                ? {
                                    background:
                                      'linear-gradient(90deg,var(--color-brand-100) ' +
                                      ((Math.abs(item.stats?.[entry.key] ?? 0) / max) * 100).toFixed(1) +
                                      '%,transparent 0)',
                                  }
                                : undefined
                            }
                          >
                            {formatFeature(entry.key, item.stats?.[entry.key])}
                          </td>
                        ))
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="text-[10px] text-ink-400">
            最近窗口 {fmt(trend.at(-1)?.mid, 0)} s · 窗口特征版本 {features.stage ?? 'final'} ·{' '}
            {features.component ?? component}
          </div>
        </>
      )}
    </div>
  )
}
