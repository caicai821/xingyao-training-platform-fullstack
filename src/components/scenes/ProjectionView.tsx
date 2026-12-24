import { lazy, Suspense, useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { ProjectionOffset, ProjectionRoom, projectionWalls } from './projectionRoom'
import type { ProjectionSource } from './sceneProjection'

export type { ProjectionSource } from './sceneProjection'

export type ProjectionLoadState = 'loading' | 'ready' | 'error'

const PhotorealStage = lazy(() => import('@/components/training/PhotorealStage').then(
  ({ PhotorealStage }) => ({ default: PhotorealStage }),
))
const ProjectionMeshStage = lazy(() => import('./ProjectionMeshStage'))

function ProjectionSeam({ seam, edge }: { seam: 'A' | 'B'; edge: 'left' | 'right' }) {
  return (
    <div
      data-projection-seam={seam}
      data-edge={edge}
      className={cn(
        'absolute inset-y-0 w-5',
        edge === 'left' ? 'left-0 border-l-4 text-left' : 'right-0 border-r-4 text-right',
        seam === 'A' ? 'border-cyan-300 text-cyan-200' : 'border-amber-300 text-amber-200',
      )}
    >
      {[25, 50, 75].map((value) => (
        <span
          key={value}
          className="absolute inset-x-0 -translate-y-1/2 border-t-2 border-current"
          style={{ top: `${value}%` }}
        />
      ))}
      <span className="relative top-3 inline-block bg-black/80 px-1 text-xs font-semibold">{seam}</span>
    </div>
  )
}

export function ProjectionView({
  source,
  wall,
  room,
  offset,
  testPattern,
  showBoundaries,
  onLoadState,
  className,
}: {
  source?: ProjectionSource
  wall: typeof projectionWalls[number]
  room: ProjectionRoom
  offset?: ProjectionOffset
  testPattern: boolean
  showBoundaries: boolean
  onLoadState?: (state: ProjectionLoadState) => void
  className?: string
}) {
  const projection = useMemo(
    () => ({ wall: wall.id, room, offset }),
    [wall.id, room, offset],
  )
  const sourceKey = source
    ? JSON.stringify([source.representation, source.url, source.anchor, source.sceneRotation, source.scenePivot])
    : ''

  return (
    <div className={cn('relative isolate overflow-hidden bg-[#0b1220]', className)}>
      {testPattern ? (
        <div
          className="absolute inset-0 grid place-items-center bg-black text-white"
          style={{
            backgroundImage:
              'linear-gradient(#ffffff35 1px, transparent 1px), linear-gradient(90deg, #ffffff35 1px, transparent 1px), linear-gradient(transparent 49.8%, white 50%, transparent 50.2%), linear-gradient(90deg, transparent 49.8%, white 50%, transparent 50.2%)',
            backgroundSize: '10% 10%, 10% 10%, 100% 100%, 100% 100%',
          }}
        >
          <p className="rounded-control border border-white bg-black px-4 py-2 font-semibold">{wall.label}</p>
        </div>
      ) : source ? (
        <Suspense
          fallback={(
            <p role="status" className="grid h-full place-items-center text-label text-white/70">
              正在加载投影视图…
            </p>
          )}
        >
          {source.representation === 'mesh' ? (
            <ProjectionMeshStage
              key={sourceKey}
              source={source}
              projection={projection}
              onLoadState={onLoadState}
            />
          ) : (
            <PhotorealStage
              key={sourceKey}
              representation={source.representation}
              environmentUrl={source.url}
              originalPanorama={source.representation === 'panorama' && source.originalPanorama}
              onLoadState={onLoadState}
              anchor={source.anchor}
              sceneRotation={source.sceneRotation}
              scenePivot={source.scenePivot}
              quality="preview"
              projection={projection}
              reducedMotion
              className="h-full w-full"
            />
          )}
        </Suspense>
      ) : (
        <p className="grid h-full place-items-center text-label text-white/70">请选择场景</p>
      )}
      {(showBoundaries || testPattern) && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 ring-2 ring-inset ring-white/85"
        >
          {wall.leftSeam && <ProjectionSeam seam={wall.leftSeam} edge="left" />}
          {wall.rightSeam && <ProjectionSeam seam={wall.rightSeam} edge="right" />}
        </div>
      )}
    </div>
  )
}
