import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Box, Check, ChevronDown, ChevronUp, Search } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button, Card, EmptyState, Field, Input, Modal, Textarea } from '@/components/ui'
import { Alert, Badge } from '@/components/ui/feedback'
import { LibraryScenePreview } from '@/components/scenes/LibraryScenePreview'
import { useAppData } from '@/context/AppDataContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import { ApiError, apiResourceUrl } from '@/services/http'
import type { LibraryScene, SceneCandidate, SceneSearchGroup } from '@/types/sceneLibrary'

type SearchState =
  | { status: 'idle' | 'loading' }
  | { status: 'success'; scenes: SceneCandidate[] }
  | { status: 'error'; title: string; message: string }

const VISIBLE_OPTIONS_PER_GROUP = 12

function searchFailure(error: unknown): Extract<SearchState, { status: 'error' }> {
  if (error instanceof ApiError && error.status === 404) {
    return { status: 'error', title: '本机场景服务需要重启', message: '请重启星耀童行平台，然后重试。' }
  }
  if (error instanceof ApiError && (error.code === 'NETWORK_ERROR' || error.code === 'REQUEST_TIMEOUT')) {
    return { status: 'error', title: '暂时无法连接本机场景服务', message: '请确认本地平台服务已启动，然后重试。' }
  }
  return { status: 'error', title: '暂时无法查看场景', message: errorMessage(error) }
}

function selectionRequestId(): string {
  if (window.crypto.randomUUID) return window.crypto.randomUUID()
  const bytes = window.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export default function SceneMatchPage() {
  const { services } = useAppData()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const taskId = params.get('taskId') || undefined
  const taskPath = taskId ? `/scenes/tasks/${encodeURIComponent(taskId)}` : undefined
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [expandedGroups, setExpandedGroups] = useState<string[]>([])
  const [options, setOptions] = useState<SceneSearchGroup[] | null>(null)
  const [optionsError, setOptionsError] = useState(false)
  const [optionsRevision, setOptionsRevision] = useState(0)
  const [results, setResults] = useState<SearchState>({ status: 'idle' })
  const [description, setDescription] = useState('')
  const [preview, setPreview] = useState<LibraryScene | null>(null)
  const [previewReady, setPreviewReady] = useState(false)
  const [selectionError, setSelectionError] = useState('')
  const [saving, setSaving] = useState(false)
  const request = useRef<AbortController | null>(null)
  const pending = useRef(false)
  const requestIds = useRef(new Map<string, string>())

  const canSearch = selected.length > 0 || Boolean(query.trim())

  useEffect(() => {
    const controller = new AbortController()
    void services.assets.searchOptions(controller.signal).then((groups) => {
      if (!controller.signal.aborted) setOptions(groups)
    }).catch(() => {
      if (!controller.signal.aborted) setOptionsError(true)
    })
    return () => controller.abort()
  }, [services, optionsRevision])

  useEffect(() => () => request.current?.abort(), [services])

  function resetResults() {
    request.current?.abort()
    setSelectionError('')
    setResults({ status: 'idle' })
  }

  async function search() {
    if (!canSearch) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setSelectionError('')
    setResults({ status: 'loading' })
    try {
      const scenes = await services.assets.search({ keywords: selected, query: query.trim() }, controller.signal)
      if (!controller.signal.aborted) setResults({ status: 'success', scenes })
    } catch (error) {
      if (!controller.signal.aborted) setResults(searchFailure(error))
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void search()
  }

  async function select(scene: LibraryScene) {
    if (pending.current) return
    const note = description.trim()
    const key = JSON.stringify([scene.id, scene.version, taskId, note])
    const requestId = requestIds.current.get(key) ?? selectionRequestId()
    requestIds.current.set(key, requestId)
    pending.current = true
    setSaving(true)
    setSelectionError('')
    try {
      const selection = await services.assets.select(scene.id, { version: scene.version, requestId, sceneTaskId: taskId, description: note })
      navigate(`/scenes/match/selections/${encodeURIComponent(selection.id)}`)
    } catch (error) {
      setSelectionError(errorMessage(error))
      if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
        requestIds.current.delete(key)
        setPreview(null)
        setResults({ status: 'idle' })
      }
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return (
    <div className="w-full space-y-5">
      <PageHeader title="个性化匹配"
        breadcrumbs={[{ label: '场景生成', to: '/scenes' }, { label: '个性化匹配' }]}
        actions={taskPath && <Link className="text-label font-semibold text-brand-700 hover:underline" to={taskPath}>返回任务草稿</Link>}
      />
      <Card className="p-5">
        <form className="space-y-4" onSubmit={submit}>
          <Field label="学员适合什么样的场景？" hint="可以描述学员的训练目标、感官偏好和兴趣，也可以组合下方条件。符合条件越多的场景越靠前。">
            <Input
              maxLength={500}
              placeholder="例如：练习主动求助，光线柔和，旁边有绘本"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                resetResults()
              }}
            />
          </Field>
          {optionsError && (
            <div className="flex items-center gap-2 text-caption text-ink-600">
              暂时无法加载可选条件，仍可输入描述。
              <Button size="sm" variant="ghost" onClick={() => {
                setOptionsError(false)
                setOptionsRevision((value) => value + 1)
              }}>重新加载</Button>
            </div>
          )}
          {!options && !optionsError && <p role="status" className="text-caption text-ink-500">正在加载可选条件…</p>}
          {options?.length ? (
            <div className="divide-y divide-line border-y border-line">
              {options.map(({ title, options: items }) => {
                const expanded = expandedGroups.includes(title)
                const visible = expanded ? items : items.filter((item, index) =>
                  index < VISIBLE_OPTIONS_PER_GROUP || selected.includes(item))
                return (
                  <div key={title} role="group" aria-label={title}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
                    <h3 className="shrink-0 text-label font-medium text-ink-800 sm:w-24 sm:pt-1">{title}</h3>
                    <div className="flex flex-wrap gap-2">
                      {visible.map((keyword) => {
                        const checked = selected.includes(keyword)
                        return (
                          <Button key={keyword} size="sm" variant={checked ? 'secondary' : 'outline'} aria-pressed={checked}
                            icon={checked ? <Check /> : undefined}
                            disabled={!checked && selected.length >= 30}
                            onClick={() => {
                              setSelected((previous) => checked ? previous.filter((item) => item !== keyword) : [...previous, keyword])
                              resetResults()
                            }}>
                            {keyword}
                          </Button>
                        )
                      })}
                      {(expanded || items.length > visible.length) && (
                        <Button size="sm" variant="ghost" aria-expanded={expanded} aria-label={`${expanded ? '收起' : '展开'}${title}选项`}
                          icon={expanded ? <ChevronUp /> : <ChevronDown />}
                          onClick={() => setExpandedGroups((previous) => expanded
                            ? previous.filter((group) => group !== title) : [...previous, title])}>
                          {expanded ? '收起' : `更多 +${items.length - visible.length}`}
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" icon={<Search />} disabled={!canSearch} loading={results.status === 'loading'}>匹配场景</Button>
            {selected.length > 0 && (
              <>
                <span role="status" className="text-caption text-ink-600">
                  {selected.length >= 30 ? '已达到 30 项条件上限' : `已选 ${selected.length} 项条件`}
                </span>
                <Button size="sm" variant="ghost" onClick={() => {
                  setSelected([])
                  resetResults()
                }}>清除已选</Button>
              </>
            )}
          </div>
        </form>
      </Card>

      {(results.status !== 'idle' || selectionError) && (
        <section aria-label="匹配结果" aria-busy={results.status === 'loading'} className="min-w-0 space-y-3">
          <h2 className="text-lg font-semibold text-ink-900">匹配结果</h2>
          {selectionError && !preview && <Alert tone="danger" title={selectionError} />}
          {results.status === 'loading' && <p role="status" className="py-5 text-label text-ink-500">正在查找场景…</p>}
          {results.status === 'error' && (
            <div role="alert">
              <Alert tone="danger" title={results.title} description={results.message}
                action={<Button size="sm" variant="outline" onClick={() => void search()}>重试</Button>} />
            </div>
          )}
          {results.status === 'success' && (results.scenes.length ? (
            <div className="space-y-3">
              <p role="status" className="text-label text-ink-500">找到 {results.scenes.length} 个场景</p>
              {results.scenes.map(({ id, name, description: summary, sceneType, matchedKeywords, scene }) => (
                <Card key={id} className="overflow-hidden">
                  {scene?.thumbnailPath && (
                    <img src={apiResourceUrl(scene.thumbnailPath)} alt="" loading="lazy"
                      className="aspect-video w-full border-b border-line object-cover sm:max-h-64" />
                  )}
                  <div className="space-y-3 p-4">
                    <div>
                      <h3 className="font-semibold text-ink-900">{name}</h3>
                      {(scene?.category || sceneType) && <p className="mt-1 text-caption text-ink-500">{scene?.category || sceneType}</p>}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-label text-ink-700">{summary}</p>
                    <div className="flex flex-wrap gap-1.5" aria-label="相关条件">
                      {matchedKeywords.map((keyword) => <Badge key={keyword} tone="neutral">{keyword}</Badge>)}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {scene && (
                        <Button size="sm" variant="outline" onClick={() => {
                          setDescription('')
                          setSelectionError('')
                          setPreviewReady(false)
                          setPreview(scene)
                        }}>预览</Button>
                      )}
                      <Link className="text-label font-semibold text-brand-700 hover:underline" to={`/assets/${encodeURIComponent(id)}`}>
                        查看资产详情
                      </Link>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="p-5">
              <EmptyState icon={<Box />} title="暂无相关场景" description="可以换种说法，或试试上方其他条件。" />
            </Card>
          ))}
        </section>
      )}

      {preview && (
        <Modal open title={preview.name} size="xl" onClose={() => { if (!saving) setPreview(null) }}
          footer={<Button onClick={() => void select(preview)} disabled={!previewReady} loading={saving}>使用该场景</Button>}>
          <LibraryScenePreview scene={preview} onReady={setPreviewReady} />
          <div className="mt-4">
            <Field label="补充说明" hint="选填，随所选场景一起保存">
              <Textarea maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} />
            </Field>
          </div>
          {selectionError && <div className="mt-3"><Alert tone="danger" title={selectionError} /></div>}
        </Modal>
      )}
    </div>
  )
}
