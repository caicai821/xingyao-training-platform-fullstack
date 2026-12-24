import type { PerspectiveCamera, Vector3 } from 'three'

export const projectionWalls = [
  { id: 'left', label: '左墙', leftSeam: undefined, rightSeam: 'A' },
  { id: 'front', label: '前墙', leftSeam: 'A', rightSeam: 'B' },
  { id: 'right', label: '右墙', leftSeam: 'B', rightSeam: undefined },
] as const

export type ProjectionWall = typeof projectionWalls[number]['id']

export const defaultOffset: ProjectionOffset = { right: 0, forward: 0 }

export const defaultRoom = {
  width: 4,
  depth: 4,
  height: 2.25,
  eyeFromLeft: 2,
  eyeFromFront: 2,
  eyeFromBottom: 1.15,
}

export type ProjectionRoom = typeof defaultRoom
export type ProjectionOffset = { right: number; forward: number }

export interface WallProjection {
  wall: ProjectionWall
  room: ProjectionRoom
  offset?: ProjectionOffset
}

function inside(value: unknown, max: unknown): boolean {
  return (
    typeof value === 'number' &&
    typeof max === 'number' &&
    Number.isFinite(max) &&
    value > 0 &&
    value < max
  )
}

export function validProjectionRoom(value: unknown): value is ProjectionRoom {
  if (!value || typeof value !== 'object') return false
  const { width, depth, height, eyeFromLeft, eyeFromFront, eyeFromBottom } =
    value as ProjectionRoom
  return (
    inside(eyeFromLeft, width) &&
    inside(eyeFromFront, depth) &&
    typeof height === 'number' &&
    Number.isFinite(height) &&
    height > 0 &&
    typeof eyeFromBottom === 'number' &&
    Number.isFinite(eyeFromBottom)
  )
}

export function applyWallProjection(
  camera: PerspectiveCamera,
  { wall, room, offset }: WallProjection,
  baseYaw: number,
  origin?: Vector3,
  scale = 1,
) {
  const left = room.eyeFromLeft
  const right = room.width - left
  const front = room.eyeFromFront
  const back = room.depth - front
  const bottom = -room.eyeFromBottom
  const top = room.height + bottom
  const bounds = {
    left: { minX: -back, maxX: front, distance: left, yaw: Math.PI / 2 },
    front: { minX: -left, maxX: right, distance: front, yaw: 0 },
    right: { minX: -front, maxX: back, distance: right, yaw: -Math.PI / 2 },
  }[wall]
  const nearScale = camera.near / bounds.distance
  if (origin) {
    const move = offset ?? defaultOffset
    const dx = (move.right * Math.cos(baseYaw) - move.forward * Math.sin(baseYaw)) * scale
    const dz = -(move.forward * Math.cos(baseYaw) + move.right * Math.sin(baseYaw)) * scale
    camera.position.set(origin.x + dx, origin.y, origin.z + dz)
  }
  camera.rotation.set(0, baseYaw + bounds.yaw, 0, 'YXZ')
  camera.projectionMatrix.makePerspective(
    bounds.minX * nearScale,
    bounds.maxX * nearScale,
    top * nearScale,
    bottom * nearScale,
    camera.near,
    camera.far,
    camera.coordinateSystem,
    camera.reversedDepth,
  )
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
