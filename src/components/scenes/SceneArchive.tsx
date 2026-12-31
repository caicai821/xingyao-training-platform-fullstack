import { useState } from 'react'
import { useAppData } from '@/context/AppDataContext'
import { Button, Modal } from '@/components/ui'
import { errorMessage } from '@/hooks/useAsyncAction'
import { useToast } from '@/context/ToastContext'

export function SceneArchive({ kind }: { kind: 'tasks' | 'assets' }) {
  const { services, refreshAll } = useAppData()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState('')
  const [rows, setRows] = useState<{ id: string; label: string }[]>()
  const [error, setError] = useState('')
  const load = async () => {
    setOpen(true)
    setRows(undefined)
    setError('')
    try {
      const items = await services[kind].archived()
      setRows(items.map(item => ({
        id: item.id, label: 'sceneName' in item ? item.sceneName + ' · ' + item.code : item.name,
      })))
    } catch (cause) { setError(errorMessage(cause)) }
  }
  const restore = async (id: string) => {
    setPending(id)
    try {
      await services[kind].restore(id)
      setRows(items => items?.filter(row => row.id !== id))
      await refreshAll(true)
      toast({ title: kind === 'tasks' ? '任务已恢复' : '资产与关联任务已恢复' })
    } catch (cause) {
      toast({ title: '恢复失败', description: errorMessage(cause), tone: 'error' })
    } finally { setPending('') }
  }
  return (
    <>
      <Button variant="outline" onClick={load}>已归档</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={kind === 'tasks' ? '已归档任务' : '已归档资产'}>
        {error ? <div role="alert">{error} <Button onClick={load}>重试</Button></div>
          : !rows ? <p role="status">正在读取…</p>
          : !rows.length ? <p>暂无归档记录</p>
          : rows.map(row => <div className="flex items-center justify-between gap-3 border-b border-line py-3" key={row.id}>
            <span className="min-w-0 break-words text-label">{row.label}</span>
            <Button size="sm" disabled={!!pending} loading={pending === row.id}
              onClick={() => restore(row.id)}>{kind === 'tasks' ? '恢复' : '恢复资产和任务'}</Button>
          </div>)}
      </Modal>
    </>
  )
}
