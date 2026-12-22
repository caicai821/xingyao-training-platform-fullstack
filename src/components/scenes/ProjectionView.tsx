import { lazy, Suspense } from 'react'
import { apiResourceUrl, previewTextureUrl } from '@/services/http'
import type { SceneAsset, SceneTask } from '@/types'
import type { CameraAnchor } from '@/types/training'
import type { LibraryScene } from '@/types/sceneLibrary'
import { projectionWalls, type ProjectionOffset, type ProjectionRoom } from './projectionRoom'

const PhotorealStage = lazy(() => import('@/components/training/PhotorealStage').then(
  ({ PhotorealStage }) => ({ default: PhotorealStage }),
))
const ProjectionMeshStage = lazy(() => import('./ProjectionMeshStage'))

export interface ProjectionSource {
  name: string
  representation: 'panorama' | '3dgs' | 'mesh'
  format?: 'glb' | 'ply'
  url: string
  anchor?: CameraAnchor
  sceneRotation?: [number, number, number]
  scenePivot?: [number, number, number]
}

export interface ProjectionState {
  room: ProjectionRoom
  source?: ProjectionSource
  offset: ProjectionOffset
  testPattern: boolean
  showSeams: boolean
}

export function projectionChannel(id: string) {
  return new BroadcastChannel(`xingyao-projection-${id}`)
}

export function getProjectionSource(asset?: SceneAsset, task?: SceneTask, walk = false): ProjectionSource | undefined {
  if (asset?.archivedAt || task?.assetArchived || (!asset && task?.status !== 'succeeded')) return
  const name = asset?.name ?? task?.sceneName ?? '场景'
  const result = task?.result
  const model = asset?.sceneFileUrl ?? result?.sceneFileUrl
  if (model && (asset?.representation === '3dgs' || /\.(spz|sog|splat|ksplat)(?=$|[?#])/i.test(model))) {
    return {
      name, representation: '3dgs', url: model,
      anchor: result?.roamPreview?.anchor ?? asset?.planJson?.anchors?.[0],
      sceneRotation: result?.roamPreview?.sceneRotation ?? asset?.planJson?.sceneRotation,
      scenePivot: asset?.planJson?.scenePivot,
    }
  }
  const format = /\.(glb|ply)(?=$|[?#])/i.exec(result?.modelUrl ?? '')?.[1]?.toLowerCase()
  const mesh: ProjectionSource | undefined = task?.status === 'succeeded' && (format === 'glb' || format === 'ply') ? {
    name, representation: 'mesh', format,
    url: apiResourceUrl(`/scene-tasks/${encodeURIComponent(task.id)}/projection-model`),
    anchor: result?.roamPreview?.anchor ?? asset?.planJson?.anchors?.[0],
    sceneRotation: result?.roamPreview?.sceneRotation ?? asset?.planJson?.sceneRotation,
    scenePivot: asset?.planJson?.scenePivot,
  } : undefined
  if (walk && mesh) return mesh
  const url = previewTextureUrl(result?.panoramaUrl ?? (!task?.isDemo ? result?.previewUrl : undefined) ??
    (!asset?.isDemo ? asset?.previewUrl : undefined))
  if (url) return { name, representation: 'panorama', url, anchor: asset?.planJson?.anchors?.[0] }
  return mesh
}

export function libraryProjectionSource(scene: LibraryScene): ProjectionSource {
  return {
    name: scene.name, representation: '3dgs', url: apiResourceUrl(scene.scenePath),
    anchor: scene.anchor, sceneRotation: scene.sceneRotation, scenePivot: scene.scenePivot,
  }
}

function ProjectionSeam({ side, label }: { side: 'left' | 'right'; label: 'A' | 'B' }) {
  const position = side === 'left' ? 'left-0 border-l-4' : 'right-0 border-r-4'
  const color = label === 'A' ? 'border-cyan-300 text-cyan-100' : 'border-amber-300 text-amber-100'
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 w-5 px-1 ${position} ${color}`}>
      {label}
      {[25, 50, 75].map((value) => <span className="absolute inset-x-0 border-t border-current" key={value} style={{ top: `${value}%` }} />)}
    </span>
  )
}

export function ProjectionView({ state, wall }: { state: ProjectionState; wall: typeof projectionWalls[number] }) {
  const { source, room, offset, testPattern, showSeams } = state
  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      {testPattern ? (
        <div
          className="grid h-full place-items-center text-white"
          style={{
            backgroundImage: 'linear-gradient(#ffffff55 1px, transparent 1px), linear-gradient(90deg, #ffffff55 1px, transparent 1px)',
            backgroundSize: '10% 10%',
          }}
        >
          <span className="rounded border border-white bg-black px-3 py-1">{wall.label}</span>
        </div>
      ) : source ? (
        <Suspense fallback={<p role="status" className="grid h-full place-items-center text-white">正在加载投影画面…</p>}>
          {source.representation === 'mesh' ? (
            <ProjectionMeshStage
              key={source.url}
              source={source}
              projection={{ wall: wall.id, room, offset }}
            />
          ) : <PhotorealStage
            key={source.url}
            representation={source.representation}
            environmentUrl={source.url}
            anchor={source.anchor}
            sceneRotation={source.sceneRotation}
            scenePivot={source.scenePivot}
            projection={{ wall: wall.id, room, offset }}
            reducedMotion
            quality="preview"
            className="pointer-events-none h-full w-full"
          />}
        </Suspense>
      ) : (
        <p className="grid h-full place-items-center text-label text-white/70">请选择场景</p>
      )}
      {(testPattern || showSeams) && <>
        {wall.leftSeam && <ProjectionSeam side="left" label={wall.leftSeam} />}
        {wall.rightSeam && <ProjectionSeam side="right" label={wall.rightSeam} />}
      </>}
    </div>
  )
}
