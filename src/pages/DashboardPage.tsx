import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Box, CheckCircle2, Target, Users } from 'lucide-react'
import { useAppData, useLearnerMap } from '@/context/AppDataContext'
import { WorkflowCockpit } from '@/components/dashboard/WorkflowCockpit'
import { WorkspaceHero } from '@/components/domain/WorkspaceHero'
import workspaceShapePlay from '@/assets/workspace-shape-play.webp'
import { DashboardTrendCard } from '@/components/dashboard/DashboardTrendCard'
import { DashboardRail } from '@/components/dashboard/DashboardRail'
import { RecentTasksCard } from '@/components/dashboard/RecentTasksCard'
import { SecondaryPanels } from '@/components/dashboard/SecondaryPanels'
import { GoalTimeline } from '@/components/domain/GoalTimeline'
import { AnimatedNumber, Badge, Card, EmptyState, SectionCard, Tabs } from '@/components/ui'
import { isTaskActive, pendingConfirmations, taskStatusLabel } from '@/lib/selectors'

export default function DashboardPage() {
  const { learners, profiles, goals, scripts, tasks, assets, activities } = useAppData()
  const [searchParams, setSearchParams] = useSearchParams()
  const isFlow = searchParams.get('view') === 'flow'

  const viewTabs = [
    { key: 'overview', label: '总览' },
    { key: 'flow', label: '流程与待办' },
  ]

  const changeView = (key: string) => {
    const next = new URLSearchParams(searchParams)
    if (key === 'flow') next.set('view', 'flow')
    else next.delete('view')
    setSearchParams(next)
  }

  const viewTabsBar = (
    <Tabs items={viewTabs} value={isFlow ? 'flow' : 'overview'} onChange={changeView} variant="pill" />
  )
  const actionClass = 'ui-action inline-flex h-10 items-center gap-2 rounded-control border px-3.5 text-label font-semibold [&>svg]:size-4'

  const learnerMap = useLearnerMap()
  // 统计与待办派生集中 memo：数据未变时（如切换视图）不重复计算
  const {
    activeTasks,
    generatingTasks,
    pendingScripts,
    unconfirmedProfiles,
    counts,
    todoGroups,
    todoTotal,
  } = useMemo(() => {
    const active = tasks.filter(isTaskActive)
    const failed = tasks.filter(task => task.status === 'failed' || task.notice?.code === 'CANCEL_UNCONFIRMED')
    const { pending, unconfirmed } = pendingConfirmations(learnerMap, profiles, scripts)
    const groups = [
      {
        key: 'profile',
        label: '待确认能力画像',
        to: '/profiles',
        items: unconfirmed.map((profile) => ({
          id: profile.id,
          title: learnerMap.get(profile.learnerId)?.name ?? '学员画像',
          meta: '待确认',
          to: `/profiles/${profile.learnerId}`,
        })),
      },
      {
        key: 'script',
        label: '待确认脚本',
        to: '/scripts',
        items: pending.map((script) => ({ id: script.id, title: script.name, meta: '待确认', to: `/scripts/${script.id}` })),
      },
      {
        key: 'error',
        label: '需核对的场景任务',
        to: '/scenes/tasks',
        items: failed.map(task => ({
          id: task.id, title: task.sceneName, meta: taskStatusLabel(task), to: '/scenes/tasks/' + task.id,
        })),
      },
      {
        key: 'task',
        label: '进行中的场景任务',
        to: '/scenes/tasks',
        items: active.map((task) => ({
          id: task.id,
          title: task.sceneName,
          meta: taskStatusLabel(task),
          to: `/scenes/tasks/${task.id}`,
        })),
      },
    ]
    return {
      activeTasks: active,
      generatingTasks: active.filter((task) => task.status === 'generating'),
      pendingScripts: pending,
      unconfirmedProfiles: unconfirmed.length,
      counts: {
        learner: learners.length,
        profile: profiles.length,
        goal: goals.filter((goal) => goal.status !== 'archived').length,
        script: scripts.length,
        task: tasks.length,
        asset: assets.length,
      },
      todoGroups: groups,
      todoTotal: unconfirmed.length + pending.length + failed.length,
    }
  }, [assets, goals, learners, learnerMap, profiles, scripts, tasks])

  const summary = '需处理 ' + todoTotal + ' 项 · 进行中 ' + activeTasks.length + ' 项'
  const canAddGoal = learners.some(learner => learner.status !== 'archived')
  const hasScript = scripts.some(script => script.status === 'confirmed' && learnerMap.get(script.learnerId)?.status !== 'archived')
  const { recentTasks, recentScripts, recentLearners, recentActivities } = useMemo(() => {
    const byUpdated = <T extends { updatedAt: string }>(items: T[]) =>
      [...items].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    return {
      recentTasks: byUpdated(tasks).slice(0, 8),
      recentScripts: byUpdated(scripts).slice(0, 4),
      recentLearners: byUpdated(learners).slice(0, 5),
      recentActivities: [...activities]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, 4),
    }
  }, [activities, learners, scripts, tasks])

  return (
    <div className="dashboard-page mx-auto w-full max-w-page animate-fade-up">
      <WorkspaceHero
        title={isFlow ? '训练流程与待办' : '工作台'}
        description={isFlow ? '按学员查看训练目标的计划周期与到期时间，下方汇总待处理事项。' : '跟进学员的训练进展、待办和场景任务。'}
        artwork={workspaceShapePlay}
        actions={isFlow && canAddGoal ? (
          <Link to="/goals/new" data-variant="primary" className={actionClass}>
            <Target aria-hidden="true" />
            新建训练目标
          </Link>
        ) : (
          <>
            <Link to="/learners/new" className="studio-button ui-action" data-variant="primary">
              <Users aria-hidden="true" /> 新增学员
            </Link>
            <Link to="/scenes/text" className="studio-button ui-action" data-variant="outline">
              <Box aria-hidden="true" /> 创建 3D 场景
            </Link>
          </>
        )}
      />
      <div className="my-4">{viewTabsBar}</div>
      {isFlow ? (
        <div className="motion-feedback space-y-5" key="flow">
          <SectionCard
            title="训练目标时间轴"
            description="横条为目标的计划周期，虚线标记今天；点击横条可查看该学员的目标。"
            contentClassName="px-4 pb-4 pt-4 sm:px-5"
          >
            <GoalTimeline goals={goals} learners={learners} />
          </SectionCard>

          <SectionCard
            title="待办事项"
            description={summary}
          >
            {todoTotal === 0 && !activeTasks.length ? (
              <EmptyState
                compact
                icon={<CheckCircle2 />}
                title="暂无待办事项"
                description="待确认的画像、脚本与进行中的场景任务会显示在这里。"
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {todoGroups
                  .filter((group) => group.items.length > 0)
                  .map((group) => (
                    <Card key={group.key} hoverable className="p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-label font-medium text-ink-700">{group.label}</p>
                        <Badge tone="warning">
                          <AnimatedNumber value={group.items.length} /> 项
                        </Badge>
                      </div>
                      <ul className="mt-2.5 space-y-1.5">
                        {group.items.map((item) => (
                          <li
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-caption"
                          >
                            <Link to={item.to} className="min-w-0 truncate text-ink-700 hover:underline">{item.title}</Link>
                            <span className="shrink-0 text-ink-400">{item.meta}</span>
                          </li>
                        ))}
                      </ul>
                      <Link
                        to={group.to}
                        className="mt-3 inline-flex items-center gap-1 text-caption font-medium text-brand-700 transition-colors hover:text-brand-800"
                      >
                        查看全部
                        <ArrowRight className="size-3" />
                      </Link>
                    </Card>
                  ))}
              </div>
            )}
          </SectionCard>
        </div>
      ) : (
        <div className="motion-feedback space-y-5" key="overview">
          <WorkflowCockpit
            counts={counts}
            canAddGoal={canAddGoal}
            hasScript={hasScript}
            pendingScripts={pendingScripts.length}
            activeTasks={activeTasks.length}
            generatingTasks={generatingTasks.length}
            unconfirmedProfiles={unconfirmedProfiles}
          />

          <section
            aria-label="工作区动态"
            className="grid gap-5 xl:grid-cols-[minmax(0,2.1fr)_minmax(280px,1fr)] xl:items-start"
          >
            <div className="min-w-0 space-y-5">
              <DashboardTrendCard
                learners={learners}
                scripts={scripts}
                tasks={tasks}
              />
              <RecentTasksCard tasks={recentTasks} learnerMap={learnerMap} />
              <SecondaryPanels
                scripts={recentScripts}
                learners={recentLearners}
                profiles={profiles}
              />
            </div>
            <aside className="order-first min-w-0 xl:order-none xl:sticky xl:top-[5.5rem]">
              <DashboardRail
                groups={todoGroups}
                summary={summary}
                activities={recentActivities}
              />
            </aside>
          </section>
        </div>
      )}
    </div>
  )
}
