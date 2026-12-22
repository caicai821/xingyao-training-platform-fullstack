import type { PerspectiveCamera, Vector3 } from 'three'

export const projectionWalls = [
  { id: 'left', label: '左墙', leftSeam: undefined, rightSeam: 'A' },
  { id: 'front', label: '前墙', leftSeam: 'A', rightSeam: 'B' },
  { id: 'right', label: '右墙', leftSeam: 'B', rightSeam: undefined },
] as const

export type ProjectionWall = typeof projectionWalls[number]['id']
export const defaultRoom = {
  width: 4, depth: 4, height: 2.25, eyeFromLeft: 2, eyeFromFront: 2, eyeFromBottom: 1.15,
}
export type ProjectionRoom = typeof defaultRoom
export type ProjectionOffset = { right: number; forward: number }
export interface WallProjection {
  wall: ProjectionWall
  room: ProjectionRoom
  offset?: ProjectionOffset
}

export function validProjectionRoom(value: unknown): value is ProjectionRoom {
  if (!value || typeof value !== 'object') return false
  const room = value as ProjectionRoom
  return Object.keys(defaultRoom).every((key) => Number.isFinite(room[key as keyof ProjectionRoom])) &&
    room.width > room.eyeFromLeft && room.eyeFromLeft > 0 &&
    room.depth > room.eyeFromFront && room.eyeFromFront > 0 && room.height > 0
}

export function applyWallProjection(
  camera: PerspectiveCamera,
  { wall, room, offset }: WallProjection,
  baseYaw: number,
  origin?: Vector3,
) {
  const left = room.eyeFromLeft
  const right = room.width - left
  const front = room.eyeFromFront
  const back = room.depth - front
  const bounds = {
    left: { left: -back, right: front, distance: left, yaw: Math.PI / 2 },
    front: { left: -left, right, distance: front, yaw: 0 },
    right: { left: -front, right: back, distance: right, yaw: -Math.PI / 2 },
  }[wall]
  const scale = camera.near / bounds.distance
  if (origin) {
    const { right: x, forward: z } = offset ?? { right: 0, forward: 0 }
    camera.position.set(
      origin.x + x * Math.cos(baseYaw) - z * Math.sin(baseYaw),
      origin.y,
      origin.z - z * Math.cos(baseYaw) - x * Math.sin(baseYaw),
    )
  }
  camera.rotation.set(0, baseYaw + bounds.yaw, 0, 'YXZ')
  camera.projectionMatrix.makePerspective(
    bounds.left * scale, bounds.right * scale,
    (room.height - room.eyeFromBottom) * scale, -room.eyeFromBottom * scale,
    camera.near, camera.far, camera.coordinateSystem, camera.reversedDepth,
  )
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
