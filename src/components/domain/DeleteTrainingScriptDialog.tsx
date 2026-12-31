import { useState } from 'react'
import { ConfirmDialog } from '@/components/ui'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import type { TrainingScript } from '@/types'

export function DeleteTrainingScriptDialog({ script, onClose, onDeleted }: {
  script: Pick<TrainingScript, 'id' | 'name'> | null
  onClose: () => void
  onDeleted?: () => void
}) {
  const { services, refreshAll, removeScript } = useAppData()
  const { toast } = useToast()
  const [deleting, setDeleting] = useState(false)

  const confirm = async () => {
    if (!script || deleting) return
    setDeleting(true)
    try {
      await services.scripts.delete(script.id)
      removeScript(script.id)
      onClose()
      onDeleted?.()
      toast({ title: '训练脚本已删除' })
      void refreshAll(true)
    } catch (cause) {
      toast({ tone: 'error', title: '删除失败', description: errorMessage(cause) })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <ConfirmDialog
      open={Boolean(script)}
      tone="danger"
      title="删除训练脚本"
      description={`将永久删除“${script?.name ?? ''}”及其历史版本。相关场景任务和资产会解除与该脚本的关联，继续使用相关资产开展训练前需要重新关联脚本。`}
      confirmLabel="永久删除脚本"
      onConfirm={confirm}
      onClose={() => { if (!deleting) onClose() }}
      loading={deleting}
    />
  )
}
