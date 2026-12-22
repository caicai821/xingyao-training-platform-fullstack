import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAppData } from '@/context/AppDataContext'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, Button, Card, Field, Input, Select } from '@/components/ui'
import {
  getProjectionSource, libraryProjectionSource, projectionChannel, ProjectionView,
  type ProjectionSource, type ProjectionState,
} from '@/components/scenes/ProjectionView'
import {
  defaultRoom, projectionWalls, validProjectionRoom,
  type ProjectionOffset, type ProjectionRoom, type ProjectionWall,
} from '@/components/scenes/projectionRoom'
import { errorMessage } from '@/hooks/useAsyncAction'

const roomKey = 'xingyao_projection_room'
const presetKey = 'xingyao_projection_room_presets'
const start = { right: 0, forward: 0 }
const fields = [
  { key: 'width', label: '前墙画面宽度' },
  { key: 'depth', label: '侧墙画面宽度' },
  { key: 'height', label: '画面高度' },
  { key: 'eyeFromLeft', label: '观看点到左墙' },
  { key: 'eyeFromFront', label: '观看点到前墙' },
  { key: 'eyeFromBottom', label: '视线到画面底边' },
] as const

function readRoom() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(roomKey) ?? 'null')
    if (validProjectionRoom(saved)) return saved
  } catch { /* 使用默认尺寸 */ }
  return defaultRoom
}

function readPresets(): Array<{ name: string; room: ProjectionRoom }> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(presetKey) ?? '[]')
    if (Array.isArray(saved)) return saved.filter((item) => typeof item?.name === 'string' && validProjectionRoom(item.room))
  } catch { /* 浏览器存储不可用 */ }
  return []
}

export default function SceneProjectionPage() {
  const { assets, tasks, services, loading, error } = useAppData()
  const [params, setParams] = useSearchParams()
  const [session] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(36)).join('-'))
  const [room, setRoom] = useState(readRoom)
  const [presets, setPresets] = useState(readPresets)
  const [presetName, setPresetName] = useState('')
  const [settingsMessage, setSettingsMessage] = useState('')
  const [testPattern, setTestPattern] = useState(false)
  const [showSeams, setShowSeams] = useState(false)
  const [offset, setOffset] = useState<ProjectionOffset>(start)
  const [opened, setOpened] = useState<ProjectionWall[]>([])
  const [popupError, setPopupError] = useState('')
  const [selection, setSelection] = useState<{ id: string; source?: ProjectionSource; error?: string }>()
  const windows = useRef<Partial<Record<ProjectionWall, Window>>>({})
  const channel = useRef<BroadcastChannel | null>(null)

  const selectionId = params.get('selection')
  const task = tasks.find((item) => item.id === params.get('task'))
  const assetId = params.get('asset') ?? task?.assetId ?? ''
  const asset = assets.find((item) => item.id === assetId)
  const available = useMemo(() => assets.filter((item) => getProjectionSource(
    item, tasks.find((task) => task.id === item.taskId),
  )), [assets, tasks])
  const activeSelection = selection?.id === selectionId ? selection : undefined
  const linkedTask = task ?? tasks.find((item) => item.id === asset?.taskId)
  const fixedSource = useMemo(() => selectionId ? activeSelection?.source : getProjectionSource(asset, linkedTask),
    [activeSelection, asset, linkedTask, selectionId])
  const walkSource = useMemo(() => {
    const candidate = selectionId ? activeSelection?.source : getProjectionSource(asset, linkedTask, true)
    return candidate?.representation === 'panorama' ? undefined : candidate
  }, [activeSelection, asset, linkedTask, selectionId])
  const walking = Boolean(walkSource && (params.get('mode') === 'walk' || fixedSource?.representation !== 'panorama'))
  const source = walking ? walkSource : fixedSource
  const state = useMemo<ProjectionState>(() => ({ room, source, offset, testPattern, showSeams }),
    [room, source, offset, testPattern, showSeams])
  const latestState = useRef(state)

  useEffect(() => {
    if (!selectionId) return
    const controller = new AbortController()
    void services.assets.getSelection(selectionId, controller.signal).then(({ scene }) => {
      if (!controller.signal.aborted) setSelection({ id: selectionId, source: libraryProjectionSource(scene) })
    }).catch((cause) => {
      if (!controller.signal.aborted) setSelection({ id: selectionId, error: errorMessage(cause) })
    })
    return () => controller.abort()
  }, [selectionId, services])

  useEffect(() => {
    const connection = projectionChannel(session)
    channel.current = connection
    connection.onmessage = ({ data }) => {
      if (data?.type === 'request') connection.postMessage({ type: 'state', state: latestState.current })
    }
    const close = () => Object.values(windows.current).forEach((output) => output.close())
    const timer = window.setInterval(() => {
      const walls = projectionWalls.filter(({ id }) => windows.current[id] && !windows.current[id]?.closed).map(({ id }) => id)
      setOpened((previous) => previous.length === walls.length && previous.every((id) => walls.includes(id)) ? previous : walls)
    }, 500)
    window.addEventListener('pagehide', close)
    return () => {
      window.removeEventListener('pagehide', close)
      window.clearInterval(timer)
      close()
      connection.close()
      channel.current = null
    }
  }, [session])

  useEffect(() => {
    latestState.current = state
    channel.current?.postMessage({ type: 'state', state })
  }, [state])

  function openOutput(wall: ProjectionWall) {
    const existing = windows.current[wall]
    if (existing && !existing.closed) {
      existing.focus()
      return
    }
    const output = window.open(`/scenes/projection/output/${session}/${wall}`, `projection-${session}-${wall}`, 'popup,width=960,height=540')
    if (!output) {
      setPopupError('请允许本站打开弹出窗口，然后重试。')
      return
    }
    windows.current[wall] = output
    setOpened((previous) => [...new Set([...previous, wall])])
    setPopupError('')
  }

  function applyRoom(next: ProjectionRoom) {
    setRoom(next)
    try {
      localStorage.setItem(roomKey, JSON.stringify(next))
      setSettingsMessage('已应用场地尺寸')
    } catch {
      setSettingsMessage('已在当前会话应用场地尺寸')
    }
  }

  function savePreset() {
    const name = presetName.trim()
    if (!name) return
    const next = [...presets.filter((item) => item.name !== name), { name, room }]
    setPresets(next)
    try {
      localStorage.setItem(presetKey, JSON.stringify(next))
      setSettingsMessage(`已保存场地「${name}」`)
    } catch {
      setSettingsMessage('已在当前会话保存预设')
    }
  }

  return (
    <div className="mx-auto w-full max-w-page space-y-4">
      <PageHeader
        title="三面墙投影"
        breadcrumbs={[{ label: '场景生成', to: '/scenes' }, { label: '三面墙投影' }]}
        actions={<Button variant="outline" disabled={!opened.length} onClick={() => {
          Object.values(windows.current).forEach((output) => output.close())
          windows.current = {}
          setOpened([])
        }}>关闭全部输出</Button>}
      />
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Field label="投影场景" className="min-w-56 flex-1">
          <Select value={assetId} onChange={(event) => {
            setParams(event.target.value ? { asset: event.target.value } : {})
            setOffset(start)
          }}>
            <option value="">{source?.name ?? '选择场景资产'}</option>
            {assetId && !available.some((item) => item.id === assetId) && <option value={assetId}>{asset?.name ?? '关联场景'}</option>}
            {available.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </Field>
        {fixedSource?.representation === 'panorama' && walkSource && (
          <Field label="投影方式">
            <Select value={walking ? 'walk' : 'fixed'} onChange={(event) => {
              const next = new URLSearchParams(params)
              if (event.target.value === 'walk') next.set('mode', 'walk')
              else next.delete('mode')
              setOffset(start)
              setParams(next)
            }}>
              <option value="fixed">固定全景</option>
              <option value="walk">同步漫游</option>
            </Select>
          </Field>
        )}
        <Button variant="outline" aria-pressed={testPattern} onClick={() => setTestPattern(!testPattern)}>
          {testPattern ? '返回场景画面' : '显示校准画面'}
        </Button>
        <Button variant="outline" aria-pressed={showSeams} onClick={() => setShowSeams(!showSeams)}>
          {showSeams ? '隐藏接缝线' : '显示接缝线'}
        </Button>
      </Card>
      {(popupError || activeSelection?.error || error) && <Alert tone="warning" title="投影暂不可用" description={popupError || activeSelection?.error || error || undefined} />}
      {!source && !loading && !testPattern && <Alert title="请选择全景或 3DGS 场景" />}
      <Card className="overflow-hidden">
        <div className="grid divide-x divide-line" style={{
          gridTemplateColumns: [room.depth, room.width, room.depth].map((width) => `minmax(0,${width}fr)`).join(' '),
        }}>
          {projectionWalls.map((wall) => (
            <section key={wall.id} className="min-w-0">
              <div className="p-2">
                <Button size="sm" className="w-full" disabled={!source && !testPattern} onClick={() => openOutput(wall.id)}>
                  {opened.includes(wall.id) ? `切换到${wall.label}窗口` : `打开${wall.label}输出`}
                </Button>
              </div>
              <div className="bg-black" style={{ aspectRatio: (wall.id === 'front' ? room.width : room.depth) / room.height }}>
                {opened.includes(wall.id)
                  ? <p className="grid h-full place-items-center text-caption text-white/75">独立窗口显示中</p>
                  : <ProjectionView wall={wall} state={state} />}
              </div>
            </section>
          ))}
        </div>
        <p className="px-3 py-2 text-caption text-ink-600">将窗口移到对应投影仪并全屏。接缝 A 对齐左墙和前墙，接缝 B 对齐前墙和右墙。</p>
      </Card>
      {walking && !testPattern && (
        <Card className="flex flex-wrap items-center gap-3 p-4">
          <Button onKeyDown={(event) => {
            const key = event.key.toLowerCase()
            const right = Number(key === 'd' || key === 'arrowright') - Number(key === 'a' || key === 'arrowleft')
            const forward = Number(key === 'w' || key === 'arrowup') - Number(key === 's' || key === 'arrowdown')
            if (!right && !forward) return
            event.preventDefault()
            setOffset((previous) => ({ right: previous.right + right * 0.08, forward: previous.forward + forward * 0.08 }))
          }}>同步漫游 · 方向键或 W/A/S/D</Button>
          <Button variant="outline" onClick={() => setOffset(start)}>回到起点</Button>
        </Card>
      )}
      <Card className="p-4">
        <details>
          <summary className="cursor-pointer text-label font-semibold">场地尺寸与预设</summary>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Field label="场地预设">
              <Select value="" onChange={(event) => {
                const selected = presets.find((preset) => preset.name === event.target.value)
                if (selected) {
                  setPresetName(selected.name)
                  applyRoom(selected.room)
                }
              }}>
                <option value="">选择已保存的场地</option>
                {presets.map(({ name }) => <option key={name} value={name}>{name}</option>)}
              </Select>
            </Field>
            <Field label="场地名称"><Input value={presetName} maxLength={80} onChange={(event) => setPresetName(event.target.value)} /></Field>
            <Button variant="outline" disabled={!presetName.trim()} onClick={savePreset}>保存当前尺寸</Button>
          </div>
          <form key={JSON.stringify(room)} className="mt-4 space-y-3" onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const next = Object.fromEntries(fields.map(({ key }) => [key, Number(data.get(key))]))
            if (validProjectionRoom(next)) applyRoom(next)
            else setSettingsMessage('请填写有效尺寸，观看点须位于投影区域内。')
          }}>
            <div className="grid gap-3 sm:grid-cols-3">
              {fields.map(({ key, label }) => (
                <Field key={key} label={`${label}（米）`}>
                  <Input type="number" name={key} step="any" required defaultValue={room[key]} />
                </Field>
              ))}
            </div>
            <Button type="submit">应用尺寸</Button>
          </form>
          {settingsMessage && <p role="status" className="mt-2 text-caption text-ink-600">{settingsMessage}</p>}
        </details>
      </Card>
      {asset && <Link to={`/assets/${asset.id}`} className="text-label text-brand-700 hover:underline">返回场景详情</Link>}
    </div>
  )
}
