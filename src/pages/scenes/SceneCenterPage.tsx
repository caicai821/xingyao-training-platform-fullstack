import { SceneCanvasHero } from '@/components/scenes/SceneCanvasHero'

export default function SceneCenterPage() {
  return (
    <div className="mx-auto flex min-h-[calc(100svh-7rem)] w-full max-w-page animate-fade-up flex-col">
      <SceneCanvasHero />
    </div>
  )
}
