import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card } from '@/components/ui'
import { Alert, PageSkeleton } from '@/components/ui/feedback'
import { LibraryScenePreview } from '@/components/scenes/LibraryScenePreview'
import { useAppData } from '@/context/AppDataContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import type { SelectedScene } from '@/types/sceneLibrary'

export default function SceneSelectionPage() {
  const { selectionId } = useParams()
  const { services } = useAppData()
  const [result, setResult] = useState<{ id: string; selection?: SelectedScene; error?: string }>()
  const current = result?.id === selectionId ? result : undefined

  useEffect(() => {
    if (!selectionId) return
    const controller = new AbortController()
    void services.assets.getSelection(selectionId, controller.signal).then((selection) => {
      if (!controller.signal.aborted) setResult({ id: selectionId, selection })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ id: selectionId, error: errorMessage(error) })
    })
    return () => controller.abort()
  }, [selectionId, services])

  const selection = current?.selection
  const task = selection?.sceneTaskId
  const returnPath = task ? `/scenes/match?taskId=${encodeURIComponent(task)}` : '/scenes/match'

  return (
    <div className="animate-fade-up mx-auto w-full max-w-page">
      <PageHeader title={selection?.scene.name ?? '所选场景'} breadcrumbs={[
        { label: '场景生成', to: '/scenes' }, { label: '个性化匹配', to: returnPath }, { label: '所选场景' },
      ]} actions={task && <Link className="text-label font-semibold text-brand-700 hover:underline" to={`/scenes/tasks/${encodeURIComponent(task)}`}>返回任务</Link>} />
      {selection ? (
        <Card className="space-y-4 p-4">
          <LibraryScenePreview scene={selection.scene} />
          <Link className="block text-label font-semibold text-brand-700 hover:underline" to={`/scenes/projection?selection=${encodeURIComponent(selection.id)}`}>打开三墙投影</Link>
          <p className="text-caption text-ink-600">{[selection.scene.category, selection.scene.style, selection.scene.complexity].filter(Boolean).join(' · ')}</p>
          {selection.description && <p className="whitespace-pre-wrap text-label text-ink-700">{selection.description}</p>}
          <Link className="text-label font-semibold text-brand-700 hover:underline" to={returnPath}>选择其他场景</Link>
        </Card>
      ) : current?.error ? (
        <Alert tone="danger" title="无法打开此场景" description={current.error}
          action={<Link className="text-label font-semibold text-brand-700 hover:underline" to="/scenes/match">返回个性化匹配</Link>} />
      ) : <PageSkeleton />}
    </div>
  )
}
