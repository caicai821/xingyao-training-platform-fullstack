import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Maximize } from 'lucide-react'
import { ProjectionView, type ProjectionLoadState } from '@/components/scenes/ProjectionView'
import { projectionChannel, projectionWalls } from '@/components/scenes/sceneProjection'
import type { ProjectionOffset, ProjectionRoom } from '@/components/scenes/projectionRoom'
import type { ProjectionSource } from '@/components/scenes/sceneProjection'

interface OutputState {
  source?: ProjectionSource
  room: ProjectionRoom
  offset?: ProjectionOffset
  testPattern: boolean
  showBoundaries: boolean
}

export default function ProjectionOutputPage() {
  const { session, wall: wallId } = useParams()
  const wall = projectionWalls.find(({ id }) => id === wallId)
  const [state, setState] = useState<OutputState>()
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const [connecting, setConnecting] = useState(true)
  const [loadState, setLoadState] = useState<{ source: string; status: ProjectionLoadState }>()
  const channel = useRef<BroadcastChannel | null>(null)
  const mediaKey = useRef('')
  const sourceUrl = state?.source?.url ?? ''
  const hasState = Boolean(state)
  const onLoadState = useCallback(
    (status: ProjectionLoadState) => setLoadState({ source: sourceUrl, status }),
    [sourceUrl],
  )
  const media = state?.testPattern
    ? 'ready'
    : loadState?.source === sourceUrl
      ? loadState.status
      : 'loading'

  useEffect(() => {
    if (!session || !wall) return
    document.title = `${wall.label}投影 · 星耀童行`
    const connection = projectionChannel(session)
    channel.current = connection
    const request = () => connection.postMessage({ type: 'request' })
    const interval = window.setInterval(request, 800)
    const timeout = window.setTimeout(() => setConnecting(false), 5000)
    connection.onmessage = ({ data }) => {
      if (data?.type !== 'state') return
      const next = data.state as OutputState
      const nextKey = next.testPattern ? 'test-pattern' : next.source?.url ?? ''
      if (mediaKey.current !== nextKey) {
        mediaKey.current = nextKey
        setLoadState(undefined)
      }
      setState(next)
      clearInterval(interval)
      clearTimeout(timeout)
    }
    request()
    return () => {
      clearInterval(interval)
      clearTimeout(timeout)
      connection.close()
      channel.current = null
    }
  }, [session, wall])

  useEffect(() => {
    if (!wall || !hasState) return
    channel.current?.postMessage({
      type: 'output-status',
      wall: wall.id,
      status: { media, fullscreen },
    })
  }, [wall, hasState, sourceUrl, media, fullscreen])

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const requestFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen()
      setFullscreenError(false)
    } catch {
      setFullscreenError(true)
    }
  }

  return (
    <main
      className="fixed inset-0 bg-ink-950 text-white"
      aria-label={wall ? `${wall.label}投影` : '投影输出'}
    >
      {state && wall ? (
        <ProjectionView
          source={state.source}
          wall={wall}
          room={state.room}
          offset={state.offset}
          testPattern={state.testPattern}
          showBoundaries={state.showBoundaries}
          onLoadState={onLoadState}
          className="h-full w-full"
        />
      ) : (
        <p
          role="status"
          className="grid h-full place-items-center p-6 text-center text-white/75"
        >
          {wall && connecting
            ? '正在连接投影控制页…'
            : '请从三面墙投影控制页重新打开此窗口。'}
        </p>
      )}
      {!fullscreen && wall && (
        <div className="absolute right-4 top-4 z-30 flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={() => void requestFullscreen()}
            className="flex items-center gap-2 rounded-control bg-black/75 px-3 py-2 text-label text-white hover:bg-black focus-visible:outline-2"
          >
            <Maximize className="size-4" aria-hidden="true" />
            {wall.label}全屏
          </button>
          {fullscreenError && (
            <p role="alert" className="rounded-control bg-black/75 p-2 text-label">
              全屏请求失败，请使用浏览器或系统的全屏功能。
            </p>
          )}
        </div>
      )}
    </main>
  )
}
