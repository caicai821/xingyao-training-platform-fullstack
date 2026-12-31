import { useReducedMotion } from '@/hooks/useMotion'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  AlertCircle,
  Loader2,
  Maximize2,
  Minimize2,
  Move3d,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  WifiOff,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { applyWallProjection, type WallProjection } from '@/components/scenes/projectionRoom'

interface PanoramaViewerProps {
  /** 等距柱状（equirectangular）全景图地址，建议走同源代理 */
  src: string
  alt?: string
  className?: string
  /** 训练锚点：进入时定位到该视角；变化时平滑过渡 */
  initialView?: { yaw: number; pitch: number; fov: number }
  /** 用户拖动/缩放结束时回传当前视角，用于标定 */
  onViewChange?: (view: { yaw: number; pitch: number; fov: number }) => void
  /** 默认是否自动旋转；训练舞台建议关闭 */
  autoRotateDefault?: boolean
  hideControls?: boolean
  /** 减少动态：锚点切换直接跳转 */
  reducedMotion?: boolean
  projection?: WallProjection
  /** 已是原始 2:1 全景时直接使用，不再尝试把 preview.png 替换为 panorama.png */
  originalPanorama?: boolean
  onPanoramaReady?: (ready: boolean) => void
  onLoadState?: (state: 'loading' | 'ready' | 'error') => void
}

/**
 * probing：探测图片比例；pano：按 360° 球面渲染；
 * flat：普通平面图（图片本身可取到）；error：图片取不到，无法显示
 */
type Mode = 'probing' | 'pano' | 'flat' | 'error'

const MIN_FOV = 30
const MAX_FOV = 100
const DEFAULT_FOV = 72
const PITCH_LIMIT = THREE.MathUtils.degToRad(85)
/** 等距柱状全景图的标准宽高比为 2:1，留出编码裁剪的容差 */
const PANO_RATIO_MIN = 1.85
const PANO_RATIO_MAX = 2.15
/** 单个候选地址的下载超时：代理挂起时不无限等待，超时后尝试下一个候选 */
const FETCH_TIMEOUT_MS = 30_000

/** 把 HTTP 状态翻译成用户能看懂、能据此行动的说明 */
function describeStatus(status: number): { title: string; detail: string } {
  if (status === 401 || status === 403) {
    return {
      title: '没有权限读取这张全景图',
      detail: '登录状态可能已失效，重新登录后再试；若仍失败，请联系管理员检查预览代理的允许来源配置。',
    }
  }
  if (status === 404) {
    return {
      title: '全景图文件已不存在',
      detail: '生成服务上找不到这张预览图，可能已被清理。可以重新生成该场景。',
    }
  }
  if (status === 502 || status === 503 || status === 504) {
    return {
      title: '生成服务暂时不可用',
      detail: '3D 生成服务器当前离线或正在重启，恢复后点“重试”即可，不需要重新生成场景。',
    }
  }
  return {
    title: `预览图加载失败（HTTP ${status}）`,
    detail: '生成服务返回了异常响应，稍后重试；若持续失败请查看服务端日志。',
  }
}

function createImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'))
    image.src = url
  })
}

/**
 * 生成服务对同一个场景会输出两张图：
 * - preview.png：垂直裁成 16:9 的缩略图，只适合当卡片封面
 * - panorama.png：原始 2:1 等距柱状全景，才是能贴到球面上的那张
 * 平台历史数据里记录的往往是 preview.png，这里优先尝试同级目录的 panorama.png，
 * 取不到再退回原地址（此时会因比例不符自动按平面图展示）。
 *
 * 注意：调用方传进来的通常是平台同源代理地址
 * `/api/v1/scene-assets/preview?url=<编码后的远程地址>`，
 * 所以需要先还原出远程地址再改写，不能直接对整串做字符串替换。
 */
function panoramaCandidates(src: string): string[] {
  try {
    const parsed = new URL(src, window.location.origin)
    if (parsed.pathname.endsWith('/scene-assets/preview')) {
      const remote = parsed.searchParams.get('url')
      if (!remote) return [src]
      const derived = remote.replace(/\/preview\.png(?=$|\?)/, '/panorama.png')
      if (derived === remote) return [src]
      const next = new URL(parsed.toString())
      next.searchParams.set('url', derived)
      return [next.toString(), src]
    }
  } catch {
    // 相对地址或格式异常时走下面的直接匹配
  }
  const match = src.match(/^(.*\/)preview\.png(\?.*)?$/)
  if (!match) return [src]
  return [`${match[1]}panorama.png${match[2] ?? ''}`, src]
}

export function PanoramaViewer({
  src,
  alt = '场景全景',
  hideControls = false,
  className,
  initialView,
  onViewChange,
  autoRotateDefault = true,
  reducedMotion: requestedReduction = false,
  projection,
  originalPanorama = false,
  onPanoramaReady,
  onLoadState,
}: PanoramaViewerProps) {
  const reducedMotion = useReducedMotion() || requestedReduction
  const anchorFrame = useRef(0)
  const stopAnchor = useCallback(() => {
    cancelAnimationFrame(anchorFrame.current)
    anchorFrame.current = 0
  }, [])
  const containerRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const yawRef = useRef(initialView?.yaw ?? 0)
  const pitchRef = useRef(initialView?.pitch ?? 0)
  const autoRotateRef = useRef(autoRotateDefault && !reducedMotion)
  const dragRef = useRef({ active: false, x: 0, y: 0 })
  /** 按需渲染标记：视角/贴图/尺寸变化时置脏，静止时跳过 GPU 渲染 */
  const dirtyRef = useRef(true)
  const projectionRef = useRef(projection)
  useEffect(() => {
    projectionRef.current = projection
    dirtyRef.current = true
  }, [projection])
  const onViewChangeRef = useRef(onViewChange)
  onViewChangeRef.current = onViewChange

  const [mode, setMode] = useState<Mode>('probing')
  const [errorTitle, setErrorTitle] = useState('')
  const [errorDetail, setErrorDetail] = useState('')
  const [note, setNote] = useState('')
  /** 后端在生成服务离线时回退到本地缓存，需要在界面上如实标注 */
  const [fromCache, setFromCache] = useState(false)
  /** 下载完成后生成的本地 blob 地址：用于球面贴图与平面降级，避免二次请求远端 */
  const [objectUrl, setObjectUrl] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const [pending, setPending] = useState(true)
  const [autoRotate, setAutoRotate] = useState(autoRotateDefault && !reducedMotion)
  useEffect(() => {
    if (reducedMotion) {
      autoRotateRef.current = false
      setAutoRotate(false)
    }
  }, [reducedMotion])
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [hintVisible, setHintVisible] = useState(true)
  const [zoomLabel, setZoomLabel] = useState(100)

  useEffect(() => {
    onPanoramaReady?.(mode === 'pano' && !pending)
    onLoadState?.(
      mode === 'error' || mode === 'flat'
        ? 'error'
        : mode === 'pano' && !pending
          ? 'ready'
          : 'loading',
    )
  }, [mode, pending, onPanoramaReady, onLoadState])

  const emitView = useCallback(() => {
    onViewChangeRef.current?.({
      yaw: yawRef.current,
      pitch: pitchRef.current,
      fov: cameraRef.current?.fov ?? DEFAULT_FOV,
    })
  }, [])

  const resetView = useCallback(() => {
    stopAnchor()
    yawRef.current = 0
    pitchRef.current = 0
    const camera = cameraRef.current
    if (camera) {
      camera.fov = DEFAULT_FOV
      camera.updateProjectionMatrix()
    }
    dirtyRef.current = true
    setZoomLabel(100)
    emitView()
  }, [emitView, stopAnchor])

  const toggleAutoRotate = useCallback(() => {
    setAutoRotate((previous) => {
      autoRotateRef.current = !previous
      return !previous
    })
  }, [])

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current
    if (!el) return
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await el.requestFullscreen()
      }
    } catch {
      // 用户或系统拒绝全屏时保持原状
    }
  }, [])

  const retry = useCallback(() => {
    setNote('')
    setReloadToken((value) => value + 1)
  }, [])

  /**
   * 先用 fetch 取图，而不是直接交给 <img>/TextureLoader：
   * 同源代理失败时能拿到 401/502/504 这类具体状态码，才可能给用户准确的原因；
   * 同时把字节转成本地 blob 地址，贴图不再受跨域校验影响。
   * 只有比例接近 2:1 才按等距柱状全景渲染，普通截图保持平面展示以免严重畸变。
   */
  useEffect(() => {
    const controller = new AbortController()
    let revoked = ''

    setMode('probing')
    setPending(true)
    setErrorTitle('')
    setErrorDetail('')
    setFromCache(false)

    const run = async () => {
      let lastStatus = 0
      let networkFailed = false
      let timedOut = false
      for (const candidate of originalPanorama ? [src] : panoramaCandidates(src)) {
        // 每个候选独立超时；外层卸载/换图时联动中止
        const candidateController = new AbortController()
        const onOuterAbort = () => candidateController.abort()
        controller.signal.addEventListener('abort', onOuterAbort, { once: true })
        const timer = window.setTimeout(() => candidateController.abort(), FETCH_TIMEOUT_MS)
        try {
          const response = await fetch(candidate, {
            credentials: 'include',
            signal: candidateController.signal,
            cache: 'no-cache',
          })
          if (!response.ok) {
            lastStatus = response.status
            continue
          }
          setFromCache((response.headers.get('x-preview-cache') ?? '').startsWith('hit'))
          const blob = await response.blob()
          const localUrl = URL.createObjectURL(blob)
          let image: HTMLImageElement
          try {
            image = await createImage(localUrl)
          } catch {
            URL.revokeObjectURL(localUrl)
            throw new Error('IMAGE_DECODE_FAILED')
          }
          if (controller.signal.aborted) {
            URL.revokeObjectURL(localUrl)
            return
          }
          revoked = localUrl
          const ratio = image.naturalWidth / Math.max(image.naturalHeight, 1)
          setObjectUrl(localUrl)
          setMode(ratio >= PANO_RATIO_MIN && ratio <= PANO_RATIO_MAX ? 'pano' : 'flat')
          return
        } catch (error) {
          if (controller.signal.aborted) return
          if (error instanceof DOMException && error.name === 'AbortError') {
            // 单个候选超时：记录后继续尝试下一个候选地址
            timedOut = true
            continue
          }
          if (error instanceof Error && error.message === 'IMAGE_DECODE_FAILED') {
            setObjectUrl('')
            setMode('error')
            setPending(false)
            setErrorTitle('全景图无法解码')
            setErrorDetail('服务返回的内容不是有效的图片文件，可能生成过程未完整结束。')
            return
          }
          networkFailed = true
        } finally {
          window.clearTimeout(timer)
          controller.signal.removeEventListener('abort', onOuterAbort)
        }
      }

      // 所有候选地址都取不到
      setObjectUrl('')
      setMode('error')
      setPending(false)
      if (lastStatus) {
        const { title, detail } = describeStatus(lastStatus)
        setErrorTitle(title)
        setErrorDetail(detail)
      } else if (timedOut) {
        setErrorTitle('全景图加载超时')
        setErrorDetail('网络较慢或预览代理无响应。稍后点“重试”；若持续超时请查看服务端日志。')
      } else if (networkFailed) {
        setErrorTitle('无法连接生成服务')
        setErrorDetail('网络不通或服务器已关机。确认服务器在线后点“重试”，不需要重新生成场景。')
      } else {
        setErrorTitle('全景图加载失败')
        setErrorDetail('稍后重试；若持续失败请查看服务端日志。')
      }
    }

    void run()

    return () => {
      controller.abort()
      if (revoked) URL.revokeObjectURL(revoked)
    }
  }, [src, reloadToken, originalPanorama])

  useEffect(() => {
    if (mode !== 'pano') return
    const container = containerRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      })
    } catch {
      setMode('flat')
      setNote('当前设备未启用 WebGL，已切换为平面图')
      setPending(false)
      return
    }

    setPending(true)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.domElement.style.display = 'block'
    // 显示尺寸完全交给 CSS（宽高 100% 撑满容器），
    // 否则 setSize 会把初次测量的像素值写进内联样式，之后容器变大画布也不会跟着变。
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.touchAction = 'none'
    renderer.domElement.style.cursor = 'grab'
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(initialView?.fov ?? DEFAULT_FOV, 16 / 9, 1, 2000)
    // 相机固定在球心，只靠旋转观察球体内壁，避免位移造成透视形变
    camera.rotation.order = 'YXZ'
    camera.rotation.y = yawRef.current
    camera.rotation.x = pitchRef.current
    cameraRef.current = camera

    // updateStyle=false：只调整绘图缓冲，不写内联宽高，画布尺寸由 CSS 决定
    const measure = () => {
      const width = container.clientWidth || 640
      const height = container.clientHeight || 400
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      dirtyRef.current = true
    }
    measure()

    const geometry = new THREE.SphereGeometry(500, 72, 48)
    const material = new THREE.MeshBasicMaterial({ color: 0x0e1f39, side: THREE.BackSide })
    const sphere = new THREE.Mesh(geometry, material)
    scene.add(sphere)

    let texture: THREE.Texture | null = null
    let disposed = false

    const loader = new THREE.TextureLoader()
    loader.load(
      objectUrl || src,
      (loaded) => {
        if (disposed) {
          loaded.dispose()
          return
        }
        texture = loaded
        texture.colorSpace = THREE.SRGBColorSpace
        texture.minFilter = THREE.LinearFilter
        texture.magFilter = THREE.LinearFilter
        texture.wrapS = THREE.ClampToEdgeWrapping
        texture.wrapT = THREE.ClampToEdgeWrapping
        material.map = texture
        material.color.set(0xffffff)
        material.needsUpdate = true
        dirtyRef.current = true
        setPending(false)
      },
      undefined,
      () => {
        if (disposed) return
        setPending(false)
        if (objectUrl) {
          // 字节已经拿到，只是球面贴图失败：退回平面图仍可查看
          setMode('flat')
          setNote('全景渲染失败，已切换为平面图')
        } else {
          setMode('error')
          setErrorTitle('全景渲染失败')
          setErrorDetail('图片已下载但无法作为 3D 贴图使用，请尝试重新生成该场景。')
        }
      },
    )

    // 拖拽旋转：换算成偏航/俯仰角，接近「在人眼位置转头」的直觉
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      stopAnchor()
      setZoomLabel(Math.round((DEFAULT_FOV / camera.fov) * 100))
      dragRef.current = { active: true, x: event.clientX, y: event.clientY }
      renderer.domElement.style.cursor = 'grabbing'
      renderer.domElement.setPointerCapture(event.pointerId)
      setHintVisible(false)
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
        -PITCH_LIMIT,
        PITCH_LIMIT,
      )
      dirtyRef.current = true
    }

    const endDrag = (event: PointerEvent) => {
      if (!dragRef.current.active) return
      dragRef.current.active = false
      renderer.domElement.style.cursor = 'grab'
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId)
      }
      emitView()
    }

    // 滚轮缩放：透视相机通过改变视野角实现「拉近拉远」
    const onWheel = (event: WheelEvent) => {
      stopAnchor()
      event.preventDefault()
      const next = THREE.MathUtils.clamp(camera.fov + event.deltaY * 0.03, MIN_FOV, MAX_FOV)
      camera.fov = next
      camera.updateProjectionMatrix()
      dirtyRef.current = true
      setZoomLabel(Math.round((DEFAULT_FOV / next) * 100))
      setHintVisible(false)
      emitView()
    }

    const onDoubleClick = () => {
      void toggleFullscreen()
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerup', endDrag)
    renderer.domElement.addEventListener('pointercancel', endDrag)
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false })
    renderer.domElement.addEventListener('dblclick', onDoubleClick)

    let frameId = 0
    // 按需渲染：自动旋转或交互时才重绘；页面隐藏时完全跳过，
    // 静止状态 rAF 只做一次布尔检查，不再持续占用 GPU。
    let previousTime = performance.now()
    const renderFrame = (now = performance.now()) => {
      const elapsed = Math.max(0, Math.min(50, now - previousTime))
      previousTime = now
      frameId = requestAnimationFrame(renderFrame)
      if (document.hidden) return
      if (!projectionRef.current && autoRotateRef.current && !anchorFrame.current && !dragRef.current.active) {
        yawRef.current += 0.000066 * elapsed
        dirtyRef.current = true
      }
      if (!dirtyRef.current) return
      dirtyRef.current = false
      camera.rotation.y = yawRef.current
      camera.rotation.x = pitchRef.current
      if (projectionRef.current) applyWallProjection(camera, projectionRef.current, yawRef.current)
      renderer.render(scene, camera)
    }
    renderFrame()

    const observer = new ResizeObserver(measure)
    observer.observe(container)
    window.addEventListener('resize', measure)

    const onVisibilityChange = () => {
      if (!document.hidden) dirtyRef.current = true
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFullscreenChange)

    return () => {
      disposed = true
      cancelAnimationFrame(frameId)
      observer.disconnect()
      window.removeEventListener('resize', measure)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerup', endDrag)
      renderer.domElement.removeEventListener('pointercancel', endDrag)
      renderer.domElement.removeEventListener('wheel', onWheel)
      renderer.domElement.removeEventListener('dblclick', onDoubleClick)
      texture?.dispose()
      geometry.dispose()
      material.dispose()
      renderer.dispose()
      // 主动释放 WebGL 上下文，避免反复进出页面累积上下文触发浏览器上限。
      renderer.forceContextLoss?.()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
      cameraRef.current = null
    }
  }, [mode, objectUrl, src, toggleFullscreen, stopAnchor])

  // 锚点切换：yaw/pitch/fov 用 700ms ease-out 过渡，避免瞬移造成眩晕。
  useEffect(() => {
    if (mode !== 'pano' || !initialView) return
    const camera = cameraRef.current
    if (!camera) return

    const startYaw = yawRef.current
    const startPitch = pitchRef.current
    const startFov = camera.fov
    let deltaYaw = (initialView.yaw - startYaw) % (Math.PI * 2)
    if (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
    if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
    const deltaPitch = initialView.pitch - startPitch
    const deltaFov = initialView.fov - startFov
    if (
      Math.abs(deltaYaw) < 0.001 &&
      Math.abs(deltaPitch) < 0.001 &&
      Math.abs(deltaFov) < 0.01
    ) {
      return
    }

    const duration = reducedMotion ? 0 : 700
    const startedAt = performance.now()

    const apply = (eased: number) => {
      yawRef.current = startYaw + deltaYaw * eased
      pitchRef.current = THREE.MathUtils.clamp(
        startPitch + deltaPitch * eased,
        -PITCH_LIMIT,
        PITCH_LIMIT,
      )
      camera.fov = THREE.MathUtils.clamp(startFov + deltaFov * eased, MIN_FOV, MAX_FOV)
      camera.updateProjectionMatrix()
      dirtyRef.current = true
    }

    if (duration === 0) {
      apply(1)
      setZoomLabel(Math.round((DEFAULT_FOV / camera.fov) * 100))
      return
    }

    const tick = () => {
      const t = Math.min(1, (performance.now() - startedAt) / duration)
      apply(1 - Math.pow(1 - t, 3))
      if (t < 1) {
        anchorFrame.current = requestAnimationFrame(tick)
      } else {
        anchorFrame.current = 0
        setZoomLabel(Math.round((DEFAULT_FOV / camera.fov) * 100))
      }
    }
    anchorFrame.current = requestAnimationFrame(tick)
    return stopAnchor
  }, [stopAnchor, mode, objectUrl, initialView?.yaw, initialView?.pitch, initialView?.fov, reducedMotion])

  // 图片取不到：给出原因 + 重试入口，而不是一块没有任何操作余地的黑屏
  if (mode === 'error') {
    return (
      <div
        className={cn(
          'relative isolate flex flex-col items-center justify-center gap-3 overflow-hidden bg-ink-950 px-6 text-center',
          className,
        )}
      >
        <div className="flex size-11 items-center justify-center rounded-full bg-white/10">
          <WifiOff className="size-5 text-white/70" />
        </div>
        <div className="max-w-md space-y-1.5">
          <p className="text-[13px] font-medium text-white/90">{errorTitle || '全景图加载失败'}</p>
          {errorDetail && (
            <p className="text-[11px] leading-5 text-white/55">{errorDetail}</p>
          )}
        </div>
        <button
          type="button"
          onClick={retry}
          className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-[11px] text-white/85 transition hover:bg-white/20"
        >
          <RefreshCw className="size-3.5" />
          重试
        </button>
      </div>
    )
  }

  if (mode === 'flat') {
    if (projection) {
      return <p role="status" className="grid h-full place-items-center bg-ink-950 p-4 text-center text-label text-white/80">此场景的预览图缺少可投影的 360° 全景，请选择其他场景。</p>
    }
    return (
      <div className={cn('relative isolate overflow-hidden bg-ink-950', className)}>
        <img src={objectUrl || src} alt={alt} className="h-full w-full object-contain" />
        {note && (
          <div className="absolute inset-x-0 bottom-0 flex items-start gap-2 bg-gradient-to-t from-ink-950/95 to-transparent px-4 pb-4 pt-10 text-[11px] leading-5 text-white/85">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{note}</span>
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative isolate select-none overflow-hidden bg-ink-950',
        isFullscreen && 'h-screen w-screen',
        projection && 'pointer-events-none',
        className,
      )}
    >
      {pending && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-ink-950 text-white/70">
          <Loader2 className="size-6 animate-spin" />
          <p className="text-[12px]">正在装载 360° 全景…</p>
        </div>
      )}

      {!pending && !projection && !hideControls && (
        <>
          {hintVisible && (
            <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-1.5 rounded-full bg-ink-950/60 px-3 py-1.5 text-[11px] text-white/85 backdrop-blur-sm">
              <Move3d className="size-3.5" />
              拖动查看四周 · 滚轮缩放 · 双击全屏
            </div>
          )}

          <div className="absolute bottom-4 right-4 z-10 flex items-center gap-1.5 rounded-full bg-ink-950/55 p-1 backdrop-blur-sm">
            <button
              type="button"
              onClick={resetView}
              title="重置视角"
              className="flex size-8 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15"
            >
              <RotateCcw className="size-4" />
            </button>
            <button
              type="button"
              onClick={toggleAutoRotate}
              title={autoRotate ? '暂停自动旋转' : '开始自动旋转'}
              className="flex size-8 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15"
            >
              {autoRotate ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <span className="px-1 text-[10px] tabular-nums text-white/60">{zoomLabel}%</span>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              title={isFullscreen ? '退出全屏' : '全屏查看'}
              className="flex size-8 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15"
            >
              {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          </div>

          <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex items-center gap-1.5">
            <div className="rounded-full bg-ink-950/55 px-2.5 py-1 text-[10px] tracking-wide text-white/70 backdrop-blur-sm">
              360° 全景 · 可拖动 / 可缩放
            </div>
            {fromCache && (
              <div
                className="rounded-full bg-amber-400/20 px-2.5 py-1 text-[10px] text-amber-100 backdrop-blur-sm"
                title="生成服务当前不可达，显示的是本地缓存的画面"
              >
                离线缓存画面
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
