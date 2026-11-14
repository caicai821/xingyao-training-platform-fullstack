import brandLogo from '@/assets/brand-logo.webp'
import { cn } from '@/lib/utils'

export function BrandMark({
  className,
  glow = false,
}: {
  className?: string
  glow?: boolean
}) {
  void glow
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      aria-hidden="true"
    >
      <img
        src={brandLogo}
        alt=""
        draggable={false}
        className="relative h-full w-full select-none object-contain"
      />
    </span>
  )
}
