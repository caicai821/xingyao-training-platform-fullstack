import { useId } from 'react'
import { cn, hashString } from '@/lib/utils'
import './scene-preview.css'

type ViewportTheme = 'forest' | 'classroom' | 'training'

const VIEWPORT_THEMES: ViewportTheme[] = ['forest', 'classroom', 'training']

/**
 * A stable hash of the task id (or scene title) picks the soft ground tint,
 * so duplicate scene names still get different cards and every card keeps its
 * colour across the library, task and result screens.
 */
function resolveTheme(seed: string): ViewportTheme {
  return VIEWPORT_THEMES[hashString(seed) % VIEWPORT_THEMES.length]
}

/**
 * A deterministic isometric floor. Two families of parallel lines pass through
 * the plate centre (400, 352), so every card has the same stable geometry.
 */
function buildFloorGrid() {
  const minor: string[] = []
  const major: string[] = []
  const axis: string[] = []
  const step = 48
  const sets = [
    { slope: 0.5, origin: 352 - 0.5 * 400 },
    { slope: -0.5, origin: 352 + 0.5 * 400 },
  ]

  for (const { slope, origin } of sets) {
    for (let i = -14; i <= 16; i += 1) {
      const b = origin + i * step
      const x1 = -260
      const x2 = 1060
      const d = `M${x1} ${(slope * x1 + b).toFixed(1)}L${x2} ${(slope * x2 + b).toFixed(1)}`
      if (i === 0) axis.push(d)
      else if (i % 4 === 0) major.push(d)
      else minor.push(d)
    }
  }

  return { minor: minor.join(''), major: major.join(''), axis: axis.join('') }
}

const FLOOR = buildFloorGrid()

const CUBE_EDGES =
  'M400 140L478 185L478 291L400 336L322 291L322 185Z M478 185L400 230L322 185 M400 230L400 336'

const CUBE_HIDDEN_EDGES = 'M400 246L400 140 M400 246L478 291 M400 246L322 291'

const CUBE_ANCHORS: Array<{ x: number; y: number; emphasis?: boolean }> = [
  { x: 400, y: 140 },
  { x: 478, y: 185 },
  { x: 400, y: 230, emphasis: true },
  { x: 322, y: 185 },
  { x: 478, y: 291 },
  { x: 400, y: 336 },
  { x: 322, y: 291 },
]

export function ScenePreview({
  seed = 'demo',
  sceneType = '幼儿园教室',
  colorKey,
  className,
  showWatermark = true,
}: {
  seed?: string
  sceneType?: string
  colorKey?: string
  className?: string
  showWatermark?: boolean
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const theme = resolveTheme(colorKey || seed)

  return (
    <div
      className={cn('svp', className)}
      data-theme={theme}
      role="img"
      aria-label={`${sceneType} 3D 视口占位预览`}
    >
      <svg
        className="svp-scene"
        viewBox="0 0 800 500"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <radialGradient id={`${uid}-cube-glow`}>
            <stop offset="0" stopColor="var(--svp-accent)" stopOpacity="0.27" />
            <stop offset="0.55" stopColor="var(--svp-accent)" stopOpacity="0.09" />
            <stop offset="1" stopColor="var(--svp-accent)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-plate-glow`}>
            <stop offset="0" stopColor="var(--svp-accent)" stopOpacity="0.22" />
            <stop offset="0.62" stopColor="var(--svp-accent)" stopOpacity="0.07" />
            <stop offset="1" stopColor="var(--svp-accent)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-shadow`}>
            <stop offset="0" stopColor="var(--svp-accent)" stopOpacity="0.3" />
            <stop offset="0.6" stopColor="var(--svp-accent)" stopOpacity="0.1" />
            <stop offset="1" stopColor="var(--svp-accent)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-anchor`}>
            <stop offset="0" stopColor="var(--svp-accent)" stopOpacity="0.5" />
            <stop offset="1" stopColor="var(--svp-accent)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-floor-fade`}>
            <stop offset="0" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="0.58" stopColor="#ffffff" stopOpacity="0.78" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-glass-top`} x1="0.12" y1="0" x2="0.88" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.82" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.34" />
          </linearGradient>
          <linearGradient id={`${uid}-glass-left`} x1="0" y1="0" x2="0.9" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.54" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.14" />
          </linearGradient>
          <linearGradient id={`${uid}-glass-right`} x1="0.1" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.42" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.08" />
          </linearGradient>
          <mask id={`${uid}-floor-mask`} maskUnits="userSpaceOnUse">
            <ellipse cx="400" cy="352" rx="332" ry="172" fill={`url(#${uid}-floor-fade)`} />
          </mask>
        </defs>

        {/* camera-target ring */}
        <circle className="svp-ring" cx="400" cy="244" r="206" />

        {/* light wells */}
        <ellipse cx="400" cy="238" rx="224" ry="184" fill={`url(#${uid}-cube-glow)`} />
        <ellipse cx="400" cy="352" rx="342" ry="180" fill={`url(#${uid}-plate-glow)`} />

        {/* isometric ground plate */}
        <g className="svp-ground" mask={`url(#${uid}-floor-mask)`}>
          <path className="svp-grid-line" d={FLOOR.minor} />
          <path className="svp-grid-line svp-grid-line--major" d={FLOOR.major} />
          <path className="svp-grid-axis" d={FLOOR.axis} />
        </g>
        <ellipse
          className="svp-ground"
          cx="400"
          cy="352"
          rx="342"
          ry="180"
          fill="none"
          stroke="rgba(42,72,98,0.14)"
          strokeWidth="0.9"
          strokeDasharray="1 8"
        />
        <ellipse
          className="svp-ground"
          cx="400"
          cy="352"
          rx="306"
          ry="157"
          fill="none"
          stroke="rgba(255,255,255,0.7)"
          strokeWidth="1.1"
        />

        {/* perspective alignment guide */}
        <g className="svp-guide">
          <path d="M478 185H646V291H478" />
          <path d="M640 185h10M640 291h10" />
        </g>

        {/* cube ground shadow */}
        <ellipse cx="401" cy="354" rx="148" ry="27" fill={`url(#${uid}-shadow)`} />

        <g className="svp-cube">
          {/* hidden back edges, seen through the glass faces */}
          <path className="svp-hidden-edge" d={CUBE_HIDDEN_EDGES} />

          {/* translucent faces */}
          <polygon
            points="400,140 478,185 400,230 322,185"
            fill={`url(#${uid}-glass-top)`}
          />
          <polygon
            points="322,185 400,230 400,336 322,291"
            fill={`url(#${uid}-glass-left)`}
          />
          <polygon
            points="478,185 478,291 400,336 400,230"
            fill={`url(#${uid}-glass-right)`}
          />

          {/* luminous wireframe */}
          <path className="svp-edge-glow" d={CUBE_EDGES} />
          <path className="svp-edge" d={CUBE_EDGES} />

          {/* glowing corner anchors */}
          {CUBE_ANCHORS.map((anchor) => (
            <g key={`${anchor.x}-${anchor.y}`}>
              <circle
                cx={anchor.x}
                cy={anchor.y}
                r={anchor.emphasis ? 15 : 12}
                fill={`url(#${uid}-anchor)`}
              />
              {anchor.emphasis && (
                <circle
                  cx={anchor.x}
                  cy={anchor.y}
                  r="7.4"
                  fill="none"
                  stroke="var(--svp-accent)"
                  strokeOpacity="0.4"
                  strokeWidth="0.9"
                  strokeDasharray="2 2.4"
                />
              )}
              <circle
                cx={anchor.x}
                cy={anchor.y}
                r={anchor.emphasis ? 3.4 : 3}
                fill="#ffffff"
                stroke="var(--svp-accent)"
                strokeOpacity="0.7"
                strokeWidth="0.9"
              />
            </g>
          ))}
        </g>

        {/* camera viewport corner marks */}
        <path
          className="svp-frame"
          d="M36 58V36H58 M742 36H764V58 M764 442V464H742 M58 464H36V442"
        />

        {/* XYZ gizmo: Z up, X / Y lateral */}
        <g className="svp-gizmo" transform="translate(66 434)">
          <path d="M0 0V-36" stroke="#5f87ad" strokeOpacity="0.86" />
          <path d="M0 0L27 15.6" stroke="#c07868" strokeOpacity="0.86" />
          <path d="M0 0L-27 15.6" stroke="#6f9a81" strokeOpacity="0.86" />
          <circle cx="0" cy="-37" r="2" fill="#5f87ad" stroke="none" />
          <circle cx="28" cy="16.2" r="2" fill="#c07868" stroke="none" />
          <circle cx="-28" cy="16.2" r="2" fill="#6f9a81" stroke="none" />
          <circle cx="0" cy="0" r="2.6" fill="#ffffff" stroke="rgba(38,66,90,0.5)" strokeWidth="1" />
          <text x="0" y="-44" textAnchor="middle">Z</text>
          <text x="34" y="22">X</text>
          <text x="-40" y="22">Y</text>
          <path
            d="M-2.4 -18h4.8M11.4 6.6l2.4 -1.4M-11.4 6.6l-2.4 -1.4"
            stroke="rgba(42,72,98,0.32)"
            strokeWidth="0.8"
          />
        </g>

        {/* scale bar */}
        <g className="svp-scalebar" transform="translate(676 452)">
          <path d="M0 0H84" />
          <path d="M0 -4V4M42 -3V3M84 -4V4" />
          <text x="0" y="-8" textAnchor="start">1 M</text>
        </g>
      </svg>

      <div className="svp-ui" aria-hidden="true">
        <div className="svp-ui-tl">
          {showWatermark && (
            <span className="svp-badge">
              <span className="svp-badge-dot" />
              演示预览
            </span>
          )}
          <span className="svp-meta">
            DRAFT <span className="svp-meta-extra">// VIEWPORT_01</span>
          </span>
        </div>
        <span className="svp-meta svp-meta-tr">
          3D VIEWPORT <span className="svp-meta-extra">// SCALE: 1:1</span>
        </span>
        <span className="svp-meta svp-meta-bl">CAMERA: ISO_01</span>
      </div>
    </div>
  )
}
