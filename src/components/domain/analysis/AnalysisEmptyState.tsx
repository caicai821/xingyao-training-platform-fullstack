import type { ReactNode } from 'react'

import { EmptyState } from '@/components/ui'
import analysisPlaytime from '@/assets/analysis-playtime.webp'
import '../ability-analysis.css'

export function AnalysisEmptyState({
  kind,
  title,
  description,
  icon,
  action,
}: {
  kind: 'questionnaire' | 'evidence'
  title: string
  description?: string
  icon?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="analysis-empty-state" data-kind={kind}>
      <div className="analysis-empty-state__photo" aria-hidden="true">
        <img src={analysisPlaytime} alt="" decoding="async" draggable={false} />
      </div>
      <EmptyState
        compact
        icon={icon}
        title={title}
        description={description}
        action={action}
        className="relative z-10"
      />
    </div>
  )
}
