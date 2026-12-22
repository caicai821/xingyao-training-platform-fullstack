import './sample-method-visuals.css'
import { cn } from '@/lib/utils'

export type SampleVisualKind = 'handwriting' | 'speech' | 'motion'

const HAND_ANCHORS = [
  { x: 86, y: 80 },
  { x: 120, y: 58 },
  { x: 148, y: 114 },
  { x: 194, y: 92 },
  { x: 230, y: 116 },
]

const WAVE_BARS = Array.from({ length: 48 }, (_, index) => {
  const envelope = Math.sin((index / 47) * Math.PI)
  const detail =
    0.32 + 0.68 * Math.abs(Math.sin(index * 0.79) * Math.cos(index * 0.27))
  return 10 + envelope * detail * 72
})

const PITCH_PATH =
  'M0 54 C18 48 26 30 40 34 C54 38 60 46 76 42 C92 38 100 22 116 28 C132 34 138 44 154 38 C170 32 180 20 196 26 C212 32 220 42 236 36 L260 40'

const SPECTRO_CELLS = Array.from({ length: 120 }, (_, index) => {
  const column = index % 24
  const row = Math.floor(index / 24)
  const value = Math.abs(
    Math.sin(column * 0.48 + row * 0.9) * Math.cos(column * 0.19 - row * 0.55),
  )
  return Math.min(4, Math.floor(value * 5))
})

const MOTION_JOINTS = [
  [100, 60],
  [82, 76],
  [76, 58],
  [120, 60],
  [138, 84],
  [148, 106],
  [104, 114],
  [94, 148],
  [100, 176],
  [116, 114],
  [130, 146],
  [142, 172],
  [110, 52],
  [110, 82],
  [110, 110],
  [110, 38],
] as const

const FILM_FRAMES = [
  { arms: ['12 18', '28 18'], time: '0.10s' },
  { arms: ['10 12', '30 16'], time: '0.18s' },
  { arms: ['14 20', '28 10'], time: '0.26s' },
  { arms: ['8 15', '32 12'], time: '0.34s' },
  { arms: ['14 8', '30 20'], time: '0.42s' },
] as const

function HandwritingVisual() {
  return (
    <div className="spv spv--handwriting" aria-hidden="true">
      <div className="spv-grid" />
      <div className="spv-glow spv-glow--a" />
      <span className="spv-tag spv-tag--top">stroke · 12 pts</span>
      <div className="spv-handwriting">
        <svg
          viewBox="0 0 300 200"
          preserveAspectRatio="xMidYMid meet"
          className="spv-svg"
        >
          <defs>
            <linearGradient id="spv-hand-gradient" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#3d78ad" />
              <stop offset="0.45" stopColor="#6ab4c9" />
              <stop offset="0.75" stopColor="#8bc9b6" />
              <stop offset="1" stopColor="#d6b06c" />
            </linearGradient>
            <filter id="spv-hand-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <text
            x="150"
            y="134"
            textAnchor="middle"
            fontFamily="'STXingkai', '华文行楷', 'KaiTi', '楷体', serif"
            fontSize="124"
            fill="url(#spv-hand-gradient)"
            stroke="url(#spv-hand-gradient)"
            strokeWidth="1.4"
            paintOrder="stroke"
            filter="url(#spv-hand-glow)"
            transform="rotate(-2 150 100)"
          >
            你好
          </text>

          <g className="spv-hand-anchors">
            {HAND_ANCHORS.map((point) => (
              <g key={`${point.x}-${point.y}`}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="4"
                  fill="rgba(255,255,255,.92)"
                  stroke="#4b8fc4"
                  strokeWidth="1"
                />
                <circle cx={point.x} cy={point.y} r="1.4" fill="#4b8fc4" />
              </g>
            ))}
          </g>

          <g transform="translate(126 16)">
            <rect
              width="52"
              height="14"
              rx="3"
              fill="rgba(255,255,255,.82)"
              stroke="rgba(75,143,196,.24)"
            />
            <text x="4" y="9.5" fill="#4b7fae" fontSize="6.2">
              x:120, y:230
            </text>
          </g>
          <g transform="translate(22 146)">
            <rect
              width="48"
              height="13"
              rx="3"
              fill="rgba(255,255,255,.82)"
              stroke="rgba(75,143,196,.2)"
            />
            <text x="4" y="9" fill="#4b7fae" fontSize="6">
              x:86, y:142
            </text>
          </g>
        </svg>
      </div>

      <div className="spv-speed">
        <span>笔迹速度</span>
        <svg viewBox="0 0 180 40" preserveAspectRatio="none">
          <defs>
            <linearGradient id="spv-speed-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#6ab4c9" stopOpacity=".35" />
              <stop offset="1" stopColor="#6ab4c9" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 30 C20 28 30 10 50 16 C70 22 82 30 100 24 C120 18 132 8 150 12 C164 15 172 22 180 20 L180 40 L0 40 Z"
            fill="url(#spv-speed-fill)"
          />
          <path
            d="M0 30 C20 28 30 10 50 16 C70 22 82 30 100 24 C120 18 132 8 150 12 C164 15 172 22 180 20"
            fill="none"
            stroke="#5aa9d6"
            strokeWidth="1.1"
          />
        </svg>
      </div>
    </div>
  )
}

function SpeechVisual() {
  return (
    <div className="spv spv--speech" aria-hidden="true">
      <div className="spv-grid" />
      <div className="spv-glow spv-glow--b" />
      <div className="spv-speech">
        <div className="spv-speech-head">
          <span className="spv-chip">语调平稳 [0.8s]</span>
          <span className="spv-chip spv-chip--ghost">44.1kHz</span>
        </div>

        <div className="spv-wave">
          <div className="spv-bars">
            {WAVE_BARS.map((height, index) => (
              <span
                key={index}
                style={{
                  height: `${height}%`,
                  animationDelay: `${(index % 8) * 0.12}s`,
                }}
              />
            ))}
          </div>
          <svg
            viewBox="0 0 260 80"
            preserveAspectRatio="none"
            className="spv-pitch"
          >
            <path
              d={PITCH_PATH}
              fill="none"
              stroke="#3f8f9f"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            {[0, 76, 154, 236].map((x, index) => (
              <circle
                key={x}
                cx={x}
                cy={[54, 42, 38, 36][index]}
                r="1.8"
                fill="#fff"
                stroke="#3f8f9f"
                strokeWidth="0.8"
              />
            ))}
          </svg>
          <span className="spv-playhead" />
          <span className="spv-time">0.8s</span>
        </div>

        <div className="spv-spectrogram">
          {SPECTRO_CELLS.map((level, index) => (
            <i key={index} className={`spv-cell spv-cell--${level}`} />
          ))}
        </div>

        <div className="spv-speech-foot">
          <span>spectrogram · 0-8kHz</span>
          <span>rms -18dB</span>
        </div>
      </div>
    </div>
  )
}

function MotionVisual() {
  return (
    <div className="spv spv--motion" aria-hidden="true">
      <div className="spv-grid" />
      <div className="spv-glow spv-glow--c" />
      <div className="spv-motion">
        <div className="spv-motion-head">
          <span className="spv-chip">mocap · live</span>
          <span className="spv-rec">
            <i />
            REC 00:03
          </span>
        </div>

        <div className="spv-capture">
          <span className="spv-corner spv-corner--tl" />
          <span className="spv-corner spv-corner--tr" />
          <span className="spv-corner spv-corner--bl" />
          <span className="spv-corner spv-corner--br" />
          <span className="spv-scan-band" />

          <svg
            viewBox="0 0 220 190"
            preserveAspectRatio="xMidYMid meet"
            className="spv-capture-svg"
          >
            <defs>
              <linearGradient id="spv-person-fill" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#8bc9de" stopOpacity=".9" />
                <stop offset="1" stopColor="#4b8fc4" stopOpacity=".58" />
              </linearGradient>
              <filter id="spv-motion-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="1.4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <g id="spv-motion-person-shape">
                <circle cx="110" cy="38" r="12" fill="url(#spv-person-fill)" />
                <path
                  d="M100 52 C96 74 96 96 102 114 L118 114 C124 96 124 74 120 52 Z"
                  fill="url(#spv-person-fill)"
                />
                <path
                  d="M100 60 L82 76 L76 58"
                  stroke="#4b8fc4"
                  strokeWidth="7"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M120 60 L138 84 L148 106"
                  stroke="#d6a05c"
                  strokeWidth="7"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M104 114 L94 148 L100 176"
                  stroke="#5bb89a"
                  strokeWidth="7"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M116 114 L130 146 L142 172"
                  stroke="#6ab4c9"
                  strokeWidth="7"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M100 176 L96 182 M142 172 L148 178"
                  stroke="#5bb89a"
                  strokeWidth="4"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            </defs>

            <g
              stroke="rgba(75,143,196,.18)"
              strokeWidth="0.8"
              strokeDasharray="3 5"
              fill="none"
            >
              <path d="M52 152 L164 40" />
              <path d="M52 152 L190 180" />
            </g>

            <g transform="translate(26 144)">
              <rect
                width="27"
                height="17"
                rx="3"
                fill="rgba(255,255,255,.8)"
                stroke="#4b8fc4"
                strokeWidth="0.9"
              />
              <circle cx="13.5" cy="8.5" r="4.6" fill="none" stroke="#4b8fc4" strokeWidth="1" />
              <circle cx="13.5" cy="8.5" r="1.8" fill="#4b8fc4" />
              <path d="M4 17 V23 M23 17 V23" stroke="#4b8fc4" strokeWidth="0.9" />
              <text x="0" y="30" fill="#5f7d95" fontSize="4.4">
                cam 01
              </text>
            </g>

            <use href="#spv-motion-person-shape" transform="translate(-24 6)" opacity=".14" />
            <use href="#spv-motion-person-shape" transform="translate(16 9)" opacity=".1" />
            <g filter="url(#spv-motion-glow)">
              <use href="#spv-motion-person-shape" />
            </g>

            <g className="spv-joints" fill="rgba(255,255,255,.94)" stroke="#4b8fc4" strokeWidth="0.8">
              {MOTION_JOINTS.map(([x, y]) => (
                <circle key={`${x}-${y}`} cx={x} cy={y} r="2.2" />
              ))}
            </g>

            <g
              fill="none"
              stroke="rgba(75,143,196,.4)"
              strokeWidth="0.9"
              strokeDasharray="3 4"
              strokeLinecap="round"
            >
              <path d="M54 58 C34 74 40 104 64 118" />
              <path d="M156 94 C176 112 176 142 160 158" />
            </g>
            <g fill="#6ab4c9">
              <path d="M64 118 l-2 6 6 -3 Z" opacity=".75" />
              <path d="M160 158 l6 2 -4 5 Z" opacity=".75" />
            </g>
          </svg>

          <span className="spv-capture-label">subject 01 · 24 landmarks</span>
        </div>

        <div className="spv-filmstrip">
          {FILM_FRAMES.map((frame, index) => (
            <span
              key={frame.time}
              className={`spv-frame ${index === 3 ? 'is-active' : ''}`}
            >
              <svg viewBox="0 0 40 30">
                <g
                  stroke={index === 3 ? '#3f7d9f' : '#7a9ab4'}
                  strokeWidth="1.1"
                  strokeLinecap="round"
                  fill="none"
                >
                  <circle cx="20" cy="6" r="3.3" />
                  <path d="M20 10 V20" />
                  <path d={`M20 13 L${frame.arms[0]}`} />
                  <path d={`M20 13 L${frame.arms[1]}`} />
                  <path d="M20 20 L16 28" />
                  <path d="M20 20 L25 28" />
                </g>
              </svg>
              <span>{frame.time}</span>
            </span>
          ))}
        </div>

        <div className="spv-film-progress">
          <span />
          <i />
        </div>
      </div>
    </div>
  )
}

export function SampleMethodVisual({ kind }: { kind: SampleVisualKind }) {
  if (kind === 'handwriting') return <HandwritingVisual />
  if (kind === 'speech') return <SpeechVisual />
  return <MotionVisual />
}

const FUSION_NODES = [
  { label: '手写', tone: 'border-brand-200 text-brand-700', dot: 'bg-brand-500' },
  { label: '语音', tone: 'border-success-200 text-success-700', dot: 'bg-success-500' },
  { label: '动作', tone: 'border-warning-200 text-warning-700', dot: 'bg-warning-500' },
]

const FUSION_BARS = [16, 26, 20, 34, 24, 34, 18, 28]

/** 联合采集入口的过程示意：三种模态汇入跨模态融合节点。 */
export function MultimodalFusionVisual() {
  return (
    <div
      className="relative flex h-full min-h-[132px] w-full items-center gap-3 overflow-hidden bg-[#f8fbfd] px-4 py-3"
      aria-hidden="true"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(rgba(75,143,196,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(75,143,196,.08) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />
      <div className="relative flex shrink-0 flex-col gap-1.5">
        {FUSION_NODES.map((node) => (
          <span
            key={node.label}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border bg-white/90 px-2 py-1 text-[11px] font-medium leading-4',
              node.tone,
            )}
          >
            <span className={cn('size-1.5 rounded-full', node.dot)} />
            {node.label}
          </span>
        ))}
      </div>
      <svg viewBox="0 0 48 96" className="relative h-[88px] w-10 shrink-0" fill="none">
        <path d="M2 16 C26 16 22 48 44 48" stroke="#8ab4cf" strokeDasharray="3 3" />
        <path d="M2 48 H44" stroke="#8ab4cf" strokeDasharray="3 3" />
        <path d="M2 80 C26 80 22 48 44 48" stroke="#8ab4cf" strokeDasharray="3 3" />
        <circle cx="45" cy="48" r="3" fill="#3d78ad" />
      </svg>
      <div className="relative min-w-0 flex-1">
        <span className="inline-flex items-center rounded-full border border-brand-200 bg-white px-2.5 py-1 text-[11px] font-semibold leading-4 text-brand-700">
          跨模态融合
        </span>
        <div className="mt-2 flex h-10 items-end gap-1">
          {FUSION_BARS.map((height, index) => (
            <span
              key={index}
              className="w-1.5 rounded-sm bg-gradient-to-t from-brand-200 to-brand-500"
              style={{ height }}
            />
          ))}
        </div>
        <p className="mt-1.5 text-[10px] leading-4 text-ink-400">一致性 · 12 维画像</p>
      </div>
    </div>
  )
}
