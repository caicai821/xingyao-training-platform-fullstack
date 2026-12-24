import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Users } from 'lucide-react'
import type { AbilityProfile, Learner, TrainingScript } from '@/types'
import { Avatar, SectionCard } from '@/components/ui'
import { Badge } from '@/components/ui/feedback'
import { ScriptStatusBadge } from '@/components/domain/StatusBadges'
import { isSceneOnlyScript, latestByLearner } from '@/lib/selectors'
import { relativeTime } from '@/lib/utils'

export function SecondaryPanels({
  scripts,
  learners,
  profiles,
}: {
  scripts: TrainingScript[]
  learners: Learner[]
  profiles: AbilityProfile[]
}) {
  const profileMap = useMemo(() => latestByLearner(profiles), [profiles])
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SectionCard
        title="最近训练脚本"
        icon={<FileText />}
        actions={
          <Link to="/scripts" className="text-caption font-medium text-brand-600 hover:text-brand-700">
            全部脚本
          </Link>
        }
        contentClassName="p-0"
      >
        {scripts.length === 0 ? (
          <p className="px-5 py-8 sm:px-6 text-center text-caption text-ink-400">暂无训练脚本</p>
        ) : (
          scripts.map((script) => (
            <Link
              key={script.id}
              to={`/scripts/${script.id}`}
              className="flex items-center gap-3 border-b border-line/60 px-5 py-3 sm:px-6 transition last:border-0 hover:bg-brand-50/35"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-600 ring-1 ring-accent-100/50">
                <FileText className="size-3.5" strokeWidth={1.8} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-caption font-medium text-ink-800">
                  {script.name}
                </span>
                <span className="tnum mt-0.5 block truncate text-caption text-ink-400">
                  {isSceneOnlyScript(script) ? (script.source === 'profile' ? '按能力画像生成' : '按训练目标生成') : `v${script.version} · ${script.steps.length} 个步骤`} · {relativeTime(script.updatedAt)}
                </span>
              </span>
              <ScriptStatusBadge status={script.status} />
            </Link>
          ))
        )}
      </SectionCard>

      <SectionCard
        title="最近学员"
        icon={<Users />}
        actions={
          <Link to="/learners" className="text-caption font-medium text-brand-600 hover:text-brand-700">
            全部
          </Link>
        }
        contentClassName="p-0"
      >
        {learners.length === 0 ? (
          <p className="px-5 py-8 sm:px-6 text-center text-caption text-ink-400">暂无学员档案</p>
        ) : (
          learners.map((learner) => {
            const profile = profileMap.get(learner.id)
            return (
              <Link
                key={learner.id}
                to={`/learners/${learner.id}`}
                className="flex items-center gap-3 border-b border-line/60 px-5 py-3 sm:px-6 transition last:border-0 hover:bg-brand-50/35"
              >
                <Avatar name={learner.name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-caption font-medium text-ink-800">
                    {learner.name}
                  </span>
                  <span className="mt-0.5 block truncate text-caption text-ink-400">
                    {learner.currentGoalText || '尚未设置训练目标'}
                  </span>
                </span>
                {profile ? (
                  <Badge tone={profile.status === 'confirmed' ? 'success' : 'warning'}>
                    {profile.status === 'confirmed' ? '画像已确认' : '画像待确认'}
                  </Badge>
                ) : (
                  <Badge tone="neutral" className="border-dashed">
                    待建立画像
                  </Badge>
                )}
              </Link>
            )
          })
        )}
      </SectionCard>
    </div>
  )
}
