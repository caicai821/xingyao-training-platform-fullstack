import { Link, Outlet, useLocation, useSearchParams } from 'react-router-dom'
import { useAppData } from '@/context/AppDataContext'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button, Card, Select } from '@/components/ui'

// 采集、问卷和分析共用一个入口。名单重排不改变归属，换人时旧的文件和授权不能带过去。
export default function AbilityLearnerRoute() {
  const { learners } = useAppData()
  const [params, setParams] = useSearchParams()
  const { pathname } = useLocation()
  const ids = params.getAll('learner')
  const analysis = pathname === '/profiles/analysis'
  const available = analysis ? learners : learners.filter(item => item.status !== 'archived')
  const learner = ids.length === 1 && available.find(item => item.id === ids[0])
  if (learner) {
    return <Outlet key={pathname + '/' + learner.id} context={{ learner, learners: available }} />
  }

  const title = analysis ? '分析详情' : pathname.includes('/reference') ? '测试题参考评分' : '采集与交互'
  return (
    <div className="mx-auto w-full max-w-page">
      <PageHeader title={title} breadcrumbs={[{ label: '能力画像', to: '/profiles' }, { label: title }]} />
      <Card className="flex flex-wrap items-center gap-3 px-5 py-4">
        {available.length ? (
          <>
            <label htmlFor="ability-learner" className="text-label font-medium text-ink-700">
              {ids.length ? '原学员不可用，请重新选择' : '选择学员'}
            </label>
            <Select id="ability-learner" value="" className="w-full sm:w-72" onChange={event => {
              const next = new URLSearchParams(params)
              next.set('learner', event.target.value)
              setParams(next, { replace: true })
            }}>
              <option value="" disabled>请选择学员</option>
              {available.map(item => (
                <option key={item.id} value={item.id}>{item.name} · {item.code}</option>
              ))}
            </Select>
          </>
        ) : (
          <>
            <span>{learners.length ? '暂无可录入的学员' : '暂无学员档案'}</span>
            <Link to={learners.length ? '/learners' : '/learners/new'}>
              <Button>{learners.length ? '查看学员档案' : '新建学员档案'}</Button>
            </Link>
          </>
        )}
      </Card>
    </div>
  )
}
