import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { AlertCircle, Loader2, Move3d, ScanLine, Video } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PanoramaViewer } from '@/components/domain/PanoramaViewer'
import type { CameraAnchor, SceneHotspot, SceneRepresentation } from '@/types/training'

interface PhotorealStageProps {
  representation?: SceneRepresentation
  environmentUrl?: string
  anchor?: CameraAnchor
  reducedMotion?: boolean
  hotspots?: SceneHotspot[]
  onHotspotClick?: (hotspot: SceneHotspot) => void
  actorUrl?: string
  className?: string
}

function StageMessage({
  title,
  detail,
  loading = false,
}: {
  title: string
  detail?: string
  loading?: boolean
}) {
  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 bg-ink-950 px-6 text-center text-white/75">
      {loading ? (
        <Loader2 className="size-6 animate-spin text-white/60" />
      ) : (
        <AlertCircle className="size-6 text-amber-300/80" />
      )}
      <p className="max-w-md text-[13px] font-medium text-white/90">{title}</p>
      {detail && <p className="max-w-lg text-[11px] leading-5 text-white/50">{detail}</p>}
    </div>
  )
}

function HotspotOverlay({
  hotspots,
  anchorId,
  onHotspotClick,
  note,
}: {
  hotspots: SceneHotspot[]
  anchorId?: string
  onHotspotClick?: (hotspot: SceneHotspot) => void
  note?: string
}) {
  const visible = anchorId ? hotspots.filter((hotspot) => hotspot.anchorId === anchorId) : []
  if (visible.length === 0) return null
  return (
    <>
      {visible.map((hotspot) => (
        <button
          key={hotspot.id}
          type="button"
          onClick={() => onHotspotClick?.(hotspot)}
          className="absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-ink-950/55 px-2.5 py-1 text-[10px] text-white/85 backdrop-blur-sm transition hover:bg-white/20"
          style={{ left: `${hotspot.x * 100}%`, top: `${hotspot.y * 100}%` }}
          title={note}
        >
          {hotspot.label}
        </button>
      ))}
    </>
  )
}

function ActorPanel({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false)
  if (!url || failed) return null
  return (
    <div className="absolute bottom-4 right-4 z-20 w-36 overflow-hidden rounded-xl border border-white/20 bg-ink-950/70 shadow-xl backdrop-blur">
      <div className="flex items-center gap-1.5 border-b border-white/10 px-2.5 py-1.5 text-[10px] text-white/70">
        <Video className="size-3" />
        老师（视频）
      </div>
      <video
        src={url}
        autoPlay
        muted
        loop
        playsInline
        className="aspect-[4/3] w-full object-cover"
        onError={() => setFailed(true)}
      />
    </div>
  )
}

export function PhotorealStage({
  representation = 'panorama',
  environmentUrl,
  anchor,
  reducedMotion = false,
  hotspots = [],
  onHotspotClick,
  actorUrl,
  className,
}: PhotorealStageProps) {
  if (representation === 'panorama') {
    if (!environmentUrl) {
      return (
        <StageMessage
          title="场景还没有可预览的全景图"
          detail="请先在场景资产页确认生成结果，或改用实景重建场景包。"
        />
      )
    }
    return (
      <div className={cn('relative isolate overflow-hidden bg-ink-950', className)}>
        <PanoramaViewer
          src={environmentUrl}
          alt="训练场景全景"
          className="h-full w-full"
          initialView={anchor ? { yaw: anchor.yaw, pitch: anchor.pitch, fov: anchor.fov } : undefined}
          autoRotateDefault={false}
          reducedMotion={reducedMotion}
        />
        <HotspotOverlay
          hotspots={hotspots}
          anchorId={anchor?.id}
          onHotspotClick={onHotspotClick}
          note="Phase 1 为屏幕空间热区示意；Phase 2 支持 3D 锚定。"
        />
        <ActorPanel url={actorUrl} />
      </div>
    )
  }

  if (representation === '3dgs') {
    if (!environmentUrl) {
      return (
        <StageMessage
          title="场景包缺少 3DGS 文件"
          detail="请在实景重建页登记 scene.spz / scene.sog，并把文件放到 public/scenes/<id>/。"
        />
      )
    }
    return (
      <SplatStage
        environmentUrl={environmentUrl}
        anchor={anchor}
        reducedMotion={reducedMotion}
        hotspots={hotspots}
        onHotspotClick={onHotspotClick}
        actorUrl={actorUrl}
        className={className}
      />
    )
  }

  return (
    <StageMessage
      title="该场景使用 GLB 表示"
      detail="Phase 1 先支持全景与 3DGS；GLB 回退舞台会在 Phase 2 接入。当前可先在场景资产页打开模型文件。"
    />
  )
}

function SplatStage({
  environmentUrl,
  anchor,
  reducedMotion,
  hotspots,
  onHotspotClick,
  actorUrl,
  className,
}: {
  environmentUrl: string
  anchor?: CameraAnchor
  reducedMotion: boolean
  hotspots: SceneHotspot[]
  onHotspotClick?: (hotspot: SceneHotspot) => void
  actorUrl?: string
  className?: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const boxRef = useRef<THREE.Box3 | null>(null)
  const yawRef = useRef(0)
  const pitchRef = useRef(0)
  const dragRef = useRef({ active: false, x: 0, y: 0 })
  const animRef = useRef(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let disposed = false
    let splat: SplatMesh | null = null
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.touchAction = 'none'
    renderer.domElement.style.cursor = 'grab'
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0b1220)
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 1000)
    camera.rotation.order = 'YXZ'
    cameraRef.current = camera

    const spark = new SparkRenderer({ renderer })
    scene.add(spark)
    splat = new SplatMesh({ url: environmentUrl })
    scene.add(splat)

    const measure = () => {
      const width = container.clientWidth || 640
      const height = container.clientHeight || 400
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    measure()

    const setCameraFromAnchor = (targetAnchor: CameraAnchor | undefined, immediate: boolean) => {
      const box = boxRef.current
      if (!box) return
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const radius = Math.max(size.length() * 0.5, 1)
      const position =
        targetAnchor?.position != null
          ? new THREE.Vector3(...targetAnchor.position)
          : center.clone().add(new THREE.Vector3(0, size.y * 0.04, radius * 0.55))
      const lookAt =
        targetAnchor?.lookAt != null
          ? new THREE.Vector3(...targetAnchor.lookAt)
          : center.clone()
      const fov = targetAnchor?.fov ?? 60

      const temp = new THREE.Object3D()
      temp.position.copy(position)
      temp.lookAt(lookAt)
      const euler = new THREE.Euler().setFromQuaternion(temp.quaternion, 'YXZ')

      cancelAnimationFrame(animRef.current)
      if (immediate || reducedMotion) {
        camera.position.copy(position)
        yawRef.current = euler.y
        pitchRef.current = euler.x
        camera.fov = fov
        camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
        camera.updateProjectionMatrix()
        return
      }

      const startPosition = camera.position.clone()
      const startYaw = yawRef.current
      const startPitch = pitchRef.current
      const startFov = camera.fov
      let deltaYaw = (euler.y - startYaw) % (Math.PI * 2)
      if (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
      if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
      const deltaPitch = euler.x - startPitch
      const startedAt = performance.now()
      const duration = 700
      const tick = () => {
        const t = Math.min(1, (performance.now() - startedAt) / duration)
        const eased = 1 - Math.pow(1 - t, 3)
        camera.position.lerpVectors(startPosition, position, eased)
        yawRef.current = startYaw + deltaYaw * eased
        pitchRef.current = THREE.MathUtils.clamp(
          startPitch + deltaPitch * eased,
          -Math.PI / 2 + 0.05,
          Math.PI / 2 - 0.05,
        )
        camera.fov = startFov + (fov - startFov) * eased
        camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
        camera.updateProjectionMatrix()
        if (t < 1) animRef.current = requestAnimationFrame(tick)
      }
      animRef.current = requestAnimationFrame(tick)
    }

    splat.initialized
      .then(() => {
        if (disposed || !splat) return
        boxRef.current = splat.getBoundingBox(true)
        setLoading(false)
        setCameraFromAnchor(anchor, true)
      })
      .catch((cause: unknown) => {
        if (disposed) return
        setLoading(false)
        setError(cause instanceof Error ? cause.message : '无法加载 3DGS 场景')
      })

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      dragRef.current = { active: true, x: event.clientX, y: event.clientY }
      renderer.domElement.style.cursor = 'grabbing'
      renderer.domElement.setPointerCapture(event.pointerId)
    }
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag.active) return
      const dx = event.clientX - drag.x
      const dy = event.clientY - drag.y
      drag.x = event.clientX
      drag.y = event.clientY
      yawRef.current -= dx * 0.0032
      pitchRef.current = THREE.MathUtils.clamp(
        pitchRef.current - dy * 0.0032,
        -Math.PI / 2 + 0.05,
        Math.PI / 2 - 0.05,
      )
      camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
    }
    const endDrag = (event: PointerEvent) => {
      if (!dragRef.current.active) return
      dragRef.current.active = false
      renderer.domElement.style.cursor = 'grab'
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId)
      }
    }
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerup', endDrag)
    renderer.domElement.addEventListener('pointercancel', endDrag)

    renderer.setAnimationLoop(() => {
      if (!document.hidden) renderer.render(scene, camera)
    })

    const observer = new ResizeObserver(measure)
    observer.observe(container)
    window.addEventListener('resize', measure)
    const onVisibility = () => {
      if (!document.hidden) measure()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      disposed = true
      cancelAnimationFrame(animRef.current)
      observer.disconnect()
      window.removeEventListener('resize', measure)
      document.removeEventListener('visibilitychange', onVisibility)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerup', endDrag)
      renderer.domElement.removeEventListener('pointercancel', endDrag)
      renderer.setAnimationLoop(null)
      splat?.dispose()
      spark.dispose?.()
      renderer.dispose()
      renderer.forceContextLoss?.()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
      cameraRef.current = null
      boxRef.current = null
    }
    // anchor 在另一个 effect 里切换，避免每次锚点变化都重建 WebGL 上下文。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [environmentUrl])

  // 锚点变化：只移动相机，不重建场景。
  useEffect(() => {
    if (loading || error) return
    const box = boxRef.current
    const camera = cameraRef.current
    if (!box || !camera) return
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const radius = Math.max(size.length() * 0.5, 1)
    const position =
      anchor?.position != null
        ? new THREE.Vector3(...anchor.position)
        : center.clone().add(new THREE.Vector3(0, size.y * 0.04, radius * 0.55))
    const lookAt =
      anchor?.lookAt != null ? new THREE.Vector3(...anchor.lookAt) : center.clone()
    const fov = anchor?.fov ?? 60

    const temp = new THREE.Object3D()
    temp.position.copy(position)
    temp.lookAt(lookAt)
    const euler = new THREE.Euler().setFromQuaternion(temp.quaternion, 'YXZ')

    cancelAnimationFrame(animRef.current)
    const startPosition = camera.position.clone()
    const startYaw = yawRef.current
    const startPitch = pitchRef.current
    const startFov = camera.fov
    let deltaYaw = (euler.y - startYaw) % (Math.PI * 2)
    if (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
    if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
    const deltaPitch = euler.x - startPitch
    const duration = reducedMotion ? 0 : 700

    const apply = (eased: number) => {
      camera.position.lerpVectors(startPosition, position, eased)
      yawRef.current = startYaw + deltaYaw * eased
      pitchRef.current = THREE.MathUtils.clamp(
        startPitch + deltaPitch * eased,
        -Math.PI / 2 + 0.05,
        Math.PI / 2 - 0.05,
      )
      camera.fov = startFov + (fov - startFov) * eased
      camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
      camera.updateProjectionMatrix()
    }

    if (duration === 0) {
      apply(1)
      return
    }
    const startedAt = performance.now()
    const tick = () => {
      const t = Math.min(1, (performance.now() - startedAt) / duration)
      apply(1 - Math.pow(1 - t, 3))
      if (t < 1) animRef.current = requestAnimationFrame(tick)
    }
    animRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    loading,
    error,
    anchor?.id,
    anchor?.fov,
    anchor?.position?.[0],
    anchor?.position?.[1],
    anchor?.position?.[2],
    anchor?.lookAt?.[0],
    anchor?.lookAt?.[1],
    anchor?.lookAt?.[2],
    reducedMotion,
  ])

  if (error) {
    return (
      <StageMessage
        title="3DGS 场景加载失败"
        detail={`${error}。请检查 ${environmentUrl} 是否存在、格式是否为 SPZ/SOG/PLY，或回到实景重建页重新检测文件。`}
      />
    )
  }

  return (
    <div className={cn('relative isolate overflow-hidden bg-ink-950', className)}>
      <div ref={containerRef} className="h-full w-full" />
      {loading && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-ink-950 text-white/70">
          <Loader2 className="size-6 animate-spin" />
          <p className="text-[12px]">正在加载 3DGS 场景…</p>
          <p className="text-[10px] text-white/40">首次加载需要下载场景包</p>
        </div>
      )}
      <div className="pointer-events-none absolute left-4 top-4 z-20 flex items-center gap-1.5 rounded-full bg-ink-950/60 px-3 py-1.5 text-[11px] text-white/85 backdrop-blur-sm">
        <ScanLine className="size-3.5" />
        3DGS 实景 · 拖动看四周
      </div>
      <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex items-center gap-1.5 rounded-full bg-ink-950/55 px-2.5 py-1 text-[10px] text-white/65 backdrop-blur-sm">
        <Move3d className="size-3.5" />
        镜头锁定当前锚点 · 不做自由 WASD
      </div>
      <HotspotOverlay
        hotspots={hotspots}
        anchorId={anchor?.id}
        onHotspotClick={onHotspotClick}
        note="训练热区：Phase 1 为屏幕空间示意，Phase 2 支持 3D 代理热区。"
      />
      <ActorPanel url={actorUrl} />
    </div>
  )
}
