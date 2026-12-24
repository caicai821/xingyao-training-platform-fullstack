import type { ReactNode } from 'react'

export function WorkspaceHero({
  title,
  description,
  artwork,
  actions,
}: {
  title: string
  description: string
  artwork?: string
  actions?: ReactNode
}) {
  return (
    <header className="studio-hero" data-artwork={artwork ? 'true' : undefined}>
      {artwork && (
        <div className="studio-hero__art" aria-hidden="true">
          <img src={artwork} alt="" decoding="async" draggable={false} />
        </div>
      )}
      <div className="studio-hero__content">
        <h1>{title}</h1>
        <p className="studio-hero__description">{description}</p>
      </div>
      {actions && <div className="studio-hero__actions">{actions}</div>}
    </header>
  )
}
