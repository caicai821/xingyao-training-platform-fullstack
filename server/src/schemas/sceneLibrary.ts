import { z } from 'zod'

export const SCENE_PREVIEW_IMPORT_PROVIDER = '3dgs-preview'

const coordinates = z.tuple([z.number(), z.number(), z.number()])
export const sceneRoamPreviewSchema = z.object({
  sceneRotation: coordinates,
  anchor: z.object({
    id: z.literal('entry'),
    label: z.string(),
    yaw: z.number(),
    pitch: z.number(),
    fov: z.number().min(30).max(100),
    position: coordinates,
    lookAt: coordinates,
  }).refine(
    ({ position, lookAt }) => position.some((coordinate, index) => coordinate !== lookAt[index]),
    '起始位置和注视点不能相同',
  ),
  speed: z.number().positive(),
})
export type SceneRoamPreview = z.output<typeof sceneRoamPreviewSchema>

const term = z.string().trim().min(1).max(80)
const terms = z.array(term).max(20).default([])
const complexity = z.enum(['简洁', '适中', '丰富'])
const interaction = z.enum(['观看', '环视'])
const criteria = z.object({
  category: term.optional(),
  purposes: terms,
  style: term.optional(),
  complexity: complexity.optional(),
  lighting: terms,
  presentElements: terms,
  absentElements: terms,
  interactions: z.array(interaction).max(2).default([]),
}).strict()

export const sceneLibrarySearchSchema = z.object({
  keywords: z.array(term).max(30).default([]),
  query: z.string().trim().max(500).optional(),
}).strict()

export const sceneLibraryMetadataSchema = criteria.extend({
  name: z.string().trim().min(1).max(200),
  category: term,
}).strip().superRefine((value, ctx) => {
  const present = new Set(value.presentElements.map(normalizeSceneTerm))
  if (value.absentElements.some((item) => present.has(normalizeSceneTerm(item)))) {
    ctx.addIssue({ code: 'custom', path: ['absentElements'], message: '同一元素不能同时确认为存在和不存在' })
  }
})

const metadataUpdate = {
  metadata: sceneLibraryMetadataSchema,
  expectedUpdatedAt: z.iso.datetime(),
}

export const sceneLibraryUpdateSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), ...metadataUpdate }).strict(),
  z.object({ action: z.literal('publish'), ...metadataUpdate }).strict(),
  z.object({ action: z.literal('withdraw'), expectedUpdatedAt: metadataUpdate.expectedUpdatedAt }).strict(),
])

const id = z.string().min(1).max(64)
export const sceneLibrarySelectionSchema = z.object({
  version: z.number().int().positive(),
  requestId: z.uuid(),
  sceneTaskId: id.optional(),
  description: z.string().trim().max(1000).default(''),
}).strict()

export const sceneLibraryContentParams = z.object({
  id,
  version: z.coerce.number().int().positive(),
  resource: z.enum(['scene.spz', 'thumbnail']),
})

export const sceneLibrarySelectionQuery = z.object({ taskId: id }).strict()

export function normalizeSceneTerm(term: string): string {
  return term.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

export type SceneLibraryCriteria = z.input<typeof criteria>
export type SceneLibraryMetadata = z.output<typeof sceneLibraryMetadataSchema>
export type SceneLibrarySearch = z.input<typeof sceneLibrarySearchSchema>
export type SceneLibraryUpdate = z.input<typeof sceneLibraryUpdateSchema>
export type SceneLibrarySelectionInput = z.input<typeof sceneLibrarySelectionSchema>
