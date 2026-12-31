import { RecordRemovalDialog } from './RecordRemovalDialog'
import { useAppData } from '@/context/AppDataContext'

export function AbilityProfileRemovalDialog({
  profile,
  onClose,
}: {
  profile: { id: string; name: string } | null
  onClose: () => void
}) {
  const { services, removeProfile, refreshAll } = useAppData()
  return (
    <RecordRemovalDialog
      record={profile}
      title="删除能力画像"
      description={(name) =>
        `将永久删除“${name}”的这份画像及其修订历史。学员档案、采集样本、评分和训练脚本保留。若还有更早的画像，总览会显示上一份。`}
      confirmLabel="永久删除画像"
      successTitle="能力画像已删除"
      onRemove={async (id) => {
        await services.profiles.delete(id)
        removeProfile(id)
        void refreshAll(true)
      }}
      onClose={onClose}
    />
  )
}
