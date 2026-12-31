import { useRef, useState } from 'react'
import { Archive, Trash2 } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { useToast } from '@/context/ToastContext'
import { errorMessage } from '@/hooks/useAsyncAction'

export interface BulkRemovalItem {
  id: string
  name: string
  detail?: string
}

export function BulkRemoval({
  items,
  action,
  subject,
  description,
  onRemove,
  onFinished,
}: {
  items: BulkRemovalItem[]
  action: '归档' | '永久删除'
  subject: string
  description?: string
  onRemove: (id: string) => Promise<unknown>
  onFinished: () => Promise<unknown> | void
}) {
  const label = '批量' + action + subject
  const [review, setReview] = useState(false)
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [processed, setProcessed] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pending, setPending] = useState(false)
  const running = useRef(false)
  const available = items.filter(({ id }) => !processed.includes(id))
  const target = available.filter(({ id }) => selected.includes(id))

  const execute = async () => {
    if (running.current || !target.length) return
    running.current = true
    setPending(true)
    try {
      const nextErrors: Record<string, string> = {}
      const done: string[] = []
      for (const { id } of target) {
        try {
          await onRemove(id)
          done.push(id)
        } catch (cause) {
          nextErrors[id] = errorMessage(cause)
        }
      }
      const failed = Object.keys(nextErrors)
      setReview(false)
      setErrors(nextErrors)
      setProcessed((previous) => [...previous, ...done])
      setSelected(failed)
      if (done.length) {
        try {
          await onFinished()
        } catch {
          toast({
            tone: 'error',
            title: '列表刷新失败',
            description: '操作成功的记录可以在刷新页面后核对。',
          })
        }
      }
      if (!failed.length) setOpen(false)
      toast({
        title: `已${action} ${done.length} 条${failed.length ? `，${failed.length} 条失败` : ''}`,
        tone: failed.length ? 'error' : 'success',
      })
    } finally {
      running.current = false
      setPending(false)
    }
  }

  return (
    <>
      <Button
        variant="outline"
        icon={action === '归档' ? <Archive /> : <Trash2 />}
        disabled={!items.length}
        onClick={() => {
          setReview(false)
          setSelected([])
          setErrors({})
          setProcessed([])
          setOpen(true)
        }}
      >
        {label}
      </Button>
      <Modal
        open={open}
        onClose={() => { if (!running.current) setOpen(false) }}
        title={label}
        description={description}
        footer={(
          <>
            <Button variant="outline" disabled={pending} onClick={() => review ? setReview(false) : setOpen(false)}>
              {review ? '返回选择' : '取消'}
            </Button>
            <Button
              variant={review ? 'danger' : 'primary'}
              disabled={!target.length}
              loading={pending}
              onClick={() => action === '永久删除' && !review ? setReview(true) : void execute()}
            >
              {action === '永久删除' && !review ? '核对删除范围' : action} {target.length} 条{subject}
            </Button>
          </>
        )}
      >
        {review ? (
          <p role="alert" className="mb-3 font-medium text-danger-600">以下 {target.length} 条{subject}将永久删除，无法恢复</p>
        ) : <div className="flex items-center justify-between gap-3 border-b border-line pb-3 text-label">
          <span>当前筛选下有 {available.length} 条可选</span>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || !available.length}
            onClick={() => {
              setSelected(target.length === available.length ? [] : available.map(({ id }) => id))
            }}
          >
            {target.length === available.length && available.length > 0 ? '取消全选' : '全选所有页'}
          </Button>
        </div>}
        <ul className="max-h-[45vh] divide-y divide-line overflow-auto">
          {(review ? target : available).map(({ id, name, detail }) => (
            <li key={id}>
              <label className="flex cursor-pointer items-start gap-3 px-1 py-2.5">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-brand-600"
                  checked={selected.includes(id)}
                  disabled={pending || review}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setSelected((previous) =>
                      checked ? [...previous, id] : previous.filter((item) => item !== id),
                    )
                  }}
                />
                <span className="min-w-0 text-label">
                  <span className="block break-words font-medium text-ink-800">{name}</span>
                  {detail && <span className="block text-caption text-ink-500">{detail}</span>}
                  {errors[id] && <span className="block text-caption text-danger-600">{errors[id]}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  )
}
