import { useReducedMotion } from '@/hooks/useMotion'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import * as THREE from 'three'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { AlertCircle, Loader2, Move3d, RotateCcw, ScanLine, Video } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PanoramaViewer } from '@/components/domain/PanoramaViewer'
import type { CameraAnchor, SceneHotspot, SceneRepresentation } from '@/types/training'
import { enableCameraWalking } from './sceneWalking'
import { applyWallProjection, type WallProjection } from '@/components/scenes/projectionRoom'

export interface PhotorealStageControls {
  focus: () => void
  resetView: () => void
}

interface PhotorealStageProps {
  representation?: SceneRepresentation
  environmentUrl?: string
  anchor?: CameraAnchor
  reducedMotion?: boolean
  hotspots?: SceneHotspot[]
  onHotspotClick?: (hotspot: SceneHotspot) => void
  onReady?: (ready: boolean) => void
  onLoadState?: (state: 'loading' | 'ready' | 'error') => void
  originalPanorama?: boolean
  hideControls?: boolean
  browseMode?: boolean
  walkSpeed?: number
  controlsRef?: Ref<PhotorealStageControls>
  actorUrl?: string
  className?: string
  /** preview 用于资产卡片/详情预览，降低渲染分辨率；training 用于正式训练 */
  quality?: 'preview' | 'training'
  /** 资产缩略图使用固定视角，卡片保留点击导航。 */
  thumbnail?: boolean
  /** 场景模型朝向修正，单位：度 */
  sceneRotation?: [number, number, number]
  /** 旋转围绕的世界坐标点；缺省为原点 */
  scenePivot?: [number, number, number]
  projection?: WallProjection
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
}: {
  hotspots: SceneHotspot[]
  anchorId?: string
  onHotspotClick?: (hotspot: SceneHotspot) => void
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
          disabled={!onHotspotClick}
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
  reducedMotion: requestedReduction = false,
  hotspots = [],
  onHotspotClick,
  onReady,
  onLoadState,
  originalPanorama = false,
  hideControls = false,
  browseMode,
  walkSpeed,
  controlsRef,
  actorUrl,
  className,
  quality = 'training',
  thumbnail = false,
  sceneRotation,
  scenePivot,
  projection,
}: PhotorealStageProps) {
  const reducedMotion = useReducedMotion() || requestedReduction
  if (representation === 'panorama') {
    if (!environmentUrl) {
      return (
        <StageMessage
          title="场景还没有可预览的全景图"
          detail="请在场景资产页确认资源是否可用。"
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
          hideControls={hideControls}
          reducedMotion={reducedMotion}
          projection={projection}
          originalPanorama={originalPanorama}
          onLoadState={onLoadState}
        />
        <HotspotOverlay
          hotspots={hotspots}
          anchorId={anchor?.id}
          onHotspotClick={onHotspotClick}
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
          detail="请检查场景包是否已关联可用的 3DGS 文件。"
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
        onReady={onReady}
        onLoadState={onLoadState}
        hideControls={hideControls}
        browseMode={browseMode}
        walkSpeed={walkSpeed}
        controlsRef={controlsRef}
        actorUrl={actorUrl}
        className={className}
        quality={quality}
        thumbnail={thumbnail}
        sceneRotation={sceneRotation}
        scenePivot={scenePivot}
        projection={projection}
      />
    )
  }

  return (
    <StageMessage
      title="请在场景资产页打开模型文件"
    />
  )
}

function applySplatTransform(
  target: THREE.Object3D,
  rotation?: [number, number, number],
  pivot?: [number, number, number],
) {
  if (!rotation) return
  const [rx, ry, rz] = rotation
  const quaternion = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rx),
      THREE.MathUtils.degToRad(ry),
      THREE.MathUtils.degToRad(rz),
      'YXZ',
    ),
  )
  const center = new THREE.Vector3(...(pivot ?? [0, 0, 0]))
  const offset = center.clone().sub(center.clone().applyQuaternion(quaternion))
  target.quaternion.copy(quaternion)
  target.position.copy(offset)
  target.updateMatrixWorld(true)
}

function SplatStage({
  environmentUrl,
  anchor,
  reducedMotion,
  hotspots,
  onHotspotClick,
  onReady,
  onLoadState,
  hideControls,
  browseMode,
  walkSpeed,
  controlsRef,
  actorUrl,
  className,
  quality,
  thumbnail,
  sceneRotation,
  scenePivot,
  projection,
}: {
  environmentUrl: string
  anchor?: CameraAnchor
  reducedMotion: boolean
  hotspots: SceneHotspot[]
  onHotspotClick?: (hotspot: SceneHotspot) => void
  onReady?: (ready: boolean) => void
  onLoadState?: (state: 'loading' | 'ready' | 'error') => void
  hideControls?: boolean
  browseMode?: boolean
  walkSpeed?: number
  controlsRef?: Ref<PhotorealStageControls>
  actorUrl?: string
  className?: string
  quality: 'preview' | 'training'
  thumbnail: boolean
  sceneRotation?: [number, number, number]
  scenePivot?: [number, number, number]
  projection?: WallProjection
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const boxRef = useRef<THREE.Box3 | null>(null)
  const splatRef = useRef<SplatMesh | null>(null)
  const sceneRotationRef = useRef(sceneRotation)
  const scenePivotRef = useRef(scenePivot)
  const yawRef = useRef(0)
  const pitchRef = useRef(0)
  const dragRef = useRef({ active: false, x: 0, y: 0 })
  const velocityRef = useRef({ yaw: 0, pitch: 0 })
  const momentumRef = useRef(0)
  const reducedRef = useRef(reducedMotion)
  useEffect(() => {
    reducedRef.current = reducedMotion
    if (reducedMotion) cancelAnimationFrame(momentumRef.current)
  }, [reducedMotion])
  const animRef = useRef(0)
  const renderRef = useRef<() => void>(() => {})
  const projectionRef = useRef(projection)
  useEffect(() => {
    projectionRef.current = projection
    renderRef.current()
  }, [projection])
  const resetViewRef = useRef<() => void>(() => {})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useImperativeHandle(controlsRef, () => ({
    focus: () => containerRef.current?.focus({ preventScroll: true }),
    resetView: () => resetViewRef.current(),
  }), [])

  useEffect(() => {
    onReady?.(!loading && !error)
    onLoadState?.(error ? 'error' : loading ? 'loading' : 'ready')
  }, [loading, error, onReady, onLoadState])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let disposed = false
    let splat: SplatMesh | null = null
    let renderFrame = 0
    let renderPending = false
    // 高斯泼溅不需要 MSAA；关闭抗锯齿能明显降低填充压力。
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
    } catch {
      setLoading(false)
      setError('此设备暂时无法开启 3D 预览')
      return
    }
    // 3DGS 的关键瓶颈在填充率：固定 1x 像素比，再按品质缩放绘制缓冲。
    renderer.setPixelRatio(1)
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
    const wallCamera = new THREE.PerspectiveCamera()
    camera.rotation.order = 'YXZ'
    cameraRef.current = camera

    const renderNow = () => {
      if (disposed || document.hidden) return
      const projection = projectionRef.current
      if (projection) {
        wallCamera.near = camera.near
        wallCamera.far = camera.far
        applyWallProjection(wallCamera, projection, yawRef.current, camera.position)
      }
      renderer.render(scene, projection ? wallCamera : camera)
    }
    // 只在画面真正变化时渲染：拖动、锚点切换、Spark 排序完成。
    // 静止时不再每帧重绘，把 GPU 留给训练交互。
    const scheduleRender = () => {
      if (disposed || renderPending) return
      renderPending = true
      renderFrame = requestAnimationFrame(() => {
        renderPending = false
        renderNow()
      })
    }
    renderRef.current = scheduleRender

    const spark = new SparkRenderer({
      renderer,
      onDirty: scheduleRender,
      // 略收窄高斯范围，减少近处大泼溅的填充开销。
      maxStdDev: Math.sqrt(4),
      // 851K 泼溅点全量排序很贵；限制排序频率，拖动时几乎看不出差别。
      minSortIntervalMs: 50,
      clipXY: 1.0,
      maxPixelRadius: 192,
    })
    scene.add(spark)
    splat = new SplatMesh({ url: environmentUrl })
    splatRef.current = splat
    scene.add(splat)

    const applySceneRotation = () => {
      if (!splat) return
      applySplatTransform(splat, sceneRotationRef.current, scenePivotRef.current)
    }
    applySceneRotation()

    // 预览是静态按需渲染，可以保留更多细节；训练页优先流畅度。
    const renderScale = quality === 'preview' ? 0.85 : 0.8
    const measure = () => {
      const width = container.clientWidth || 640
      const height = container.clientHeight || 400
      renderer.setSize(
        Math.max(1, Math.round(width * renderScale)),
        Math.max(1, Math.round(height * renderScale)),
        false,
      )
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      scheduleRender()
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

      const temp = new THREE.PerspectiveCamera()
      temp.position.copy(position)
      temp.lookAt(lookAt)
      const euler = new THREE.Euler().setFromQuaternion(temp.quaternion, 'YXZ')

      cancelAnimationFrame(animRef.current)
      if (immediate || reducedRef.current) {
        camera.position.copy(position)
        yawRef.current = euler.y
        pitchRef.current = euler.x
        camera.fov = fov
        camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
        camera.updateProjectionMatrix()
        scheduleRender()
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
        scheduleRender()
        if (t < 1) animRef.current = requestAnimationFrame(tick)
      }
      animRef.current = requestAnimationFrame(tick)
    }

    splat.initialized
      .then(() => {
        if (disposed || !splat) return
        // Spark 初始化完成后可能重置对象变换，这里再应用一次。
        applySceneRotation()
        boxRef.current = splat.getBoundingBox(true)
        setLoading(false)
        setCameraFromAnchor(anchor, true)
        scheduleRender()
      })
      .catch((cause: unknown) => {
        if (disposed) return
        setLoading(false)
        setError(cause instanceof Error ? cause.message : '无法加载 3DGS 场景')
      })

    const MAX_PITCH = Math.PI / 2 - 0.03

    const stopMomentum = () => {
      cancelAnimationFrame(momentumRef.current)
      momentumRef.current = 0
    }
    let lastMove = 0
    const startMomentum = () => {
      stopMomentum()
      let previous = performance.now()
      const tick = () => {
        const v = velocityRef.current
        const now = performance.now()
        const frames = Math.min(3, (now - previous) * 0.06)
        previous = now
        // 按时间衰减，避免高刷新率屏幕上惯性距离变化。
        const decay = 0.9 ** frames
        const distance = 9 * (1 - decay)
        const yaw = v.yaw * distance
        const pitch = v.pitch * distance
        v.yaw *= decay
        v.pitch *= decay
        if (Math.abs(v.yaw) + Math.abs(v.pitch) < 0.0006) {
          v.yaw = 0
          v.pitch = 0
          momentumRef.current = 0
          return
        }
        yawRef.current += yaw
        pitchRef.current = THREE.MathUtils.clamp(pitchRef.current + pitch, -MAX_PITCH, MAX_PITCH)
        camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
        scheduleRender()
        momentumRef.current = requestAnimationFrame(tick)
      }
      momentumRef.current = requestAnimationFrame(tick)
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (walkSpeed) container.focus({ preventScroll: true })
      stopMomentum()
      cancelAnimationFrame(animRef.current)
      velocityRef.current = { yaw: 0, pitch: 0 }
      lastMove = event.timeStamp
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
      // 按住 Shift 精细调整；默认更跟手，轻甩后还有一点惯性。
      const sensitivity = event.shiftKey ? 0.0022 : 0.006
      const dYaw = -dx * sensitivity
      const dPitch = -dy * sensitivity
      yawRef.current += dYaw
      pitchRef.current = THREE.MathUtils.clamp(pitchRef.current + dPitch, -MAX_PITCH, MAX_PITCH)
      const frames = Math.max(0.5, (event.timeStamp - lastMove) * 0.06)
      lastMove = event.timeStamp
      velocityRef.current = { yaw: dYaw / frames, pitch: dPitch / frames }
      camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ')
      scheduleRender()
    }
    const endDrag = (event: PointerEvent) => {
      if (!dragRef.current.active) return
      dragRef.current.active = false
      renderer.domElement.style.cursor = 'grab'
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId)
      }
      const v = velocityRef.current
      if (event.type === 'pointerup' && !reducedRef.current && event.timeStamp - lastMove < 70
        && Math.abs(v.yaw) + Math.abs(v.pitch) > 0.0015) startMomentum()
    }
    const stopCameraAnimation = () => {
      stopMomentum()
      cancelAnimationFrame(animRef.current)
    }
    const walking = walkSpeed
      ? enableCameraWalking(container, camera, walkSpeed, () => Boolean(boxRef.current), stopCameraAnimation, scheduleRender)
      : undefined
    const resetView = () => {
      walking?.stop()
      stopCameraAnimation()
      velocityRef.current = { yaw: 0, pitch: 0 }
      setCameraFromAnchor(anchor, false)
    }
    resetViewRef.current = resetView
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerup', endDrag)
    renderer.domElement.addEventListener('pointercancel', endDrag)
    renderer.domElement.addEventListener('dblclick', resetView)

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
      cancelAnimationFrame(renderFrame)
      cancelAnimationFrame(momentumRef.current)
      renderRef.current = () => {}
      resetViewRef.current = () => {}
      walking?.dispose()
      observer.disconnect()
      window.removeEventListener('resize', measure)
      document.removeEventListener('visibilitychange', onVisibility)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerup', endDrag)
      renderer.domElement.removeEventListener('pointercancel', endDrag)
      renderer.domElement.removeEventListener('dblclick', resetView)
      splat?.dispose()
      spark.dispose?.()
      renderer.dispose()
      renderer.forceContextLoss?.()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
      cameraRef.current = null
      boxRef.current = null
      splatRef.current = null
    }
    // anchor 在另一个 effect 里切换，避免每次锚点变化都重建 WebGL 上下文。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [environmentUrl, quality, walkSpeed])

  // 角度面板拖动时只更新模型变换，不重建 WebGL 场景。
  useEffect(() => {
    sceneRotationRef.current = sceneRotation
    scenePivotRef.current = scenePivot
    const splat = splatRef.current
    if (!splat) return
    applySplatTransform(splat, sceneRotation, scenePivot)
    renderRef.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sceneRotation?.[0],
    sceneRotation?.[1],
    sceneRotation?.[2],
    scenePivot?.[0],
    scenePivot?.[1],
    scenePivot?.[2],
  ])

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

    const temp = new THREE.PerspectiveCamera()
    temp.position.copy(position)
    temp.lookAt(lookAt)
    const euler = new THREE.Euler().setFromQuaternion(temp.quaternion, 'YXZ')

    cancelAnimationFrame(momentumRef.current)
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
      renderRef.current()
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

  if (thumbnail) {
    const message = error ? '场景预览加载失败' : '正在加载场景…'
    return (
      <div className={cn('relative h-full w-full overflow-hidden bg-ink-950', className)}>
        <div ref={containerRef} className="pointer-events-none h-full w-full" />
        {(loading || error) && (
          <div
            role="status"
            title={message}
            className="absolute inset-0 flex items-center justify-center gap-2 bg-ink-950 text-caption text-white/75"
          >
            {error ? (
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
            )}
            <span className="sr-only @min-[10rem]:not-sr-only">{message}</span>
          </div>
        )}
      </div>
    )
  }

  if (error) {
    return (
      <StageMessage
        title="3DGS 场景加载失败"
        detail={`${error}。请检查 ${environmentUrl} 是否存在、格式是否为 SPZ/SOG/PLY。`}
      />
    )
  }

  return (
    <div className={cn('relative isolate overflow-hidden bg-ink-950', className)}>
      <div
        ref={containerRef}
        tabIndex={walkSpeed && !loading ? 0 : undefined}
        role={walkSpeed ? 'region' : undefined}
        aria-label={walkSpeed ? '场景漫游，拖动环视，方向键或 WASD 移动' : undefined}
        className="h-full w-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400"
      />
      {loading && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-ink-950 text-white/70">
          <Loader2 className="size-6 animate-spin" />
          <p className="text-[12px]">正在加载 3DGS 场景…</p>
          <p className="text-[10px] text-white/40">首次加载需要下载场景包</p>
        </div>
      )}
      {!hideControls && <div className="pointer-events-none absolute left-4 top-4 z-20 flex items-center gap-1.5 rounded-full bg-ink-950/60 px-3 py-1.5 text-[11px] text-white/85 backdrop-blur-sm">
        <ScanLine className="size-3.5" />
        {walkSpeed
          ? '拖动环视 · 点击画面后用方向键或 WASD 移动'
          : browseMode ? '拖动查看四周' : '3DGS 实景 · 拖动看四周'}
      </div>}
      {walkSpeed && !loading && (
        <button
          type="button"
          onClick={() => {
            resetViewRef.current()
            containerRef.current?.focus({ preventScroll: true })
          }}
          className="absolute bottom-4 right-4 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-ink-950/75 px-3 py-1.5 text-caption text-white transition hover:bg-ink-950"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          回到起点
        </button>
      )}
      {!hideControls && !browseMode && !walkSpeed && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex items-center gap-1.5 rounded-full bg-ink-950/55 px-2.5 py-1 text-[10px] text-white/65 backdrop-blur-sm">
          <Move3d className="size-3.5" />
          镜头锁定当前锚点 · 不做自由 WASD
        </div>
      )}
      <HotspotOverlay
        hotspots={hotspots}
        anchorId={anchor?.id}
        onHotspotClick={onHotspotClick}
      />
      <ActorPanel url={actorUrl} />
    </div>
  )
}
