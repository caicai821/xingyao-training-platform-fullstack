import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ImageOff, Loader2 } from 'lucide-react'
import { ScenePreview } from '@/components/domain/ScenePreview'
import { cn } from '@/lib/utils'
import { previewTextureUrl } from '@/services/http'
import type { SceneAsset, SceneTask } from '@/types'

const PhotorealStage = lazy(() =>
  import('@/components/training/PhotorealStage').then(({ PhotorealStage }) => ({ default: PhotorealStage })),
)

function SplatAssetPreview({ asset, task, url }: { asset: SceneAsset; task?: SceneTask; url: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    // 只为进入视口的模型建立 WebGL 上下文，滚出视口后释放。
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={containerRef} className="absolute inset-0 bg-ink-950">
      {visible && (
        <Suspense
          fallback={
            <div role="status" className="grid h-full place-items-center text-white/70">
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
              <span className="sr-only">正在加载场景…</span>
            </div>
          }
        >
          <PhotorealStage
            key={url}
            representation="3dgs"
            environmentUrl={url}
            anchor={task?.result?.roamPreview?.anchor ?? asset.planJson?.anchors?.[0]}
            sceneRotation={task?.result?.roamPreview?.sceneRotation ?? asset.planJson?.sceneRotation}
            scenePivot={asset.planJson?.scenePivot}
            quality="preview"
            reducedMotion
            thumbnail
          />
        </Suspense>
      )}
    </div>
  )
}

export function SceneAssetPreview({
  asset,
  task,
  className,
}: {
  asset: SceneAsset
  task?: SceneTask
  className?: string
}) {
  const [failedImageUrl, setFailedImageUrl] = useState<string>()
  const isReference = task?.imageReferences?.some((reference) => reference.previewUrl === asset.previewUrl)
  // 旧资产的图片字段可能指向生成时上传的参考图，优先采用任务实际产出的封面。
  const imageUrl = previewTextureUrl(
    task?.result?.previewUrl ??
      (asset.isDemo || task?.providerMode === 'mock' || isReference ? undefined : asset.previewUrl),
  )
  const modelUrl = asset.sceneFileUrl
  const isSplat = modelUrl && (asset.representation === '3dgs' || /\.(?:spz|sog|splat)(?=$|[?#])/i.test(modelUrl))

  if (!imageUrl && !modelUrl && !asset.sceneUrl && asset.representation !== '3dgs') {
    return (
      <ScenePreview
        seed={asset.previewSeed}
        sceneType={asset.sceneType}
        colorKey={asset.taskId}
        showWatermark={false}
        className={className}
      />
    )
  }

  const message = imageUrl ? '场景预览加载失败' : '暂无可用的场景预览'
  return (
    <div className={cn('@container relative overflow-hidden bg-ink-50', className)}>
      {imageUrl && imageUrl !== failedImageUrl ? (
        <img
          key={imageUrl}
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={event => event.currentTarget.dataset.ready = 'true'}
          onError={() => setFailedImageUrl(imageUrl)}
          className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity data-[ready=true]:opacity-100"
        />
      ) : isSplat ? (
        <SplatAssetPreview asset={asset} task={task} url={modelUrl} />
      ) : (
        <div
          title={message}
          className="motion-feedback absolute inset-0 flex items-center justify-center gap-2 text-caption text-ink-400"
        >
          <ImageOff className="size-4 shrink-0" aria-hidden="true" />
          <span className="sr-only @min-[10rem]:not-sr-only">{message}</span>
        </div>
      )}
    </div>
  )
}
