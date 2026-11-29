import { useId } from 'react'
import { Layers, Radio, Sparkles } from 'lucide-react'
import { AnimatedNumber } from '@/components/ui'
import { cn } from '@/lib/utils'

export interface Scanning3DStageProps {
  progress?: number
  mode?: 'generation' | 'reconstruction'
  title?: string
  subtitle?: string
  className?: string
  compact?: boolean
}

export function Scanning3DStage({
  progress = 45,
  mode = 'generation',
  title,
  subtitle,
  className,
  compact = false,
}: Scanning3DStageProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const isReconstruction = mode === 'reconstruction'

  const defaultTitle = isReconstruction
    ? '3DGS 实景重建中'
    : '3D 场景生成中'

  const defaultSubtitle = isReconstruction
    ? '正在提取多视角度特征点、解算相机外参并拟合 3D 高斯泼溅辐射场…'
    : '正在构建透视空间拓扑、合成环境贴图并计算交互锚点…'

  const displayTitle = title || defaultTitle
  const displaySubtitle = subtitle || defaultSubtitle

  return (
    <div
      className={cn(
        'relative flex flex-col justify-between overflow-hidden rounded-xl border border-cyan-900/40 bg-ink-950 p-4 text-white shadow-2xl select-none',
        compact ? 'min-h-[220px]' : 'aspect-[16/9] min-h-[280px]',
        className,
      )}
      role="region"
      aria-label={`${displayTitle}：进度 ${progress}%`}
    >
      {/* 3D 透视网格与背景辐射背景 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* 中心辐射光晕 */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-cyan-950/30 via-slate-950/80 to-ink-950" />

        {/* 3D 透视网格地平面（SVG 绘制深度透视灭点） */}
        <svg
          className="absolute inset-0 h-full w-full opacity-40"
          preserveAspectRatio="none"
          viewBox="0 0 1000 600"
        >
          <defs>
            <linearGradient id={`${uid}-grid-fade`} x1="0" y1="0.3" x2="0" y2="1">
              <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.05" />
              <stop offset="40%" stopColor="#22d3ee" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.8" />
            </linearGradient>
            <linearGradient id={`${uid}-beam-glow`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#22d3ee" stopOpacity="0" />
              <stop offset="25%" stopColor="#22d3ee" stopOpacity="0.75" />
              <stop offset="50%" stopColor="#38bdf8" stopOpacity="1" />
              <stop offset="75%" stopColor="#22d3ee" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* 灭点透视射束线 */}
          <g stroke={`url(#${uid}-grid-fade)`} strokeWidth="1">
            <line x1="500" y1="180" x2="0" y2="600" />
            <line x1="500" y1="180" x2="120" y2="600" />
            <line x1="500" y1="180" x2="250" y2="600" />
            <line x1="500" y1="180" x2="380" y2="600" />
            <line x1="500" y1="180" x2="500" y2="600" />
            <line x1="500" y1="180" x2="620" y2="600" />
            <line x1="500" y1="180" x2="750" y2="600" />
            <line x1="500" y1="180" x2="880" y2="600" />
            <line x1="500" y1="180" x2="1000" y2="600" />
          </g>

          {/* 透视地平面横向网格线（间距随近大远小递增） */}
          <g stroke={`url(#${uid}-grid-fade)`} strokeWidth="1">
            <line x1="450" y1="210" x2="550" y2="210" />
            <line x1="410" y1="235" x2="590" y2="235" />
            <line x1="360" y1="268" x2="640" y2="268" />
            <line x1="300" y1="310" x2="700" y2="310" />
            <line x1="220" y1="365" x2="780" y2="365" />
            <line x1="120" y1="435" x2="880" y2="435" />
            <line x1="0" y1="525" x2="1000" y2="525" />
          </g>
        </svg>

        {/* 动态激光扫描光效层（垂直平移覆盖整个视口） */}
        <div className="absolute inset-x-0 h-full w-full pointer-events-none overflow-hidden">
          <div className="absolute inset-x-0 animate-laser-scan">
            {/* 激光光晕扫描带 */}
            <div className="h-20 w-full -mt-20 bg-gradient-to-t from-cyan-400/18 via-cyan-400/5 to-transparent" />
            {/* 激光扫描主光束 */}
            <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_18px_3px_rgba(34,211,238,0.75)]" />
          </div>
        </div>

        {/* 中心全息三维线框与点云粒子示意 */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative size-36 sm:size-44">
            {/* 旋转全息罗盘雷达圈 */}
            <div className="absolute inset-0 rounded-full border border-cyan-500/25 border-dashed animate-[spin_24s_linear_infinite]" />
            <div className="absolute inset-4 rounded-full border border-sky-400/20 animate-[spin_16s_linear_infinite_reverse]" />

            {/* 中心等轴 3D 线框立方体 */}
            <svg
              className="absolute inset-0 h-full w-full drop-shadow-[0_0_12px_rgba(34,211,238,0.4)]"
              viewBox="0 0 160 160"
            >
              {/* 立方体顶面 */}
              <polygon
                points="80,30 120,52 80,74 40,52"
                fill="rgba(34,211,238,0.06)"
                stroke="#38bdf8"
                strokeWidth="1.2"
                strokeDasharray="4 2"
              />
              {/* 立方体左面 */}
              <polygon
                points="40,52 80,74 80,124 40,102"
                fill="rgba(34,211,238,0.03)"
                stroke="#22d3ee"
                strokeWidth="1.2"
              />
              {/* 立方体右面 */}
              <polygon
                points="80,74 120,52 120,102 80,124"
                fill="rgba(34,211,238,0.08)"
                stroke="#38bdf8"
                strokeWidth="1.2"
              />
              {/* 中心高斯辐射源呼吸点 */}
              <circle cx="80" cy="74" r="3.5" fill="#22d3ee" className="animate-ping opacity-75" />
              <circle cx="80" cy="74" r="3" fill="#ffffff" />

              {/* 3D 点云离散粒子 */}
              <circle cx="56" cy="42" r="1.5" fill="#38bdf8" opacity="0.8" />
              <circle cx="104" cy="44" r="1.5" fill="#38bdf8" opacity="0.8" />
              <circle cx="62" cy="95" r="1.5" fill="#22d3ee" opacity="0.85" />
              <circle cx="98" cy="98" r="1.5" fill="#22d3ee" opacity="0.85" />
              <circle cx="80" cy="48" r="1.2" fill="#7dd3fc" opacity="0.9" />
              <circle cx="80" cy="100" r="1.2" fill="#7dd3fc" opacity="0.9" />
              <circle cx="34" cy="78" r="1.2" fill="#38bdf8" opacity="0.7" />
              <circle cx="126" cy="78" r="1.2" fill="#38bdf8" opacity="0.7" />
            </svg>
          </div>
        </div>

        {/* 视口四角取景准星刻度 */}
        <div className="absolute left-3 top-3 size-4 border-l-2 border-t-2 border-cyan-400/50" />
        <div className="absolute right-3 top-3 size-4 border-r-2 border-t-2 border-cyan-400/50" />
        <div className="absolute bottom-3 left-3 size-4 border-b-2 border-l-2 border-cyan-400/50" />
        <div className="absolute bottom-3 right-3 size-4 border-b-2 border-r-2 border-cyan-400/50" />
      </div>

      {/* 顶部遥测状态栏 */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-950/70 px-2.5 py-1 text-[11px] font-medium text-cyan-200 backdrop-blur-md shadow-xs">
            <span className="relative flex size-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75 animate-ping" />
              <span className="relative inline-flex size-2 rounded-full bg-cyan-400" />
            </span>
            {isReconstruction ? '3DGS 实景重建' : 'AI 3D 场景生成'}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-white/55 backdrop-blur-xs">
            <Radio className="size-3 text-cyan-400 animate-pulse" />
            激光雷达与点云扫描中
          </span>
        </div>

        <div className="flex items-center gap-2 text-[10px] font-mono text-cyan-300/70">
          <span className="rounded bg-black/40 px-1.5 py-0.5 border border-white/5">
            GRID: 0.02M
          </span>
          <span className="hidden sm:inline-block rounded bg-black/40 px-1.5 py-0.5 border border-white/5">
            GAUSSIAN_DENSITY: 1.4M
          </span>
        </div>
      </div>

      {/* 底部进度与阶段状态信息 */}
      <div className="relative z-10 mt-auto pt-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-wide text-white drop-shadow-sm">
              {displayTitle}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-white/65">
              {displaySubtitle}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <span className="tnum text-xl sm:text-2xl font-bold tracking-tight text-cyan-300 drop-shadow-[0_0_8px_rgba(34,211,238,0.5)]">
              <AnimatedNumber value={progress} />%
            </span>
          </div>
        </div>

        {/* 激光光感动态进度条 */}
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80 p-[1px] shadow-inner">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-emerald-400 shadow-[0_0_10px_rgba(34,211,238,0.8)] transition-[width] duration-500 ease-out"
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>

        {/* 底部辅助指标 */}
        <div className="mt-2 flex flex-wrap items-center justify-between text-[10px] text-white/40">
          <span className="inline-flex items-center gap-1">
            <Layers className="size-3 text-cyan-400/80" />
            {isReconstruction ? '多层神经辐射场与高斯拟合' : '环境贴图与锚点标定'}
          </span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="size-3 text-cyan-400/80" />
            自动平滑几何拓扑与光照
          </span>
        </div>
      </div>
    </div>
  )
}
