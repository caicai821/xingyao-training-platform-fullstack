import { useState } from 'react'
import { ConfirmDialog } from '@/components/ui'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import type { SceneTask } from '@/types'

export function canArchiveSceneTask(task: SceneTask, assetInLibrary: boolean) {
  return !assetInLibrary && task.notice?.code !== 'CANCEL_PENDING' &&
    !['pending', 'queued', 'generating'].includes(task.status)
}

export function ArchiveSceneTaskDialog({
  task, onClose, onArchived,
}: {
  task: SceneTask | null
  onClose: () => void
  onArchived?: () => void
}) {
  const { services, removeTask } = useAppData()
  const { toast } = useToast()
  const [archiving, setArchiving] = useState(false)

  async function archive() {
    if (!task || archiving) return
    setArchiving(true)
    try {
      await services.tasks.archive(task.id)
      removeTask(task.id)
      toast({ title: '任务记录已归档' })
      onClose()
      onArchived?.()
    } catch (cause) {
      toast({ tone: 'error', title: '归档任务失败', description: errorMessage(cause) })
    } finally {
      setArchiving(false)
    }
  }

  return (
    <ConfirmDialog
      open={Boolean(task)}
      title="归档场景任务记录"
      description={task ? `「${task.sceneName}」将从任务列表移至已归档。` : undefined}
      confirmLabel="确认归档"
      tone="danger"
      loading={archiving}
      onConfirm={() => void archive()}
      onClose={() => { if (!archiving) onClose() }}
    />
  )
}
