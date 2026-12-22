import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { applyWallProjection, type WallProjection } from './projectionRoom'
import type { ProjectionSource } from './ProjectionView'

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
  for (const texture of textures) {
    texture.dispose()
    if (texture.image instanceof ImageBitmap) texture.image.close()
  }
}

async function loadModel(source: ProjectionSource, signal: AbortSignal): Promise<THREE.Object3D> {
  const response = await fetch(source.url, { credentials: 'include', signal })
  if (!response.ok) throw new Error('无法读取投影模型')
  const buffer = await response.arrayBuffer()
  signal.throwIfAborted()
  if (source.format === 'ply') {
    const geometry = new PLYLoader().parse(buffer)
    if (!geometry.index?.count) {
      geometry.dispose()
      throw new Error('此模型缺少用于漫游的表面网格')
    }
    geometry.computeVertexNormals()
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide, vertexColors: geometry.hasAttribute('color'),
    }))
  }
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (/^(blob|data):/i.test(url)) return url
    throw new Error('请选择包含所有资源的 GLB 模型')
  })
  return (await new GLTFLoader(manager).parseAsync(buffer, '')).scene
}

export default function ProjectionMeshStage({ source, projection }: {
  source: ProjectionSource
  projection: WallProjection
}) {
  const container = useRef<HTMLDivElement>(null)
  const projectionRef = useRef(projection)
  const render = useRef<() => void>(() => {})
  const [message, setMessage] = useState('正在读取投影模型…')

  useEffect(() => {
    projectionRef.current = projection
    render.current()
  }, [projection])

  useEffect(() => {
    const node = container.current
    if (!node) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false })
    } catch {
      setMessage('此设备无法开启 3D 投影。')
      return
    }
    const controller = new AbortController()
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0b1220)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xbac6ca, 1.6))
    const light = new THREE.DirectionalLight(0xffffff, 1.1)
    light.position.set(3, 6, 4)
    scene.add(light)
    const camera = new THREE.PerspectiveCamera()
    const origin = new THREE.Vector3()
    let model: THREE.Object3D | undefined
    let baseYaw = 0
    renderer.domElement.className = 'h-full w-full'
    node.appendChild(renderer.domElement)
    const draw = () => {
      if (!model) return
      applyWallProjection(camera, projectionRef.current, baseYaw, origin)
      renderer.render(scene, camera)
    }
    render.current = draw
    const observer = new ResizeObserver(() => {
      renderer.setSize(Math.max(1, node.clientWidth), Math.max(1, node.clientHeight), false)
      draw()
    })
    observer.observe(node)
    void loadModel(source, controller.signal).then((loaded) => {
      if (controller.signal.aborted) {
        releaseModel(loaded)
        return
      }
      model = loaded
      if (source.sceneRotation) {
        const rotation = new THREE.Euler(...source.sceneRotation.map(THREE.MathUtils.degToRad) as [number, number, number], 'YXZ')
        model.quaternion.setFromEuler(rotation)
        const pivot = new THREE.Vector3(...(source.scenePivot ?? [0, 0, 0]))
        model.position.copy(pivot).sub(pivot.clone().applyQuaternion(model.quaternion))
      }
      const bounds = new THREE.Box3().setFromObject(model)
      if (bounds.isEmpty()) throw new Error('模型中没有可投影的场景')
      const size = bounds.getSize(new THREE.Vector3())
      bounds.getCenter(origin)
      origin.y = bounds.min.y + size.y * 0.55
      if (source.anchor?.position) origin.set(...source.anchor.position)
      const lookAt = source.anchor?.lookAt
      baseYaw = lookAt ? Math.atan2(origin.x - lookAt[0], origin.z - lookAt[2]) : (source.anchor?.yaw ?? 0)
      camera.near = Math.max(0.001, size.length() * 0.0001)
      camera.far = Math.max(10, size.length() * 50)
      scene.add(model)
      draw()
      setMessage('')
    }).catch((cause) => {
      if (!controller.signal.aborted) setMessage(cause instanceof Error ? cause.message : '投影模型加载失败')
    })
    return () => {
      controller.abort()
      observer.disconnect()
      render.current = () => {}
      if (model) releaseModel(model)
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [source])

  return (
    <div className="relative h-full w-full">
      <div ref={container} className="h-full w-full" />
      {message && <p role="status" className="absolute inset-0 grid place-items-center bg-black p-3 text-center text-white">{message}</p>}
    </div>
  )
}
