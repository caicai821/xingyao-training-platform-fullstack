import { useCallback, useEffect, useRef, useState } from 'react'

export function useAsyncAction() {
  const [pending, setPending] = useState(false)
  // 卸载守卫：异步动作完成时组件可能已卸载，避免对已卸载组件 setState
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    setPending(true)
    try {
      return await action()
    } finally {
      if (mountedRef.current) setPending(false)
    }
  }, [])

  return { pending, run }
}

export function errorMessage(cause: unknown, fallback = '操作未完成，请稍后重试') {
  if (cause instanceof Error && cause.message) return cause.message
  if (typeof cause === 'string' && cause) return cause
  return fallback
}
