import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface TrailNode {
  label: string
  value?: string
  to?: string
}

export function AssociationTrail({
  nodes,
  className,
}: {
  nodes: TrailNode[]
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {nodes.map((node, index) => (
        <span key={`${node.label}-${index}`} className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-lg border border-line/80 bg-ink-50/70 px-2 py-1 text-caption">
            <span className="text-ink-400">{node.label}</span>
            {node.to ? (
              <Link to={node.to} className="font-medium text-brand-700 hover:underline">
                {node.value || '—'}
              </Link>
            ) : (
              <span className="font-medium text-ink-700">{node.value || '—'}</span>
            )}
          </span>
          {index < nodes.length - 1 && <ArrowRight className="size-3 text-ink-300" />}
        </span>
      ))}
    </div>
  )
}
