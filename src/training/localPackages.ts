import type { CameraAnchor, ScenePackage, SceneTrainingPlan } from '@/types/training'

/**
 * Phase 1 的实景重建是手动/本地管线：
 * 照片在离线环境跑 3DGS，产物放进 public/scenes/<id>/，
 * 这里只登记“场景包”的本地引用，不上传大文件。
 */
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

function writeAll(items: LocalScenePackage[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
}

export function listLocalPackages(): LocalScenePackage[] {
  return readAll().sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )
}

export function getLocalPackage(id: string): LocalScenePackage | undefined {
  return readAll().find((item) => item.id === id)
}

export function saveLocalPackage(
  input: Omit<LocalScenePackage, 'createdAt'>,
): LocalScenePackage {
  const items = readAll()
  const existing = items.find((item) => item.id === input.id)
  const next: LocalScenePackage = {
    ...input,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  }
  writeAll([next, ...items.filter((item) => item.id !== input.id)])
  return next
}

export function removeLocalPackage(id: string) {
  writeAll(readAll().filter((item) => item.id !== id))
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
