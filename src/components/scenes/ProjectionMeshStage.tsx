import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { applySceneTransform } from '@/components/training/sceneTransform'
import { applyWallProjection, type WallProjection } from './projectionRoom'
import type { ProjectionLoadState } from './ProjectionView'
import type { ProjectionSource } from './sceneProjection'

function releaseModel(model: THREE.Object3D) {
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    for (const material of [object.material].flat()) materials.add(material)
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value)
    material.dispose()
  }
  textures.forEach((texture) => {
    texture.dispose()
    if (texture.image instanceof ImageBitmap) texture.image.close()
  })
}

async function loadModel(source: ProjectionSource, signal: AbortSignal): Promise<THREE.Object3D> {
  const response = await fetch(source.url, { credentials: 'include', signal })
  if (!response.ok) throw new Error('无法读取漫游模型')
  const buffer = await response.arrayBuffer()
  signal.throwIfAborted()
  if (source.format === 'ply') {
    const geometry = new PLYLoader().parse(buffer)
    if (!geometry.index?.count) {
      geometry.dispose()
      throw new Error('模型缺少用于漫游的表面网格')
    }
    geometry.computeVertexNormals()
    return new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: geometry.hasAttribute('color'),
        color: 'white',
        side: THREE.DoubleSide,
      }),
    )
  }
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (/^(data|blob):/i.test(url)) return url
    throw new Error('模型引用了外部文件，请使用完整的 GLB 模型')
  })
  const { scene } = await new GLTFLoader(manager).parseAsync(buffer, '')
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      for (const material of [object.material].flat()) material.side = THREE.DoubleSide
    }
  })
  return scene
}

export default function ProjectionMeshStage({
  source,
  projection,
  onLoadState,
}: {
  source: ProjectionSource
  projection: WallProjection
  onLoadState?: (state: ProjectionLoadState) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const projectionRef = useRef(projection)
  const sourceRef = useRef(source)
  const render = useRef<() => void>(() => {})
  const [state, setState] = useState<ProjectionLoadState>('loading')
  const [message, setMessage] = useState('')

  useEffect(() => {
    projectionRef.current = projection
    render.current()
  }, [projection])

  useEffect(() => {
    onLoadState?.(state)
  }, [onLoadState, state])

  useEffect(() => {
    const node = container.current
    if (!node) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
    } catch {
      setState('error')
      setMessage('此设备暂时无法开启 3D 预览')
      return
    }
    const activeSource = sourceRef.current
    const controller = new AbortController()
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0b1220)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xbac6ca, 1.6))
    const light = new THREE.DirectionalLight(0xffffff, 1.1)
    light.position.set(3, 6, 4)
    scene.add(light)
    const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1000)
    const origin = new THREE.Vector3()
    let model: THREE.Object3D | undefined
    let baseYaw = 0
    let frameId = 0
    camera.near = 1
    camera.far = 1000
    renderer.setPixelRatio(1)
    renderer.domElement.className = 'block h-full w-full'
    node.appendChild(renderer.domElement)

    const scheduleRender = () => {
      if (frameId || controller.signal.aborted) return
      frameId = requestAnimationFrame(() => {
        frameId = 0
        if (!document.hidden && model) {
          applyWallProjection(camera, projectionRef.current, baseYaw, origin)
          renderer.render(scene, camera)
        }
      })
    }
    render.current = scheduleRender
    const measure = () => {
      renderer.setSize(Math.max(1, node.clientWidth), Math.max(1, node.clientHeight), false)
      scheduleRender()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    document.addEventListener('visibilitychange', scheduleRender)
    measure()

    void loadModel(activeSource, controller.signal).then((loaded) => {
      if (controller.signal.aborted) {
        releaseModel(loaded)
        return
      }
      model = loaded
      applySceneTransform(model, activeSource.sceneRotation, activeSource.scenePivot)
      const bounds = new THREE.Box3().setFromObject(model)
      if (bounds.isEmpty()) throw new Error('模型中没有可显示的场景')
      const size = bounds.getSize(new THREE.Vector3())
      camera.far = Math.max(size.length() * 50, 1)
      if (activeSource.anchor?.position) origin.set(...activeSource.anchor.position)
      else {
        bounds.getCenter(origin)
        origin.y = bounds.min.y + size.y * 0.55
      }
      const lookAt = activeSource.anchor?.lookAt
      baseYaw = lookAt
        ? Math.atan2(origin.x - lookAt[0], origin.z - lookAt[2])
        : (activeSource.anchor?.yaw ?? 0)
      scene.add(model)
      scheduleRender()
      setState('ready')
    }).catch((cause) => {
      if (controller.signal.aborted) return
      setMessage(cause instanceof Error ? cause.message : '漫游模型加载失败')
      setState('error')
    })

    return () => {
      controller.abort()
      observer.disconnect()
      cancelAnimationFrame(frameId)
      document.removeEventListener('visibilitychange', scheduleRender)
      render.current = () => {}
      if (model) releaseModel(model)
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [])

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-950">
      <div ref={container} className="h-full w-full" />
      {state !== 'ready' && (
        <p
          role="status"
          className="absolute inset-0 grid place-items-center bg-ink-950 p-3 text-center text-label text-white/80"
        >
          {message || '正在加载漫游模型…'}
        </p>
      )}
    </div>
  )
}
