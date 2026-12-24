import { Badge } from '@/components/ui'
import { NEURO_GRADE_LABELS, type NeuroGrade } from '@/types'

const gradeTone: Record<NeuroGrade, 'success' | 'accent' | 'warning' | 'danger' | 'neutral'> = {
  normal: 'success',
  mild: 'accent',
  moderate: 'warning',
  severe: 'danger',
  unknown: 'neutral',
}

export function NeuroGradeBadge({ grade, className }: { grade: NeuroGrade; className?: string }) {
  return (
    <Badge tone={gradeTone[grade]} className={className}>
      {NEURO_GRADE_LABELS[grade]}
    </Badge>
  )
}

export function neuroGradeTone(grade: NeuroGrade) {
  return gradeTone[grade]
}
