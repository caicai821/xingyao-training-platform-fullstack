import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { UserRound } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { useAsyncAction, errorMessage } from '@/hooks/useAsyncAction'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionCard,
  Select,
} from '@/components/ui'
import { LearnerStatusBadge } from '@/components/domain/StatusBadges'
import { AGE_GROUPS, LEARNER_STATUS_LABELS } from '@/lib/constants'
import type { Learner, LearnerInput, LearnerStatus } from '@/types'

/** 表单只保留身份标识与基础状态，个性化适配信息由能力画像分析派生。 */
interface LearnerBasics {
  name: string
  ageGroup: string
  status: LearnerStatus
}

const emptyForm: LearnerBasics = {
  name: '',
  ageGroup: '6-8 岁',
  status: 'active',
}

function toBasics(learner: Learner): LearnerBasics {
  return {
    name: learner.name,
    ageGroup: learner.ageGroup,
    status: learner.status,
  }
}

/** 已移除的字段补空值，维持 LearnerInput 类型契约（不改 types）。 */
function toInput(basics: LearnerBasics): LearnerInput {
  return {
    ...basics,
    nickname: '',
    traits: [],
    interests: [],
    communicationStyle: '',
    promptPreference: '',
    environmentNotes: '',
    currentGoalText: '',
    notes: '',
  }
}

export default function LearnerFormPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { learners, services, refreshAll } = useAppData()
  const { toast } = useToast()
  const { pending, run } = useAsyncAction()

  const existing = useMemo(() => learners.find((learner) => learner.id === id), [id, learners])
  const [form, setForm] = useState<LearnerBasics>(() =>
    existing ? toBasics(existing) : { ...emptyForm },
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const hydratedKeyRef = useRef<string | null>(null)

  useEffect(() => {
    // 只在路由 id 变化（或编辑数据首次到齐）时 hydrate；
    // 后台 refreshAll 替换 learners 数组不再重置用户正在编辑的表单
    const key = id ?? 'new'
    if (hydratedKeyRef.current === key) return
    if (id && !existing) return
    hydratedKeyRef.current = key
    setForm(existing ? toBasics(existing) : { ...emptyForm })
    setErrors({})
  }, [existing, id])

  const update = <K extends keyof LearnerBasics>(key: K, value: LearnerBasics[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: '' }))
  }

  const handleSave = async () => {
    if (existing?.status === 'archived' || form.status === 'archived') {
      toast({ tone: 'error', title: '请先在档案详情恢复档案' })
      return
    }
    const nextErrors: Record<string, string> = {}
    if (!form.name.trim()) nextErrors.name = '请填写学员姓名或匿名编号'
    if (!form.ageGroup) nextErrors.ageGroup = '请选择年龄段'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      toast({ tone: 'error', title: '请检查必填信息' })
      return
    }

    await run(async () => {
      try {
        if (existing) {
          await services.learners.update(existing.id, {
            name: form.name.trim(),
            ageGroup: form.ageGroup,
            status: form.status,
          })
          await refreshAll(true)
          toast({ title: '学员档案已更新' })
          navigate(`/learners/${existing.id}`)
        } else {
          const created = await services.learners.create(toInput(form))
          await refreshAll(true)
          toast({ title: '学员档案已创建', description: `档案编号 ${created.code}` })
          navigate(`/learners/${created.id}`)
        }
      } catch (cause) {
        toast({ tone: 'error', title: '保存失败', description: errorMessage(cause) })
      }
    })
  }

  if (id && !existing) {
    return (
      <EmptyState
        icon={<UserRound />}
        title="未找到该学员档案"
        description="档案可能已被移除，或链接地址不正确。"
        action={
          <Link to="/learners">
            <Button variant="outline">返回学员列表</Button>
          </Link>
        }
        className="rounded-card border border-line bg-white shadow-card"
      />
    )
  }

  const isEditing = Boolean(existing)

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title={isEditing ? '编辑学员档案' : '新增学员档案'}
        description={
          isEditing
            ? `正在编辑 ${existing?.name} 的档案信息（${existing?.code}）。`
            : '填写学员的身份标识与基础状态，个性化适配信息由能力画像分析生成。'
        }
        breadcrumbs={[
          { label: '学员档案', to: '/learners' },
          ...(isEditing ? [{ label: existing!.name, to: `/learners/${existing!.id}` }] : []),
          { label: isEditing ? '编辑' : '新增' },
        ]}
        actions={
          <>
            <Link to={isEditing ? `/learners/${id}` : '/learners'}>
              <Button variant="outline">取消</Button>
            </Link>
            <Button onClick={handleSave} loading={pending} disabled={existing?.status === 'archived'}>
              {existing?.status === 'archived' ? '档案已归档' : '保存档案'}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SectionCard title="基本信息" icon={<UserRound />}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="姓名或匿名编号" required error={errors.name}>
                <Input
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  placeholder="例如：林小满 / 学员 A"
                  maxLength={30}
                />
              </Field>
              <Field label="年龄段" required error={errors.ageGroup}>
                <Select
                  value={form.ageGroup}
                  onChange={(event) => update('ageGroup', event.target.value)}
                >
                  {AGE_GROUPS.map((group) => (
                    <option key={group} value={group}>
                      {group}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="档案状态">
                <Select
                  value={form.status}
                  onChange={(event) => update('status', event.target.value as LearnerStatus)}
                >
                  {Object.entries(LEARNER_STATUS_LABELS).filter(([value]) => value !== 'archived').map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </SectionCard>
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex items-center gap-3">
              <Avatar name={form.name || '新学员'} size="lg" />
              <div className="min-w-0">
                <p className="truncate text-body font-semibold text-ink-900">
                  {form.name || '新学员'}
                </p>
                <p className="mt-0.5 text-caption text-ink-400">
                  {existing ? existing.code : '保存后自动生成档案编号'}
                </p>
                <div className="mt-1.5">
                  <LearnerStatusBadge status={form.status} />
                </div>
              </div>
            </div>
            <dl className="mt-4 space-y-2.5 border-t border-line pt-4 text-label">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">年龄段</dt>
                <dd className="text-ink-700">{form.ageGroup}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">档案状态</dt>
                <dd className="text-ink-700">{LEARNER_STATUS_LABELS[form.status]}</dd>
              </div>
            </dl>
            <p className="mt-4 text-caption leading-5 text-ink-400">
              个性化适配信息由能力画像分析生成，无需在此填写。
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
