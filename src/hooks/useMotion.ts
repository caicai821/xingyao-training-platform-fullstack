import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

// CSS 与 Web Animations 读取同一套节奏。只在首次使用时读取一次根样式。
let timing: { quick: number; enter: number; panel: number; exit: number; ease: string } | undefined
export function motionTiming() {
  if (!timing) {
    const root = getComputedStyle(document.documentElement)
    const token = (name: string) => root.getPropertyValue('--motion-' + name).trim()
    // 生产构建可把 200ms 压缩成 .2s，原生动画接口只接受毫秒。
    const milliseconds = (name: string) => {
      const value = token(name)
      return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)
    }
    timing = {
      quick: milliseconds('quick'),
      enter: milliseconds('enter'),
      panel: milliseconds('panel'),
      exit: milliseconds('exit'),
      ease: token('ease'),
    }
  }
  return timing
}

const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
const subscribe = (notify: () => void) => {
  preference.addEventListener('change', notify)
  return () => preference.removeEventListener('change', notify)
}
export const motionReduced = () => preference.matches
export const useReducedMotion = () => useSyncExternalStore(subscribe, motionReduced)

// 原生动画在系统偏好改变时也要立即归位。只跟踪正在播放的动画。
const running = new Set<Animation>()
preference.addEventListener('change', () => {
  if (motionReduced()) running.forEach(animation => animation.cancel())
})

export function playMotion(node: Element, frames: Keyframe[], duration = motionTiming().quick) {
  if (motionReduced() || !node.animate || duration <= 0) return
  const animation = node.animate(frames, { duration, easing: motionTiming().ease })
  running.add(animation)
  const remove = () => running.delete(animation)
  animation.finished.then(remove, remove)
  return animation
}

// 保持节点、焦点及滚动位置，只在内容身份改变时提示一次。
export function useContentChange<T extends HTMLElement>(identity: unknown, duration?: number) {
  const ref = useRef<T>(null)
  const previous = useRef(identity)
  const lastChange = useRef(-Infinity)
  useLayoutEffect(() => {
    const changed = previous.current !== identity
    previous.current = identity
    if (!changed || !ref.current) return
    // 连续上传进度、快速筛选直接显示最新值，避免反复闪烁。
    const now = performance.now()
    const interval = now - lastChange.current
    lastChange.current = now
    if (interval < (duration ?? motionTiming().quick)) return
    const animation = playMotion(ref.current, [{ opacity: 0.62 }, { opacity: 1 }], duration)
    return () => animation?.cancel()
  }, [identity, duration])
  return ref
}

// 退出时保留最后一次打开的内容，避免清空选择后弹层先变空、变矮。
export function usePresence<T>(value: T | null) {
  const last = useRef(value)
  const [mounted, setMounted] = useState(value !== null)
  const open = value !== null
  const reduced = useReducedMotion()
  useLayoutEffect(() => {
    if (open) last.current = value
    else if (!mounted) last.current = null
  })
  useLayoutEffect(() => {
    if (open || reduced) {
      setMounted(open)
    } else if (mounted) {
      const timer = window.setTimeout(() => setMounted(false), motionTiming().exit)
      return () => window.clearTimeout(timer)
    }
  }, [open, mounted, reduced])
  return value ?? (reduced || !mounted ? null : last.current)
}
