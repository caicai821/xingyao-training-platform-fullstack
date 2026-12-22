import { lazy, Suspense } from 'react'
import { apiResourceUrl } from '@/services/http'
import type { LibraryScene } from '@/types/sceneLibrary'

const PhotorealStage = lazy(() =>
  import('@/components/training/PhotorealStage').then(({ PhotorealStage }) => ({ default: PhotorealStage })))

export function LibraryScenePreview({ scene, onReady }: { scene: LibraryScene; onReady?: (ready: boolean) => void }) {
  return (
    <div className="relative aspect-[16/10] min-h-52 overflow-hidden rounded-card bg-ink-950">
      <Suspense fallback={<p role="status" className="grid h-full place-items-center text-label text-white/70">正在加载场景…</p>}>
        <PhotorealStage
          key={scene.scenePath}
          representation="3dgs"
          environmentUrl={apiResourceUrl(scene.scenePath)}
          sceneRotation={scene.sceneRotation}
          scenePivot={scene.scenePivot}
          anchor={scene.anchor}
          onReady={onReady}
          browseMode
          quality="preview"
          reducedMotion
          className="h-full w-full"
        />
      </Suspense>
    </div>
  )
}
