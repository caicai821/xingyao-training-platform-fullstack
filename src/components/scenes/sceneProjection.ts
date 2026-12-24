import { apiResourceUrl, previewTextureUrl } from '@/services/http'
import type { SceneAsset, SceneTask } from '@/types'
import type { CameraAnchor } from '@/types/training'
import type { LibraryScene } from '@/types/sceneLibrary'

function modelFormat(url?: string): 'glb' | 'ply' | undefined {
  const format = /\.(glb|ply)(?=$|[?#])/i.exec(url ?? '')?.[1]?.toLowerCase()
  return format === 'glb' || format === 'ply' ? format : undefined
}

export { projectionWalls } from './projectionRoom'

export function projectionChannel(id: string) {
  return new BroadcastChannel(`xingyao-projection-${id}`)
}

export function projectionUrl(param: 'asset' | 'selection' | 'task', id: string, mode?: 'walk'): string {
  return `/scenes/projection?${param}=${encodeURIComponent(id)}${mode === 'walk' ? '&mode=walk' : ''}`
}

export interface ProjectionSource {
  name: string
  representation: 'panorama' | '3dgs' | 'mesh'
  format?: 'glb' | 'ply'
  url: string
  originalPanorama?: boolean
  anchor?: CameraAnchor
  sceneRotation?: [number, number, number]
  scenePivot?: [number, number, number]
}

export function getProjectionSource(
  asset?: SceneAsset,
  task?: SceneTask,
  walk?: 'walk',
): ProjectionSource | undefined {
  if (asset?.archivedAt || task?.assetArchived || (!asset && task?.status !== 'succeeded')) return
  const name = asset?.name ?? task?.sceneName ?? '场景'
  const result = task?.result
  const model = asset?.sceneFileUrl ?? result?.sceneFileUrl ?? result?.modelUrl
  const isModel =
    /\.(spz|sog|splat|ksplat)(?=$|[?#])/i.test(model ?? '') ||
    (modelFormat(model) === 'ply' && !result?.modelUrl)
  const transform = {
    anchor: result?.roamPreview?.anchor ?? asset?.planJson?.anchors?.[0],
    sceneRotation: result?.roamPreview?.sceneRotation ?? asset?.planJson?.sceneRotation,
    scenePivot: asset?.planJson?.scenePivot,
  }
  if (model && (asset?.representation === '3dgs' || isModel)) {
    return { name, representation: '3dgs', url: model, ...transform }
  }
  const format = modelFormat(result?.modelUrl)
  const mesh: ProjectionSource | undefined =
    format && task?.status === 'succeeded'
      ? {
          name,
          representation: 'mesh',
          url: apiResourceUrl(`/scene-tasks/${encodeURIComponent(task.id)}/projection-model`),
          format,
          ...transform,
        }
      : undefined
  if (walk === 'walk') return mesh
  const url = previewTextureUrl(
    result?.panoramaUrl ?? result?.previewUrl ?? (asset?.isDemo ? undefined : asset?.previewUrl),
  )
  return url
    ? {
        name,
        representation: 'panorama',
        url,
        originalPanorama: Boolean(result?.panoramaUrl),
        anchor: asset?.planJson?.anchors?.[0],
      }
    : mesh
}

export function libraryProjectionSource(scene: LibraryScene): ProjectionSource {
  return {
    name: scene.name,
    representation: '3dgs',
    url: apiResourceUrl(scene.scenePath),
    anchor: scene.anchor,
    sceneRotation: scene.sceneRotation,
    scenePivot: scene.scenePivot,
  }
}
