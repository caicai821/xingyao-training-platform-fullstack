import { SceneCanvasHero } from '@/components/scenes/SceneCanvasHero'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui'

export default function SceneCenterPage() {
  return (
    <div className="mx-auto flex min-h-[calc(100svh-7rem)] w-full max-w-page animate-fade-up flex-col">
      <SceneCanvasHero />
      <div className="mt-4">
        <Link to="/scenes/projection"><Button variant="outline">三面墙投影</Button></Link>
      </div>
    </div>
  )
}
