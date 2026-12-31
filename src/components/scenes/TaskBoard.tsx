import { Link } from 'react-router-dom'
import type { Learner, SceneTask, SceneTaskStatus } from '@/types'
import { AnimatedNumber, Button } from '@/components/ui'
import { ProgressBar } from '@/components/ui/feedback'
import { SourceTypeBadge, TaskStatusBadge } from '@/components/domain/StatusBadges'
import { ScenePreview } from '@/components/domain/ScenePreview'
import { cn, relativeTime } from '@/lib/utils'

const COLUMN_LIMIT = 12

const columns: {
  key: string
  label: string
  dot: string
  statuses: SceneTaskStatus[]
}[] = [
  { key: 'draft', label: '草稿', dot: 'bg-ink-300', statuses: ['draft'] },
  { key: 'queue', label: '待排队', dot: 'bg-warning-500', statuses: ['pending', 'queued'] },
  { key: 'generating', label: '处理中', dot: 'bg-brand-500', statuses: ['generating'] },
  { key: 'succeeded', label: '已完成', dot: 'bg-success-500', statuses: ['succeeded'] },
  { key: 'failed', label: '失败或取消', dot: 'bg-danger-500', statuses: ['failed', 'cancelled'] },
]

export function TaskBoard({
  rows,
  learnerMap,
  onShowList,
}: {
  rows: SceneTask[]
  learnerMap: Map<string, Learner>
  onShowList: () => void
}) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {columns.map((column) => {
        const tasks = rows.filter((task) => task.notice?.code === 'CANCEL_PENDING'
          ? column.key === 'generating'
          : column.statuses.includes(task.status))
        const visible = tasks.slice(0, COLUMN_LIMIT)
        return (
          <div
            key={column.key}
            className="flex w-[280px] shrink-0 flex-col gap-3 rounded-card border border-line bg-warm p-3 xl:w-[300px]"
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="flex items-center gap-2 text-caption font-medium text-ink-700">
                <span className={cn('size-2 rounded-full', column.dot)} aria-hidden="true" />
                {column.label}
              </span>
              <span className="tnum rounded-full bg-white px-2 py-0.5 text-[0.6875rem] font-medium text-ink-500 ring-1 ring-line">
                {tasks.length}
              </span>
            </div>

            <div className="flex min-h-[140px] flex-1 flex-col gap-2.5">
              {visible.map((task) => {
                const learner = task.learnerId ? learnerMap.get(task.learnerId) : undefined
                const active = ['pending', 'queued', 'generating'].includes(task.status)
                return (
                  <Link
                    key={task.id}
                    to={`/scenes/tasks/${task.id}`}
                    className="group block rounded-xl border border-line bg-white p-3 shadow-[0_1px_2px_rgba(24,52,93,0.03)] transition motion-safe:hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-float focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30"
                  >
                    {task.status === 'succeeded' && (
                      <ScenePreview
                        seed={task.result?.previewSeed ?? task.id}
                        sceneType={task.sceneConfig.sceneType}
                        colorKey={task.id}
                        showWatermark={false}
                        className="mb-2.5 aspect-[16/9] w-full rounded-lg"
                      />
                    )}
                    {(task.status === 'generating' || task.status === 'queued') && (
                      <div className="relative mb-2.5 aspect-[16/9] w-full overflow-hidden rounded-lg bg-ink-950 border border-cyan-900/40">
                        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-cyan-950/40 via-ink-950 to-ink-950" />
                        {task.status === 'generating' && (
                          <div className="absolute inset-x-0 animate-laser-scan">
                            <div className="h-6 w-full -mt-6 bg-gradient-to-t from-cyan-400/20 to-transparent" />
                            <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center">
                          <span className="text-[10px] font-medium text-cyan-300/80 tracking-wider">
                            {task.status === 'generating'
                              ? `3D 激光扫描中 · ${task.progress}%`
                              : '计算节点排队就绪中…'}
                          </span>
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 truncate text-caption font-medium text-ink-800 transition group-hover:text-brand-700">
                        {task.sceneName}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-caption text-ink-400">{task.code}</p>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <SourceTypeBadge sourceType={task.sourceType} />
                      <span className="min-w-0 truncate text-caption text-ink-400">
                        {learner?.name ?? '未关联学员'}
                      </span>
                    </div>

                    {active && (
                      <div className="mt-2 flex items-center gap-2">
                        <ProgressBar value={task.progress} size="sm" animated className="flex-1" />
                        <span className="tnum shrink-0 text-caption text-brand-600">
                          <AnimatedNumber value={task.progress} />%
                        </span>
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-caption text-ink-300">
                        {relativeTime(task.createdAt)}
                      </span>
                      <TaskStatusBadge task={task} />
                    </div>
                  </Link>
                )
              })}

              {tasks.length === 0 && (
                <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-line-strong px-3 py-8 text-caption text-ink-300">
                  暂无任务
                </div>
              )}

              {tasks.length > COLUMN_LIMIT && (
                <Button size="sm" variant="outline" onClick={onShowList}>
                  查看其余 {tasks.length - COLUMN_LIMIT} 个
                </Button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
