export type {
  SceneLibraryCriteria,
  SceneLibraryMetadata,
  SceneLibrarySearch,
  SceneLibraryUpdate,
  SceneLibrarySelectionInput,
} from '../../server/src/schemas/sceneLibrary'
import type { SceneLibraryMetadata } from '../../server/src/schemas/sceneLibrary'
import type { CameraAnchor } from './training'
export type { SceneSearchGroup } from '../../server/src/services/sceneMatching'

export interface LibraryScene extends SceneLibraryMetadata {
  id: string
  version: number
  scenePath: string
  thumbnailPath?: string
  sceneRotation?: [number, number, number]
  scenePivot?: [number, number, number]
  anchor?: CameraAnchor
}

export interface SceneCandidate {
  id: string
  name: string
  description: string
  sceneType: string
  matchedKeywords: string[]
  scene?: LibraryScene
}

export interface SceneLibraryAdmin {
  status: 'DRAFT' | 'PUBLISHED' | 'WITHDRAWN'
  updatedAt: string
  version: number
  metadata?: SceneLibraryMetadata
}

export interface SceneSelection {
  id: string
  assetId: string
  version: number
  sceneTaskId?: string
  description: string
  createdAt: string
}

export interface SelectedScene extends SceneSelection {
  scene: LibraryScene
}
