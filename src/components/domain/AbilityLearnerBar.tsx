import { RefreshCw } from 'lucide-react'
import type { Learner } from '@/types'
import { Button, Card, Select } from '@/components/ui'

export function AbilityLearnerBar({
  learners,
  learner,
  learnerId,
  activeEvidenceCount,
  onChange,
  onRefresh,
}: {
  learners: Learner[]
  learner?: Learner
  learnerId: string
  activeEvidenceCount: number
  onChange: (value: string) => void
  onRefresh: () => void
}) {
  return (
    <Card className="mb-5 flex flex-wrap items-center gap-3 px-5 py-3 sm:px-6">
      <label htmlFor="ability-learner" className="text-caption font-medium text-ink-600">
        学员
      </label>
      <Select
        id="ability-learner"
        value={learnerId}
        onChange={(event) => onChange(event.target.value)}
        className="w-full sm:w-64"
      >
        {learners.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} · {item.code}
          </option>
        ))}
      </Select>
      <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
        {learner && (
          <span className="tnum text-caption text-ink-400">
            {learner.ageGroup} · 生效证据 {activeEvidenceCount} 条
          </span>
        )}
        <Button size="sm" variant="outline" icon={<RefreshCw />} onClick={onRefresh}>
          刷新数据
        </Button>
      </div>
    </Card>
  )
}
