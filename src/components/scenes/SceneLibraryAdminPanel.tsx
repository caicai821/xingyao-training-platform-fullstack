import { useState } from 'react'
import { Button, Field, Input, Modal, SectionCard } from '@/components/ui'
import { Alert, Badge } from '@/components/ui/feedback'
import { useAppData } from '@/context/AppDataContext'
import { errorMessage } from '@/hooks/useAsyncAction'
import type { SceneAsset } from '@/types'
import type { SceneLibraryAdmin, SceneLibraryCriteria } from '@/types/sceneLibrary'
import { SceneCriteriaFields } from './SceneCriteriaFields'

const statusLabels = { DRAFT: '待核验', PUBLISHED: '已上架', WITHDRAWN: '已下架' } as const

export function SceneLibraryAdminPanel({ asset }: { asset: SceneAsset }) {
  const { services } = useAppData()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<SceneLibraryAdmin>()
  const [name, setName] = useState('')
  const [criteria, setCriteria] = useState<SceneLibraryCriteria>({})
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function start() {
    setOpen(true)
    setBusy(true)
    setState(undefined)
    setConfirm(false)
    setError('')
    try {
      const data = await services.assets.getLibrary(asset.id)
      setState(data)
      setName(data.metadata?.name ?? asset.name)
      setCriteria(data.metadata ?? { category: asset.sceneType || undefined })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function update(action: 'save' | 'publish' | 'withdraw') {
    if (!state || busy) return
    const metadata = {
      ...criteria,
      category: criteria.category?.trim() ?? '',
      name: name.trim(),
    }
    if (action !== 'withdraw' && (!metadata.name || !metadata.category)) {
      setError('请填写展示名称和场景类别')
      return
    }

    setBusy(true)
    setError('')
    try {
      const updated = await services.assets.updateLibrary(asset.id, action === 'withdraw'
        ? { action, expectedUpdatedAt: state.updatedAt }
        : { action, expectedUpdatedAt: state.updatedAt, metadata })
      setState(updated)
      setNotice(action === 'publish' ? '场景已上架' : action === 'withdraw' ? '场景已下架' : '核验信息已保存')
      setOpen(false)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SectionCard title="场景上架">
      {state && (
        <div className="mb-3 flex items-center gap-2">
          <Badge tone={state.status === 'PUBLISHED' ? 'success' : 'neutral'}>{statusLabels[state.status]}</Badge>
          {state.version > 0 && <span className="text-caption text-ink-500">版本 {state.version}</span>}
        </div>
      )}
      {notice && <p role="status" className="mb-3 text-caption text-ink-600">{notice}</p>}
      <Button variant="outline" onClick={() => void start()}>核验场景</Button>
      {open && (
        <Modal open title="核验场景" size="lg" onClose={() => { if (!busy) setOpen(false) }}
          footer={state && (
            <>
              {state.status === 'PUBLISHED' && (
                <Button variant="outline" disabled={busy} onClick={() => void update('withdraw')}>下架</Button>
              )}
              <Button variant="outline" disabled={busy} onClick={() => void update('save')}>保存核验信息</Button>
              <Button disabled={busy || !confirm || !criteria.interactions?.length} onClick={() => void update('publish')}>上架场景</Button>
            </>
          )}>
          {error && <div className="mb-4" role="alert"><Alert tone="danger" title={error} /></div>}
          {!state && busy && <p role="status" className="text-label text-ink-500">正在加载核验信息…</p>}
          {state && (
            <div className="space-y-4">
              <Field label="展示名称" required>
                <Input value={name} maxLength={200} onChange={(event) => setName(event.target.value)} />
              </Field>
              <SceneCriteriaFields value={criteria} onChange={setCriteria} reviewing />
              <label className="flex items-start gap-2 border-t border-line pt-4 text-label text-ink-700">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-600"
                  checked={confirm} onChange={(event) => setConfirm(event.target.checked)} />
                我已实际打开并核验场景，确认场景内容和展示名称适合共享。
              </label>
            </div>
          )}
        </Modal>
      )}
    </SectionCard>
  )
}
