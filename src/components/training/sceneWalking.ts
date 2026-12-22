import type { PerspectiveCamera } from 'three'

const walkingKeys = new Set(['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'])

export function enableSceneWalking(
  control: HTMLElement,
  camera: PerspectiveCamera,
  speed: number,
  canMove: () => boolean,
  onMoveStart: () => void,
  render: () => void,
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
    const forward = Number(held.has('arrowup') || held.has('w')) - Number(held.has('arrowdown') || held.has('s'))
    const right = Number(held.has('arrowright') || held.has('d')) - Number(held.has('arrowleft') || held.has('a'))
    const elapsed = Math.max(0, Math.min((now - lastTime) / 1000, 0.05))
    lastTime = now

    if (forward || right) {
      const distance = speed * elapsed / Math.hypot(forward, right)
      const yaw = camera.rotation.y
      camera.position.x += (right * Math.cos(yaw) - forward * Math.sin(yaw)) * distance
      camera.position.z -= (forward * Math.cos(yaw) + right * Math.sin(yaw)) * distance
      render()
    }
    frame = requestAnimationFrame(move)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase()
    if (!walkingKeys.has(key) || event.ctrlKey || event.altKey || event.metaKey || !canMove()) return
    event.preventDefault()
    held.add(key)
    if (frame) return
    onMoveStart()
    lastTime = performance.now()
    frame = requestAnimationFrame(move)
  }

  const onKeyUp = (event: KeyboardEvent) => {
    if (held.delete(event.key.toLowerCase()) && !held.size) stop()
  }

  control.addEventListener('keydown', onKeyDown)
  control.addEventListener('keyup', onKeyUp)
  control.addEventListener('blur', stop)
  window.addEventListener('blur', stop)
  document.addEventListener('visibilitychange', stop)

  return {
    stop,
    dispose() {
      stop()
      control.removeEventListener('keydown', onKeyDown)
      control.removeEventListener('keyup', onKeyUp)
      control.removeEventListener('blur', stop)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    },
  }
}
