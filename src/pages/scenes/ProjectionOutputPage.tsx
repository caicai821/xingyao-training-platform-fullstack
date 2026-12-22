import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button } from '@/components/ui'
import { ProjectionView, projectionChannel, type ProjectionState } from '@/components/scenes/ProjectionView'
import { projectionWalls } from '@/components/scenes/projectionRoom'

export default function ProjectionOutputPage() {
  const { session, wall: wallId } = useParams()
  const wall = projectionWalls.find(({ id }) => id === wallId)
  const [state, setState] = useState<ProjectionState>()
  const [fullscreen, setFullscreen] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!session || !wall) return
    const channel = projectionChannel(session)
    channel.onmessage = ({ data }) => {
      if (data?.type !== 'state') return
      const incoming = data.state as ProjectionState
      setState((previous) => ({
        ...incoming,
        source: JSON.stringify(previous?.source) === JSON.stringify(incoming.source)
          ? previous?.source : incoming.source,
      }))
    }
    channel.postMessage({ type: 'request' })
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      channel.close()
      document.removeEventListener('fullscreenchange', onFullscreen)
    }
  }, [session, wall])

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-black text-white">
      {state && wall ? <ProjectionView state={state} wall={wall} /> : (
        <p className="grid h-full place-items-center">请从三面墙投影控制页打开输出。</p>
      )}
      {!fullscreen && (
        <div className="absolute right-3 top-3 flex items-center gap-2">
          {error && <span role="alert" className="rounded bg-black px-2 text-white">{error}</span>}
          <Button size="sm" onClick={() => {
            void document.documentElement.requestFullscreen().catch(() => setError('请使用浏览器的全屏功能'))
          }}>全屏</Button>
        </div>
      )}
    </main>
  )
}
