import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, FileText } from 'lucide-react'
import type { Learner, SceneTask, SceneTaskStatus } from '@/types'
import { Button } from '@/components/ui/Button'
import { Card, DataTable, EmptyState, TBody, TD, TH, THead, TR } from '@/components/ui'
import { TaskStatusBadge } from '@/components/domain/StatusBadges'
import { ProgressBar } from '@/components/ui/feedback'
import { cn, formatDateTime } from '@/lib/utils'

const statusDots: Record<SceneTaskStatus, string> = {
  draft: 'bg-ink-300',
  pending: 'bg-warning-500',
  queued: 'bg-brand-400',
  generating: 'bg-brand-500',
  succeeded: 'bg-success-500',
  failed: 'bg-danger-500',
}

export function RecentTasksCard({
  tasks,
  learnerMap,
}: {
  tasks: SceneTask[]
  learnerMap: Map<string, Learner>
}) {
  const navigate = useNavigate()

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-brand-50 text-brand-600 ring-1 ring-brand-100/60">
            <FileText className="size-4" strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <h2 className="text-title font-semibold text-ink-900">最近场景任务</h2>
            <p className="mt-0.5 text-caption leading-5 text-ink-400">
              查看最近创建的场景任务与生成进度。
            </p>
          </div>
        </div>
        <Link
          to="/scenes/tasks"
          className="group inline-flex items-center gap-1 text-caption font-medium text-brand-600 transition hover:text-brand-700"
        >
          全部任务
          <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" />
        </Link>
      </div>

      {tasks.length === 0 ? (
        <EmptyState
          compact
          icon={<FileText />}
          title="还没有场景任务"
          description="可以通过文本描述、图像或训练脚本创建第一个 3D 场景任务。"
          action={
            <Button size="sm" onClick={() => navigate('/scenes')}>
              前往场景生成中心
            </Button>
          }
        />
      ) : (
        <>
          <div className="md:hidden">
            {tasks.map((task) => {
              const learner = task.learnerId ? learnerMap.get(task.learnerId) : undefined
              return (
                <Link
                  key={task.id}
                  to={`/scenes/tasks/${task.id}`}
                  className="flex items-start justify-between gap-3 border-b border-line/50 px-5 py-3 transition last:border-0 hover:bg-brand-50/30 sm:px-6"
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span
                        className={cn(
                          'size-1.5 shrink-0 rounded-full ring-4 ring-white',
                          statusDots[task.status],
                        )}
                      />
                      <span className="truncate text-caption font-medium text-ink-800">
                        {task.sceneName}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-caption text-ink-400">
                      {learner?.name ?? '未关联'} · {task.sceneConfig.sceneType}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <TaskStatusBadge status={task.status} />
                    <span className="text-caption text-ink-300">
                      {formatDateTime(task.updatedAt)}
                    </span>
                  </span>
                </Link>
              )
            })}
          </div>

          <div className="hidden flex-1 md:block">
            <DataTable minWidth={620}>
              <THead>
                <TH className="w-[240px]">任务名称</TH>
                <TH>所属学员</TH>
                <TH>场景类型</TH>
                <TH>状态</TH>
                <TH className="text-right">更新时间</TH>
              </THead>
              <TBody>
                {tasks.map((task) => {
                  const learner = task.learnerId ? learnerMap.get(task.learnerId) : undefined
                  const active = ['pending', 'queued', 'generating'].includes(task.status)
                  return (
                    <TR
                      key={task.id}
                      onClick={() => navigate(`/scenes/tasks/${task.id}`)}
                      className="group"
                    >
                      <TD>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={cn(
                              'size-1.5 shrink-0 rounded-full ring-4 ring-white',
                              statusDots[task.status],
                            )}
                          />
                          <Link
                            to={`/scenes/tasks/${task.id}`}
                            onClick={(event) => event.stopPropagation()}
                            className="min-w-0 flex-1 rounded text-balance text-label font-medium text-ink-800 transition hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/20 group-hover:text-brand-700"
                          >
                            {task.sceneName}
                          </Link>
                        </div>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <span className="text-label text-ink-600">{learner?.name ?? '未关联'}</span>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <span className="text-caption text-ink-500">
                          {task.sceneConfig.sceneType}
                        </span>
                      </TD>
                      <TD>
                        <div className="flex items-center gap-2">
                          <TaskStatusBadge status={task.status} />
                          {active && (
                            <>
                              <ProgressBar
                                value={task.progress}
                                size="sm"
                                animated
                                className="w-12"
                              />
                              <span className="tnum text-caption text-brand-600">
                                {task.progress}%
                              </span>
                            </>
                          )}
                        </div>
                      </TD>
                      <TD className="whitespace-nowrap text-right">
                        <span className="text-caption text-ink-400">
                          {formatDateTime(task.updatedAt)}
                        </span>
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </DataTable>
          </div>
        </>
      )}
    </Card>
  )
}
