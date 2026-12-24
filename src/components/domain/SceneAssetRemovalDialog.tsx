import { RecordRemovalDialog } from './RecordRemovalDialog'
import { useAppData } from '@/context/AppDataContext'
import type { SceneAsset } from '@/types'

export function SceneAssetRemovalDialog({
  asset,
  onClose,
  onRemoved,
}: {
  asset: Pick<SceneAsset, 'id' | 'name'> | null
  onClose: () => void
  onRemoved?: () => void
}) {
  const { services, removeAsset, refreshAll } = useAppData()
  return (
    <RecordRemovalDialog
      record={asset ? { id: asset.id, name: asset.name } : null}
      title="删除场景资产"
      description={(name) => `“${name}”将归档，并从资产库及投影场景选择中移除。模型文件和生成任务记录保留。`}
      confirmLabel="删除场景"
      successTitle="场景资产已移除"
      onRemove={async (id) => {
        await services.assets.archive(id)
        removeAsset(id)
        void refreshAll(true)
      }}
      onClose={onClose}
      onRemoved={onRemoved}
    />
  )
}
