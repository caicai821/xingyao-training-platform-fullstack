import type { CameraAnchor, ScenePackage, SceneTrainingPlan } from '@/types/training'

/** 读取已登记的本地场景包，供历史训练链接使用。 */
export interface LocalScenePackage {
  id: string
  name: string
  sceneType: string
  scriptId?: string
  learnerId?: string
  /** 例如 /scenes/classroom-01/ */
  rootUrl: string
  /** 例如 scene.spz */
  splatFile: string
  proxyFile?: string
  actorFile?: string
  anchors?: CameraAnchor[]
  createdAt: string
}

const STORAGE_KEY = 'xingyao.training.local-packages'

function readAll(): LocalScenePackage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as LocalScenePackage[]) : []
  } catch {
    return []
  }
}

export function getLocalPackage(id: string): LocalScenePackage | undefined {
  return readAll().find((item) => item.id === id)
}

export function localPackageUrl(pkg: LocalScenePackage, file: string): string {
  const root = pkg.rootUrl.replace(/\/+$/, '')
  return `${root}/${file.replace(/^\/+/, '')}`
}

export function toScenePackage(
  pkg: LocalScenePackage,
  plan: SceneTrainingPlan,
): ScenePackage {
  return {
    id: pkg.id,
    assetId: pkg.id,
    source: 'captured',
    representation: '3dgs',
    environmentUrl: localPackageUrl(pkg, pkg.splatFile),
    proxyUrl: pkg.proxyFile ? localPackageUrl(pkg, pkg.proxyFile) : undefined,
    plan,
    actor: pkg.actorFile
      ? {
          id: `${pkg.id}-actor`,
          label: '老师',
          videoUrl: localPackageUrl(pkg, pkg.actorFile),
        }
      : undefined,
  }
}
