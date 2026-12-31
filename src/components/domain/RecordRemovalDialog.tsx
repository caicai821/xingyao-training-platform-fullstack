import { useRef } from 'react'
import { ConfirmDialog } from '@/components/ui'
import { useToast } from '@/context/ToastContext'
import { errorMessage, useAsyncAction } from '@/hooks/useAsyncAction'

export function RecordRemovalDialog<T extends { id: string; name: string }>({
  record,
  title,
  description,
  confirmLabel,
  successTitle,
  onRemove,
  onClose,
  onRemoved,
  tone = 'danger',
}: {
  record: T | null
  title: string
  description: (name: string) => string
  confirmLabel: string
  successTitle: string
  onRemove: (id: string) => Promise<unknown>
  onClose: () => void
  onRemoved?: () => void
  tone?: 'primary' | 'danger'
}) {
  const { toast } = useToast()
  const { pending, run } = useAsyncAction()
  const running = useRef(false)

  const confirm = async () => {
    if (!record || running.current) return
    running.current = true
    try {
      await run(async () => {
        await onRemove(record.id)
        onClose()
        onRemoved?.()
        toast({ title: successTitle })
      })
    } catch (cause) {
      toast({ tone: 'error', title: `${confirmLabel}失败`, description: errorMessage(cause) })
    } finally {
      running.current = false
    }
  }

  return (
    <ConfirmDialog
      open={Boolean(record)}
      title={title}
      description={record ? description(record.name) : undefined}
      confirmLabel={confirmLabel}
      tone={tone}
      loading={pending}
      onConfirm={() => void confirm()}
      onClose={() => { if (!running.current) onClose() }}
    />
  )
}
