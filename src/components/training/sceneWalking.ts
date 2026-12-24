import type { PerspectiveCamera } from 'three'

const walkingKeys = new Set(['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'])

/**
 * 三墙同步漫游的键盘输入：焦点在主控按钮上时，用方向键 / WASD 产生前后左右位移。
 * onStep(right, forward) 由调用方换算为米并累加到投影偏移。
 */
export function enableSceneWalking(
  control: HTMLElement,
  speed: number,
  canMove: () => boolean,
  onStep: (right: number, forward: number) => void,
  onMoveStart?: () => void,
) {
  const held = new Set<string>()
  let frame = 0
  let lastTime = 0

  const stop = () => {
    held.clear()
    cancelAnimationFrame(frame)
    frame = 0
  }

  const move = (now: number) => {
    const forward =
      Number(held.has('arrowup') || held.has('w')) -
      Number(held.has('arrowdown') || held.has('s'))
    const right =
      Number(held.has('arrowright') || held.has('d')) -
      Number(held.has('arrowleft') || held.has('a'))
    const elapsed = Math.max(0, Math.min((now - lastTime) / 1000, 0.05))
    lastTime = now
    if (forward || right) {
      const distance = (speed * elapsed) / Math.hypot(forward, right)
      onStep(right * distance, forward * distance)
    }
    frame = requestAnimationFrame(move)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase()
    if (!walkingKeys.has(key) || event.ctrlKey || event.altKey || event.metaKey || !canMove()) return
    event.preventDefault()
    held.add(key)
    if (frame) return
    onMoveStart?.()
    lastTime = performance.now()
    frame = requestAnimationFrame(move)
  }

  const onKeyUp = (event: KeyboardEvent) => {
    if (held.delete(event.key.toLowerCase()) && !held.size) stop()
  }

  control.addEventListener('keydown', onKeyDown)
  control.addEventListener('keyup', onKeyUp)
  control.addEventListener('focusout', stop)
  window.addEventListener('blur', stop)
  document.addEventListener('visibilitychange', stop)

  return {
    stop,
    dispose() {
      stop()
      control.removeEventListener('keydown', onKeyDown)
      control.removeEventListener('keyup', onKeyUp)
      control.removeEventListener('focusout', stop)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    },
  }
}

/** 场景漫游（3DGS 自由行走）仍按相机朝向移动，保留原来的调用签名。 */
export function enableCameraWalking(
  control: HTMLElement,
  camera: PerspectiveCamera,
  speed: number,
  canMove: () => boolean,
  onMoveStart: () => void,
  render: () => void,
) {
  return enableSceneWalking(
    control,
    speed,
    canMove,
    (rightDistance, forwardDistance) => {
      const yaw = camera.rotation.y
      camera.position.x += rightDistance * Math.cos(yaw) - forwardDistance * Math.sin(yaw)
      camera.position.z -= forwardDistance * Math.cos(yaw) + rightDistance * Math.sin(yaw)
      render()
    },
    onMoveStart,
  )
}
