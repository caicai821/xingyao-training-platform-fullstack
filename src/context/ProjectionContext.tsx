import { newRequestId } from '@/lib/utils'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { projectionChannel, projectionWalls, type ProjectionSource } from '@/components/scenes/sceneProjection'
import type { ProjectionOffset, ProjectionRoom } from '@/components/scenes/projectionRoom'
import type { ProjectionLoadState } from '@/components/scenes/ProjectionView'
import { Button } from '@/components/ui'

type Wall = typeof projectionWalls[number]['id']
type Status = { media: ProjectionLoadState; fullscreen: boolean }
export interface ProjectionState {
  source?: ProjectionSource
  room: ProjectionRoom
  testPattern: boolean
  showBoundaries: boolean
  offset?: ProjectionOffset
}

function useController() {
  const [session] = useState(() => newRequestId().replaceAll('-', ''))
  const windows = useRef<Partial<Record<Wall, Window>>>({})
  const channel = useRef<BroadcastChannel | null>(null)
  const latest = useRef<{ query: string; state: ProjectionState } | undefined>(undefined)
  const [opened, setOpened] = useState<Wall[]>([])
  const [outputStatus, setOutputStatus] = useState<Partial<Record<Wall, Status>>>({})
  const close = useCallback(() => {
    Object.values(windows.current).forEach(output => output.close())
    windows.current = {}
    latest.current = undefined
    setOpened([])
    setOutputStatus({})
  }, [])
  const publish = useCallback((query: string, state: ProjectionState) => {
    latest.current = { query, state }
    channel.current?.postMessage({ type: 'state', state })
  }, [])
  const live = opened.length > 0
  useEffect(() => {
    if (!live) return
    const connection = projectionChannel(session)
    channel.current = connection
    connection.onmessage = ({ data }) => {
      if (data?.type === 'request' && latest.current) {
        connection.postMessage({ type: 'state', state: latest.current.state })
      }
      if (data?.type === 'output-status') {
        const wall = data.wall as Wall
        const output = windows.current[wall]
        if (!output || output.closed) return
        setOutputStatus(previous => ({ ...previous, [wall]: data.status }))
      }
    }
    const timer = window.setInterval(() => {
      const walls = projectionWalls.filter(({ id }) => windows.current[id] && !windows.current[id]?.closed).map(({ id }) => id)
      setOpened(previous => previous.length === walls.length && previous.every(id => walls.includes(id)) ? previous : walls)
    }, 500)
    return () => {
      clearInterval(timer)
      connection.close()
      channel.current = null
    }
  }, [live, session])
  useEffect(() => {
    window.addEventListener('pagehide', close)
    return () => { window.removeEventListener('pagehide', close); close() }
  }, [close])
  return { session, windows, opened, setOpened, outputStatus, setOutputStatus, latest, publish, close }
}

const Context = createContext<ReturnType<typeof useController> | null>(null)
export function useProjection() {
  const value = useContext(Context)
  if (!value) throw new Error('缺少投影控制器')
  return value
}

export function ProjectionProvider({ children }: { children: ReactNode }) {
  const controller = useController()
  const { pathname } = useLocation()
  return (
    <Context.Provider value={controller}>
      {children}
      {!!controller.opened.length && !pathname.startsWith('/scenes/projection') && (
        <div className="fixed right-4 bottom-4 z-40 flex items-center gap-3 rounded-panel border border-line bg-surface px-4 py-2 text-label shadow-pop">
          <Link className="font-semibold text-brand-700" to={'/scenes/projection?' + (controller.latest.current?.query ?? '')}>
            投影中 · {controller.opened.length} 面 · 返回控制
          </Link>
          <Button size="sm" variant="outline" onClick={controller.close}>结束投影</Button>
        </div>
      )}
    </Context.Provider>
  )
}
