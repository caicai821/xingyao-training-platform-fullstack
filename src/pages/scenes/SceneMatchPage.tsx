import { respectsExclusions } from '../../../server/src/services/sceneMatching'
import { newRequestId } from '@/lib/utils'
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

export default function SceneMatchPage() {
  const [params] = useSearchParams()
  const taskId = params.get('taskId') || undefined
  const { tasks, learners, goals, initialized } = useAppData()
  if (taskId && initialized) {
    const draft = tasks.find(item => item.id === taskId && item.status === 'draft')
    const unavailable = !draft || (draft.learnerId && !learners.some(item => item.id === draft.learnerId && item.status !== 'archived')) ||
      (draft.trainingGoalId && !goals.some(item => item.id === draft.trainingGoalId && item.status !== 'archived'))
    if (unavailable) return (
      <EmptyState icon={<Box />} title={draft ? '草稿关联的学员或目标不可用' : '任务草稿已不可用'}
        action={<Link to="/scenes/tasks"><Button variant="outline">返回任务列表</Button></Link>} />
    )
  }
  return <MatchingForm key={taskId} taskId={taskId} />
}

function MatchingForm({ taskId }: { taskId?: string }) {
  const { services, tasks, goals } = useAppData()
  const navigate = useNavigate()
  const draft = taskId ? tasks.find(item => item.id === taskId && item.status === 'draft') : undefined
  const goal = draft && goals.find(item => item.id === draft.trainingGoalId && item.learnerId === draft.learnerId && item.status !== 'archived')
  const config = draft?.sceneConfig
  const avoid = config?.avoidElements ?? []
  const [defaults] = useState(() => {
    const terms = [goal?.title ?? draft?.scenePurpose, config?.sceneType, ...(config?.sensoryPrefs ?? []), ...(config?.keyElements ?? [])]
    return [...new Set(terms.filter(Boolean))].join('，').slice(0, 500)
  })
  const taskPath = taskId ? `/scenes/tasks/${encodeURIComponent(taskId)}` : undefined
  const [query, setQuery] = useState(defaults)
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

  useEffect(() => {
    if (!defaults) return
    const timer = window.setTimeout(() => void search(), 0)
    return () => window.clearTimeout(timer)
  }, [defaults])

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
      if (!controller.signal.aborted) setResults({ status: 'success', scenes: scenes.filter(item => respectsExclusions(avoid, item.scene?.absentElements)) })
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
    const requestId = requestIds.current.get(key) ?? newRequestId()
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
    <div className="animate-fade-up w-full space-y-5">
      <PageHeader title="个性化匹配"
        breadcrumbs={[{ label: '场景生成', to: '/scenes' }, { label: '个性化匹配' }]}
        actions={taskPath && <Link className="text-label font-semibold text-brand-700 hover:underline" to={taskPath}>返回任务草稿</Link>}
      />
      <Card className="p-5">
        <form className="space-y-4" onSubmit={submit}>
          {avoid.length > 0 && <Badge tone="warning">必须已核验不含 · {avoid.join('、')}</Badge>}
          <Field label="匹配条件">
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
            {canSearch && (
              <>
                {selected.length > 0 && <span role="status" className="text-caption text-ink-600">
                  {selected.length >= 30 ? '已达到 30 项条件上限' : `已选 ${selected.length} 项条件`}
                </span>}
                <Button size="sm" variant="ghost" onClick={() => {
                  setSelected([])
                  setQuery('')
                  resetResults()
                }}>清空匹配条件</Button>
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
              <EmptyState icon={<Box />} title={avoid.length ? "暂无符合排除条件的已核验场景" : "暂无相关场景"} />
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
