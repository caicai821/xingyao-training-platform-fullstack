import * as THREE from 'three'

/** 按场景包的朝向修正（度）与旋转中心（米）就地变换模型。 */
export function applySceneTransform(
  target: THREE.Object3D,
  rotation?: [number, number, number],
  pivot?: [number, number, number],
) {
  if (!rotation) return
  const [rx, ry, rz] = rotation.map(THREE.MathUtils.degToRad)
  const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'))
  const center = new THREE.Vector3(...(pivot ?? [0, 0, 0]))
  const offset = center.clone().sub(center.clone().applyQuaternion(quaternion))
  target.quaternion.copy(quaternion)
  target.position.copy(offset)
  target.updateMatrixWorld(true)
}
