import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ChevronDown,
  ExternalLink,
  Grid3x3,
  Keyboard,
  RotateCcw,
  X,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { PageHeader } from '@/components/layout/PageHeader'
import { Alert, Badge, Button, Card, Field, Input, Select } from '@/components/ui'
import { ProjectionView, type ProjectionLoadState } from '@/components/scenes/ProjectionView'
import {
  getProjectionSource,
  libraryProjectionSource,
  projectionChannel,
  type ProjectionSource,
} from '@/components/scenes/sceneProjection'
import {
  defaultOffset,
  defaultRoom,
  projectionWalls,
  validProjectionRoom,
  type ProjectionOffset,
  type ProjectionRoom,
} from '@/components/scenes/projectionRoom'
import { enableSceneWalking } from '@/components/training/sceneWalking'
import { errorMessage } from '@/hooks/useAsyncAction'

interface ProjectionState {
  source?: ProjectionSource
  room: ProjectionRoom
  testPattern: boolean
  showBoundaries: boolean
  offset?: ProjectionOffset
}

const roomKey = 'xingyao_projection_room'
const presetKey = 'xingyao_projection_room_presets'

const fieldSpecs = [
  { name: 'width', label: '前墙的画面宽度' },
  { name: 'depth', label: '左墙和右墙的画面宽度' },
  { name: 'height', label: '三面墙的画面高度' },
  { name: 'eyeFromLeft', label: '观看点到左墙的距离' },
  { name: 'eyeFromFront', label: '观看点到前墙的距离' },
  { name: 'eyeFromBottom', label: '眼睛到画面底边的高度' },
] as const

function RoomForm({ room, onSave }: { room: ProjectionRoom; onSave: (room: ProjectionRoom) => void }) {
  const [message, setMessage] = useState('')
  const [invalid, setInvalid] = useState(false)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const next = Object.fromEntries(
          fieldSpecs.map(({ name }) => [name, Number(data.get(name))]),
        ) as unknown as ProjectionRoom
        if (validProjectionRoom(next)) {
          onSave(next)
          setInvalid(false)
          setMessage('已应用现场尺寸')
        } else {
          setInvalid(true)
          setMessage('请填写有效尺寸，观看点的地面位置须位于投影区域内。')
        }
      }}
      className="space-y-3 border-t border-line pt-3"
    >
      <p className="text-caption leading-5 text-ink-600">
        从主要观看位置测量，单位为米。三路画面的底边和顶边分别保持同高。眼睛低于画面底边时，高度填负数。
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fieldSpecs.map(({ name, label }) => (
          <Field key={name} label={label}>
            <Input
              name={name}
              type="number"
              min={name === 'eyeFromBottom' ? undefined : 0.01}
              step="any"
              required
              defaultValue={room[name]}
            />
          </Field>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm">应用尺寸</Button>
        {message && (
          <p
            role={invalid ? 'alert' : 'status'}
            className={invalid ? 'text-caption text-danger-600' : 'text-caption text-ink-600'}
          >
            {message}
          </p>
        )}
      </div>
    </form>
  )
}

function SyncWalkingPanel({
  onStep,
  onReset,
}: {
  onStep: (right: number, forward: number) => void
  onReset: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!ref.current) return
    const control = enableSceneWalking(ref.current, 0.9, () => true, onStep)
    return () => control.dispose()
  }, [onStep])
  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <h2 className="text-label font-semibold text-ink-800">三墙同步漫游</h2>
        <p className="mt-1 text-caption leading-5 text-ink-600">
          在主控页启用键盘后，用 W/A/S/D 或方向键前后左右移动。三面墙会一起更新，观看方向固定。
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <div ref={ref}>
          <Button
            variant={active ? 'secondary' : 'primary'}
            icon={<Keyboard />}
            onFocus={() => setActive(true)}
            onBlur={() => setActive(false)}
            onClick={(event) => event.currentTarget.focus()}
          >
            {active ? '键盘已启用' : '启用键盘控制'}
          </Button>
        </div>
        <Button variant="outline" icon={<RotateCcw />} onClick={onReset}>回到起点</Button>
      </div>
    </Card>
  )
}

function readPresets(): Array<{ name: string; room: ProjectionRoom }> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(presetKey) ?? '[]')
    if (Array.isArray(saved)) {
      return saved.filter(
        (item): item is { name: string; room: ProjectionRoom } =>
          Boolean(item) && typeof item.name === 'string' && Boolean(item.name.trim()) && validProjectionRoom(item.room),
      )
    }
  } catch { /* 浏览器存储不可用 */ }
  return []
}

function readRoom(): ProjectionRoom {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(roomKey) ?? 'null')
    if (validProjectionRoom(saved)) return saved
  } catch { /* 使用默认尺寸 */ }
  return defaultRoom
}

export default function SceneProjectionPage() {
  const [params, setParams] = useSearchParams()
  const { assets, tasks, services, loading, error } = useAppData()
  const [selection, setSelection] = useState<{ id: string; source?: ProjectionSource; error?: string }>()
  const [session] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (part) => part.toString(16).padStart(2, '0')).join(''),
  )
  const [room, setRoom] = useState(readRoom)
  const [presets, setPresets] = useState(readPresets)
  const [presetName, setPresetName] = useState('')
  const [selectedPreset, setSelectedPreset] = useState('')
  const [presetMessage, setPresetMessage] = useState('')
  const [formKey, setFormKey] = useState(0)
  const [testPattern, setTestPattern] = useState(false)
  const [showBoundaries, setShowBoundaries] = useState(false)
  const [opened, setOpened] = useState<Array<typeof projectionWalls[number]['id']>>([])
  const [popupError, setPopupError] = useState('')
  const [outputStatus, setOutputStatus] = useState<
    Partial<Record<typeof projectionWalls[number]['id'], { media: ProjectionLoadState; fullscreen: boolean }>>
  >({})
  const [walking, setWalking] = useState<{ url: string; offset: ProjectionOffset }>()

  const windows = useRef<Partial<Record<typeof projectionWalls[number]['id'], Window>>>({})
  const channel = useRef<BroadcastChannel | null>(null)

  const selectionId = params.get('selection')
  const taskParam = params.get('task')
  const tasksById = useMemo(() => new Map(tasks.map((item) => [item.id, item])), [tasks])
  const task = taskParam ? tasksById.get(taskParam) : undefined
  const assetId = params.get('asset') ?? task?.assetId
  const asset = assets.find((item) => item.id === assetId)
  const activeSelection = selection?.id === selectionId ? selection : undefined
  const linkedTask = task ?? (asset && tasksById.get(asset.taskId))
  const fixedSource = useMemo(
    () => (selectionId ? activeSelection?.source : getProjectionSource(asset, linkedTask)),
    [selectionId, activeSelection?.source, asset, linkedTask],
  )
  const walkSource = useMemo(
    () => (selectionId ? activeSelection?.source : getProjectionSource(asset, linkedTask, 'walk')),
    [selectionId, activeSelection?.source, asset, linkedTask],
  )
  const walkMode = params.get('mode') === 'walk'
  const walkingActive = walkMode && Boolean(walkSource)
  const source = walkingActive ? walkSource : fixedSource
  const sourceUrl = walkSource?.url ?? ''
  const offset = walkingActive
    ? walking?.url === sourceUrl ? walking.offset : defaultOffset
    : undefined

  const handleStep = useCallback((right: number, forward: number) => {
    setWalking((previous) => {
      const base = previous?.url === sourceUrl ? previous.offset : defaultOffset
      return {
        url: sourceUrl,
        offset: { right: base.right + right, forward: base.forward + forward },
      }
    })
  }, [sourceUrl])

  const state = useMemo<ProjectionState>(
    () => ({ source, room, testPattern, showBoundaries, offset }),
    [source, room, testPattern, showBoundaries, offset],
  )
  const latestState = useRef(state)

  useEffect(() => {
    if (!selectionId) return
    const controller = new AbortController()
    void services.assets.getSelection(selectionId, controller.signal).then(({ scene }) => {
      if (!controller.signal.aborted) {
        setSelection({ id: selectionId, source: libraryProjectionSource(scene) })
      }
    }).catch((cause) => {
      if (!controller.signal.aborted) {
        setSelection({ id: selectionId, error: errorMessage(cause) })
      }
    })
    return () => controller.abort()
  }, [selectionId, services])

  useEffect(() => {
    const connection = projectionChannel(session)
    channel.current = connection
    connection.onmessage = ({ data }) => {
      if (data?.type === 'request') {
        connection.postMessage({ type: 'state', state: latestState.current })
      }
      if (data?.type === 'output-status') {
        const wall = data.wall as typeof projectionWalls[number]['id']
        const output = windows.current[wall]
        if (!output || output.closed) return
        const status = data.status as { media: ProjectionLoadState; fullscreen: boolean }
        setOutputStatus((previous) => {
          const current = previous[wall]
          return current?.media === status.media && current.fullscreen === status.fullscreen
            ? previous
            : { ...previous, [wall]: status }
        })
      }
    }
    const close = () => Object.values(windows.current).forEach((output) => output.close())
    window.addEventListener('pagehide', close)
    const timer = window.setInterval(() => {
      const walls = projectionWalls
        .filter(({ id }) => windows.current[id] && !windows.current[id]?.closed)
        .map(({ id }) => id)
      setOpened((previous) =>
        previous.length === walls.length && previous.every((id) => walls.includes(id)) ? previous : walls,
      )
    }, 500)
    return () => {
      window.removeEventListener('pagehide', close)
      clearInterval(timer)
      close()
      connection.close()
      channel.current = null
    }
  }, [session])

  useEffect(() => {
    latestState.current = state
    channel.current?.postMessage({ type: 'state', state })
  }, [state])

  const openOutput = (wall: typeof projectionWalls[number]['id']) => {
    const existing = windows.current[wall]
    if (existing && !existing.closed) {
      existing.focus()
      return
    }
    const output = window.open(
      `/scenes/projection/output/${session}/${wall}`,
      `projection-${session}-${wall}`,
      'popup,width=900,height=560',
    )
    if (output) {
      windows.current[wall] = output
      setOutputStatus((previous) => ({ ...previous, [wall]: undefined }))
      setOpened((previous) => (previous.includes(wall) ? previous : [...previous, wall]))
      setPopupError('')
    } else {
      setPopupError('投影窗口未能打开。请允许本站弹出窗口，再点击对应墙面的按钮。')
    }
  }

  const applyRoom = (next: ProjectionRoom) => {
    setRoom(next)
    try {
      localStorage.setItem(roomKey, JSON.stringify(next))
    } catch { /* 浏览器存储不可用 */ }
  }

  const savePreset = () => {
    const name = presetName.trim()
    if (!name) return
    const next = [...presets.filter((item) => item.name !== name), { name, room }]
    setPresets(next)
    setPresetName(name)
    setSelectedPreset(name)
    try {
      localStorage.setItem(presetKey, JSON.stringify(next))
      setPresetMessage(`已保存场地 ${name}`)
    } catch {
      setPresetMessage('当前会话已保存。浏览器存储不可用。')
    }
  }

  const selectPreset = (name: string) => {
    const preset = presets.find((item) => item.name === name)
    if (!preset) return
    applyRoom(preset.room)
    setPresetName(name)
    setSelectedPreset(name)
    setPresetMessage(`已应用场地 ${name}`)
    setFormKey((value) => value + 1)
  }

  const available = useMemo(
    () => assets.filter((item) => getProjectionSource(item, tasksById.get(item.taskId))),
    [assets, tasksById],
  )
  const linked = Boolean(
    selectionId ||
      (taskParam && !asset) ||
      (assetId && !available.some(({ id }) => id === assetId)),
  )
  const assetSelectValue = linked ? 'linked' : asset?.id ?? ''
  const loaderActive = selectionId ? !activeSelection : loading
  const loadError = activeSelection?.error ?? error
  const noScene = !loaderActive && !source && (linked || available.length === 0)
  const widths = projectionWalls.map(({ id }) => (id === 'front' ? room.width : room.depth))
  const ratio = widths.reduce((sum, width) => sum + width, 0) / room.height
  const stageStyle = {
    gridTemplateColumns: widths.map((width) => `minmax(0, ${width}fr)`).join(' '),
    aspectRatio: ratio,
    maxWidth: `calc(${ratio} * clamp(7rem, 38dvh, 24rem))`,
  }

  return (
    <div className="mx-auto w-full max-w-page">
      <PageHeader
        title="三面墙投影"
        className="mb-3 pb-3"
        breadcrumbs={[{ label: '场景生成', to: '/scenes' }, { label: '三面墙投影' }]}
        actions={(
          <Button
            size="sm"
            variant="outline"
            icon={<X />}
            disabled={!opened.length}
            onClick={() => {
              Object.values(windows.current).forEach((output) => output.close())
              windows.current = {}
              setOpened([])
            }}
          >
            关闭全部输出
          </Button>
        )}
      />

      <Card className="mb-3 grid grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)] items-end gap-2.5 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(8.5rem,auto)_auto]">
        <Field label="投影场景" className="min-w-0">
          <Select
            value={assetSelectValue}
            disabled={loaderActive}
            onChange={(event) => {
              const value = event.currentTarget.value
              setWalking(undefined)
              setParams(
                value
                  ? { asset: value, ...(walkMode ? { mode: 'walk' } : {}) }
                  : {},
              )
            }}
          >
            <option value="">{loaderActive ? '加载场景中…' : '选择场景资产'}</option>
            {linked && (
              <option value="linked" disabled>
                {source?.name ?? (loaderActive ? '加载关联场景中…' : '关联场景不可用')}
              </option>
            )}
            {available.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </Field>
        <Field
          label="投影方式"
          hint={!loaderActive && source && !walkSource ? '此场景可做固定全景投影。' : undefined}
        >
          <Select
            value={walkingActive ? 'walk' : 'fixed'}
            disabled={loaderActive || !walkSource}
            onChange={(event) => {
              const next = new URLSearchParams(params)
              if (event.currentTarget.value === 'walk') next.set('mode', 'walk')
              else next.delete('mode')
              setWalking(undefined)
              setParams(next)
            }}
          >
            <option value="fixed">固定投影</option>
            <option value="walk">同步漫游</option>
          </Select>
        </Field>
        <div className="col-span-2 flex flex-wrap gap-2 lg:col-span-1">
          <Button
            size="sm"
            variant={testPattern ? 'secondary' : 'outline'}
            icon={<Grid3x3 />}
            aria-pressed={testPattern}
            onClick={() => setTestPattern((value) => !value)}
          >
            {testPattern ? '返回场景画面' : '显示校准画面'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-pressed={showBoundaries}
            onClick={() => setShowBoundaries((value) => !value)}
          >
            {showBoundaries ? '隐藏接缝线' : '显示接缝线'}
          </Button>
        </div>
      </Card>

      <Card className="mb-3 overflow-hidden">
        <section aria-label="三面墙预览和输出">
          <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
            {projectionWalls.map((wall) => {
              const isOpened = opened.includes(wall.id)
              const status = outputStatus[wall.id]
              return (
                <div className="min-w-0 p-1.5 sm:p-2.5" key={wall.id}>
                  <Button
                    size="sm"
                    className="w-full px-1 text-[11px] sm:px-2.5 sm:text-label [&>span]:hidden sm:[&>span]:flex"
                    variant={isOpened ? 'outline' : 'primary'}
                    icon={<ExternalLink />}
                    disabled={!source && !testPattern && !isOpened}
                    onClick={() => openOutput(wall.id)}
                  >
                    {isOpened ? `切换到${wall.label}窗口` : `打开${wall.label}输出`}
                  </Button>
                  {isOpened && (
                    <div aria-live="polite" className="mt-1.5 flex flex-wrap justify-center gap-1">
                      <Badge
                        tone={
                          status?.media === 'error'
                            ? 'danger'
                            : status?.media === 'ready'
                              ? 'success'
                              : 'neutral'
                        }
                      >
                        {status?.media === 'error'
                          ? '加载失败'
                          : status?.media === 'ready'
                            ? '画面就绪'
                            : '正在加载'}
                      </Badge>
                      <Badge tone={status?.fullscreen ? 'success' : 'neutral'}>
                        {status?.fullscreen ? '已全屏' : '窗口模式'}
                      </Badge>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <div className="flex justify-center bg-[#0b1220]">
            <div className="grid w-full" style={stageStyle}>
              {projectionWalls.map((wall) => (
                <section
                  key={wall.id}
                  data-projection-preview={wall.id}
                  aria-label={`${wall.label}预览`}
                  className="relative min-w-0 overflow-hidden"
                >
                  {opened.includes(wall.id) ? (
                    <p className="absolute inset-0 grid place-items-center px-1 text-center text-[10px] text-white/70 sm:text-caption">
                      独立窗口显示中
                    </p>
                  ) : (
                    <div className="absolute inset-0">
                      <ProjectionView
                        source={source}
                        wall={wall}
                        room={room}
                        offset={offset}
                        testPattern={testPattern}
                        showBoundaries={showBoundaries}
                        className="h-full w-full"
                      />
                    </div>
                  )}
                </section>
              ))}
            </div>
          </div>
        </section>
        {(testPattern || showBoundaries) && (
          <p className="px-3 py-2 text-caption text-ink-600">
            将三个输出窗口拖到对应投影仪并全屏。A 对齐左墙与前墙，B 对齐前墙与右墙。
          </p>
        )}
      </Card>

      {popupError && (
        <div className="mb-3">
          <Alert tone="danger" title="无法打开投影窗口" description={popupError} />
        </div>
      )}
      {loadError && (
        <div className="mb-3">
          <Alert tone="danger" title="场景数据加载失败" description={loadError} />
        </div>
      )}
      {noScene && !loadError && (
        <div className="mb-3">
          <Alert
            title="请选择可投影的场景"
            description="选择含 360° 全景或可漫游 3D 模型的场景。可先显示校准画面，确认三台投影仪的位置。"
            action={(
              <Link className="font-semibold text-brand-700 hover:underline" to="/assets">
                查看场景资产库
              </Link>
            )}
          />
        </div>
      )}
      {walkingActive && !testPattern && (
        <SyncWalkingPanel onStep={handleStep} onReset={() => setWalking(undefined)} />
      )}

      <details className="group/room mb-3 rounded-card border border-line bg-white">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-card px-3 py-2 text-label focus-visible:outline-2 focus-visible:outline-brand-500 [&::-webkit-details-marker]:hidden">
          <span className="font-semibold text-ink-800">场地尺寸与预设</span>
          <span className="text-caption text-ink-500">
            {selectedPreset && `${selectedPreset} · `}
            {room.width} × {room.depth} 米，高 {room.height} 米
          </span>
          <ChevronDown
            className="ml-auto size-4 shrink-0 text-ink-500 group-open/room:rotate-180 motion-safe:transition-transform"
            aria-hidden="true"
          />
        </summary>
        <div className="space-y-3 border-t border-line px-3 py-3 sm:px-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="场地预设" className="min-w-36 flex-1">
              <Select value={selectedPreset} onChange={(event) => selectPreset(event.target.value)}>
                <option value="">选择已保存的场地</option>
                {presets.map(({ name }) => <option key={name} value={name}>{name}</option>)}
              </Select>
            </Field>
            <Field label="场地名称" className="min-w-36 flex-1">
              <Input
                value={presetName}
                maxLength={80}
                onChange={(event) => setPresetName(event.target.value)}
              />
            </Field>
            <Button variant="outline" disabled={!presetName.trim()} onClick={savePreset}>
              保存当前尺寸
            </Button>
            {presetMessage && (
              <p role="status" className="w-full text-caption text-ink-600">{presetMessage}</p>
            )}
          </div>
          <RoomForm key={formKey} room={room} onSave={applyRoom} />
        </div>
      </details>

      {asset && (
        <Link
          className="mt-4 inline-block text-label font-semibold text-brand-700 hover:underline"
          to={`/assets/${encodeURIComponent(asset.id)}`}
        >
          返回场景详情
        </Link>
      )}
    </div>
  )
}
