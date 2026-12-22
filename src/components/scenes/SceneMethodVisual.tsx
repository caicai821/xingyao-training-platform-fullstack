import { ArrowRight, BookOpen, Check, Crosshair, House, Sun, UserRound } from 'lucide-react'
import './scene-method-visuals.css'

type MethodVisualKind = 'text' | 'image' | 'script' | 'match'

const MATCH_PREFERENCES = [
  { label: '物品识别', Icon: Crosshair },
  { label: '柔和光照', Icon: Sun },
  { label: '绘本', Icon: BookOpen },
]

const FEATURE_POINTS = [
  { x: '16%', y: '24%' },
  { x: '30%', y: '18%' },
  { x: '44%', y: '30%' },
  { x: '24%', y: '46%' },
  { x: '56%', y: '48%' },
  { x: '68%', y: '34%' },
  { x: '74%', y: '62%' },
  { x: '38%', y: '70%' },
  { x: '18%', y: '78%' },
  { x: '58%', y: '80%' },
]

const PROMPT_TOKENS = [
  { label: '[Living Room]', value: 92, tone: 'blue' },
  { label: '[Natural Light]', value: 86, tone: 'green' },
  { label: '[Modern Sofa]', value: 81, tone: 'amber' },
] as const

const PIPELINE_NODES = [
  { title: 'Trigger', code: 'on_start()', progress: 100, tone: 'green' },
  { title: 'Parser', code: 'parse(scene)', progress: 78, tone: 'cyan' },
  { title: 'AI Build', code: 'mesh.build()', progress: 92, tone: 'blue' },
  { title: 'Compile Output', code: 'export .glb', progress: 100, tone: 'green' },
] as const

function TextVisual() {
  return (
    <div className="smv-text">
      <div className="smv-prompt">
        <div className="smv-prompt-head">
          <span className="smv-led" />
          <span className="smv-prompt-title">scene.prompt</span>
          <span className="smv-prompt-chip">AI</span>
        </div>
        <div className="smv-prompt-body">
          <p className="smv-prompt-line">
            <span className="smv-token smv-token--blue">[Living Room]</span>
            quiet, airy interior
          </p>
          <p className="smv-prompt-line">
            <span className="smv-token smv-token--green">[Natural Light]</span>
            soft window light
          </p>
          <p className="smv-prompt-line">
            <span className="smv-token smv-token--amber">[Modern Sofa]</span>
            low, rounded form
          </p>
          <p className="smv-prompt-code">
            graph.build(<span>scene</span>)
            <span className="smv-caret" />
          </p>
        </div>

        <div className="smv-prompt-tokens">
          <div className="smv-prompt-tokens-head">
            <span>extracted tokens</span>
            <span>3</span>
          </div>
          {PROMPT_TOKENS.map((token) => (
            <div key={token.label} className="smv-token-row">
              <span className={`smv-token smv-token--${token.tone}`}>{token.label}</span>
              <span className="smv-token-bar">
                <i style={{ width: `${token.value}%` }} />
              </span>
            </div>
          ))}
        </div>

        <div className="smv-prompt-foot">
          <span>tokens 12</span>
          <span>ready</span>
        </div>
      </div>

      <div className="smv-wire">
        <svg
          viewBox="0 0 180 320"
          preserveAspectRatio="xMidYMid meet"
          className="smv-svg"
        >
          <defs>
            <linearGradient id="smv-text-line" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#5aa9d6" />
              <stop offset="0.55" stopColor="#4b7fae" />
              <stop offset="1" stopColor="#8bc9c2" />
            </linearGradient>
            <filter id="smv-text-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="1.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g
            stroke="rgba(75,127,174,.16)"
            strokeWidth="0.7"
            fill="none"
            strokeLinecap="round"
          >
            <path d="M0 270 H180 M0 242 H180 M0 214 H180" />
            <path d="M10 320 L90 80 M50 320 L95 80 M90 320 L100 80 M130 320 L105 80 M170 320 L110 80" />
            <path d="M30 320 L60 80 M150 320 L140 80" strokeDasharray="3 5" />
          </g>

          <g
            stroke="url(#smv-text-line)"
            strokeWidth="1"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M40 50 H140 V200 H40 Z" opacity=".9" />
            <path
              d="M40 50 L14 78 M140 50 L166 78 M14 78 V258 M166 78 V258 M40 200 L14 258 M140 200 L166 258"
              opacity=".55"
            />
            <path d="M40 200 H140 L166 258 H14 Z" opacity=".5" />
            <path d="M70 75 H112 V138 H70 Z" opacity=".8" />
            <path d="M91 75 V138 M70 106 H112" opacity=".55" />
            <path d="M60 190 L138 190 L132 235 L54 235 Z" opacity=".75" />
            <path d="M60 190 V175 H138 V190 M68 175 V235 M130 175 V235" opacity=".55" />
            <path d="M48 248 C48 240 56 237 64 237 C72 237 80 240 80 248" opacity=".6" />
            <path d="M64 237 V226" opacity=".5" />
            <path d="M150 240 C150 227 157 221 164 212 M150 240 C155 228 161 227 168 232" opacity=".45" />
          </g>

          <path
            d="M16 42 H170 V270 H16 Z"
            stroke="rgba(90,150,190,.3)"
            strokeWidth="0.8"
            strokeDasharray="4 5"
            fill="none"
          />

          <g
            fill="#fff"
            stroke="#4b7fae"
            strokeWidth="0.9"
            filter="url(#smv-text-glow)"
            className="smv-nodes"
          >
            <circle cx="40" cy="50" r="2.2" />
            <circle cx="140" cy="50" r="2.2" />
            <circle cx="14" cy="258" r="2.2" />
            <circle cx="166" cy="258" r="2.2" />
            <circle cx="140" cy="200" r="1.6" />
            <circle cx="40" cy="200" r="1.6" />
          </g>

          <g fill="#6ab4c9">
            <circle cx="22" cy="150" r="1" opacity=".7" />
            <circle cx="166" cy="156" r="1.2" opacity=".55" />
            <circle cx="120" cy="30" r="1" opacity=".6" />
            <circle cx="36" cy="88" r="1" opacity=".5" />
            <circle cx="158" cy="286" r="0.9" opacity=".5" />
          </g>
        </svg>
        <span className="smv-wire-tag">wireframe · 1,248 pts</span>
      </div>
    </div>
  )
}

function ImageVisual() {
  return (
    <div className="smv-image">
      <div className="smv-photo">
        <div className="smv-photo-art">
          <span className="smv-photo-window" />
          <span className="smv-photo-sofa" />
          <span className="smv-photo-floor" />
          <span className="smv-photo-plant" />
        </div>
        <div className="smv-scanline" />

        <div className="smv-features">
          {FEATURE_POINTS.map((point, index) => (
            <span
              key={`${point.x}-${point.y}`}
              className="smv-feature"
              style={{ left: point.x, top: point.y, animationDelay: `${index * 0.18}s` }}
            >
              <i />
            </span>
          ))}
        </div>

        <span className="smv-detect smv-detect--a">
          <em>sofa</em>
        </span>
        <span className="smv-detect smv-detect--b">
          <em>window</em>
        </span>

        <span className="smv-scan-badge">
          ANALYZING
          <i />
          100%
        </span>
        <span className="smv-photo-tag">input / rgb</span>
      </div>

      <div className="smv-recon">
        <svg
          viewBox="0 0 180 320"
          preserveAspectRatio="xMidYMid meet"
          className="smv-svg"
        >
          <defs>
            <linearGradient id="smv-recon-line" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#55a6d0" />
              <stop offset="0.5" stopColor="#4b7fae" />
              <stop offset="1" stopColor="#7fc7bd" />
            </linearGradient>
            <filter id="smv-recon-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="1.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g stroke="rgba(75,127,174,.15)" strokeWidth="0.7" fill="none">
            <path d="M0 276 H180 M0 248 H180 M0 220 H180" />
            <path d="M10 320 L90 90 M50 320 L95 90 M90 320 L100 90 M130 320 L105 90 M170 320 L110 90" />
          </g>

          <g stroke="url(#smv-recon-line)" strokeWidth="0.9" fill="none" strokeLinejoin="round">
            <path d="M50 110 H130 L150 130 H70 Z" opacity=".55" strokeDasharray="4 4" />
            <path d="M50 110 V230 L70 250 V130 Z" opacity=".55" strokeDasharray="4 4" />
            <path d="M130 110 V230 L150 250 V130 Z" opacity=".55" strokeDasharray="4 4" />
            <path d="M70 130 V250 H150" opacity=".55" strokeDasharray="4 4" />
            <path d="M78 92 H122 V140 H78 Z" opacity=".5" />
            <path d="M100 92 V140 M78 116 H122" opacity=".35" />
          </g>

          <g stroke="url(#smv-recon-line)" strokeWidth="1" fill="none" strokeLinecap="round">
            <path d="M65 160 L135 160 L128 205 L58 205 Z" />
            <path d="M65 160 V145 H135 V160 M74 145 V205 M126 145 V205" opacity=".7" />
            <path d="M78 145 V136 M122 145 V136" opacity=".5" />
            <path d="M42 218 C42 210 50 207 58 207 C66 207 74 210 74 218" opacity=".6" />
            <path d="M58 207 V196" opacity=".5" />
          </g>

          <g fill="none" stroke="rgba(74,140,160,.42)" strokeWidth="0.8" strokeDasharray="2 4">
            <path d="M20 78 L78 110 M30 68 L98 100 M44 62 L120 100" />
          </g>

          <g fill="none" stroke="rgba(74,140,160,.55)" strokeWidth="0.8">
            <path d="M14 292 V274 M14 292 H34 M14 292 L24 282" />
          </g>
          <g fill="#5f90a8" fontSize="5.5" fontFamily="ui-monospace, monospace">
            <text x="36" y="294">X</text>
            <text x="10" y="270">Y</text>
            <text x="25" y="282">Z</text>
          </g>

          <g fill="#fff" stroke="#4b7fae" strokeWidth="0.9" filter="url(#smv-recon-glow)">
            <circle cx="50" cy="110" r="2" />
            <circle cx="130" cy="110" r="2" />
            <circle cx="150" cy="250" r="2" />
            <circle cx="70" cy="250" r="2" />
            <circle cx="135" cy="160" r="1.6" />
            <circle cx="65" cy="160" r="1.6" />
          </g>

          <g fill="#6ab4c9">
            <circle cx="162" cy="86" r="1" opacity=".6" />
            <circle cx="24" cy="120" r="1" opacity=".5" />
            <circle cx="164" cy="196" r="1" opacity=".5" />
            <circle cx="42" cy="300" r="0.9" opacity=".5" />
          </g>
        </svg>
        <span className="smv-recon-tag">depth · 1.2m</span>
      </div>
    </div>
  )
}

function ScriptVisual() {
  const spine =
    'M6 0 C10 10, 2 22, 6 34 C10 46, 2 58, 6 70 C10 82, 3 93, 6 100'

  return (
    <div className="smv-pipeline">
      <div className="smv-flow">
        <svg
          viewBox="0 0 20 100"
          preserveAspectRatio="none"
          className="smv-flow-lines"
        >
          <defs>
            <linearGradient id="smv-flow-gradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#6ab4c9" stopOpacity=".18" />
              <stop offset="0.5" stopColor="#4b8fc4" stopOpacity=".8" />
              <stop offset="1" stopColor="#8bc9c2" stopOpacity=".18" />
            </linearGradient>
            <marker
              id="smv-flow-arrow"
              viewBox="0 0 6 6"
              refX="5"
              refY="3"
              markerWidth="4"
              markerHeight="4"
              orient="auto"
            >
              <path d="M0 0 L6 3 L0 6 Z" fill="#5ba9c9" opacity=".8" />
            </marker>
          </defs>

          <path
            d={spine}
            stroke="url(#smv-flow-gradient)"
            strokeWidth="0.8"
            fill="none"
          />
          {[12, 37, 62, 87].map((y) => (
            <path
              key={y}
              d={`M6 ${y} H18`}
              stroke="rgba(91,169,201,.6)"
              strokeWidth="0.6"
              fill="none"
              markerEnd="url(#smv-flow-arrow)"
            />
          ))}

          <circle r="0.9" fill="#6ab4c9">
            <animateMotion dur="3.6s" repeatCount="indefinite" path={spine} />
          </circle>
          <circle r="0.9" fill="#7fc7bd">
            <animateMotion dur="4.2s" begin="1.1s" repeatCount="indefinite" path={spine} />
          </circle>
        </svg>

        {PIPELINE_NODES.map((node, index) => (
          <div key={node.title} className="smv-node">
            <span className={`smv-node-dot smv-node-dot--${node.tone}`} />
            <div className="smv-node-head">
              <span className="smv-node-title">{node.title}</span>
              <span className="smv-node-index">0{index + 1}</span>
            </div>
            <span className="smv-node-bar">
              <i style={{ width: `${node.progress}%` }} />
            </span>
            <div className="smv-node-foot">
              <code>{node.code}</code>
              <span>{node.progress}%</span>
            </div>
          </div>
        ))}
      </div>

      <div className="smv-side">
        <div className="smv-stats">
          <div className="smv-stats-head">pipeline</div>
          <div className="smv-stat-row">
            <span>runtime</span>
            <strong>2.4s</strong>
          </div>
          <div className="smv-stat-row">
            <span>nodes</span>
            <strong>4/4</strong>
          </div>
          <div className="smv-stat-row">
            <span>tokens</span>
            <strong>1,248</strong>
          </div>
        </div>

        <div className="smv-terminal">
          <div className="smv-terminal-head">
            <span className="smv-led" />
            pipeline.log
          </div>
          <pre>
            <span className="smv-dim">$</span> run_3d_pipeline(){'\n'}
            <span className="smv-ok">✓</span> parse.scene{'\n'}
            <span className="smv-ok">✓</span> mesh.build{'\n'}
            <span className="smv-bright">SUCCESS</span> 100%
          </pre>
          <div className="smv-terminal-status">
            <span>nodes 4/4</span>
            <i />
            <span>100%</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function MatchVisual() {
  return (
    <div className="absolute inset-[clamp(8px,4cqw,16px)] grid grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] items-center gap-[clamp(8px,5cqw,22px)] font-sans text-[clamp(8px,3.1cqw,12px)]">
      <div className="relative rounded-[10px] border border-white bg-white/65 p-[clamp(5px,3cqw,12px)] shadow-sm">
        <div className="flex items-center gap-1.5 border-b border-sky-200/70 pb-2 font-semibold">
          <UserRound className="size-[1.2em] shrink-0 text-sky-700/75" />
          学员偏好
        </div>
        <div className="mt-2 grid gap-[clamp(4px,2.2cqw,9px)]">
          {MATCH_PREFERENCES.map(({ label, Icon }) => (
            <div key={label} className="flex items-center gap-[0.38em] rounded-[4px] border border-sky-200/60 bg-sky-50/70 px-[0.42em] py-[0.38em] font-medium whitespace-nowrap">
              <Icon className="size-[1em] shrink-0 text-sky-700/75" />
              {label}
              <Check className="ml-auto size-[1em] shrink-0 text-emerald-700/75" />
            </div>
          ))}
        </div>
        <span className="absolute top-1/2 left-full z-10 flex w-[clamp(8px,5cqw,22px)] -translate-y-1/2 justify-center text-sky-700/75">
          <ArrowRight className="size-[1.3em]" />
        </span>
      </div>
      <div className="flex h-full min-w-0 flex-col justify-center gap-[clamp(5px,2.5cqw,10px)] rounded-[10px] border border-white bg-white/35 p-[clamp(5px,3cqw,12px)]">
        <div className="flex items-center gap-1.5 font-semibold"><span className="smv-led" />匹配结果</div>
        <div className="overflow-hidden rounded-[6px] border border-sky-300/70 bg-white/75 shadow-sm">
          <div className="relative grid h-[clamp(52px,23cqw,110px)] place-items-center overflow-hidden border-b border-sky-200/80 bg-linear-to-br from-sky-100/80 via-sky-50/65 to-amber-50">
            <div className="absolute inset-0 opacity-70">
              <div className="smv-grid" />
            </div>
            <div className="relative h-[68%] w-[76%] rounded-[2px] border border-sky-600/35">
              <div className="absolute inset-y-0 left-[19%] w-px bg-sky-600/25" />
              <div className="absolute inset-x-0 top-[72%] h-px bg-sky-600/25" />
              <div className="absolute top-[17%] left-[30%] grid h-[45%] w-[23%] grid-cols-2 grid-rows-2 gap-px border border-sky-600/45 bg-sky-600/30">
                <i className="bg-sky-50/90" /><i className="bg-sky-50/90" /><i className="bg-sky-50/90" /><i className="bg-sky-50/90" />
              </div>
              <div className="absolute right-[12%] bottom-[12%] flex h-[60%] w-[23%] flex-col justify-evenly border border-sky-600/50 bg-amber-50/55">
                <i className="border-t border-sky-600/40" /><i className="border-t border-sky-600/40" />
              </div>
              <div className="absolute bottom-[8%] left-[31%] h-[12%] w-[25%] -skew-x-12 rounded-full border border-sky-600/35 bg-sky-100/70" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-1 px-2 py-1.5 font-semibold">
            <span>窗边阅读区</span>
            <Check className="size-[1.1em] shrink-0 text-emerald-700/75" />
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded-[6px] border border-white bg-white/55 px-2 py-1.5 font-medium">
          <House className="size-[1.1em] shrink-0 text-sky-700/65" />
          安静休息区
        </div>
      </div>
    </div>
  )
}

export function SceneMethodVisual({ kind }: { kind: MethodVisualKind }) {
  return (
    <div className={`smv smv--${kind}`} aria-hidden="true">
      <div className="smv-grid" />
      <div className="smv-glow smv-glow--a" />
      <div className="smv-glow smv-glow--b" />
      {kind === 'text' ? (
        <TextVisual />
      ) : kind === 'script' ? (
        <ScriptVisual />
      ) : kind === 'match' ? (
        <MatchVisual />
      ) : (
        <ImageVisual />
      )}
    </div>
  )
}
