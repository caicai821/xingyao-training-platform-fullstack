import type { AppConfig } from '../config/env.js'
import type { Providers } from './types.js'
import { createAnalyzers } from './analyzers.js'
import { createMockProviders } from './mock.js'
import { createRealProviders } from './real.js'
import { createMonthlyDimensionGenerator } from './monthlyDimensions.js'
import { createSceneScriptGenerator } from './sceneScript.js'

export function createModelProviders(config: AppConfig) {
  return {
    analyzers: createAnalyzers(config),
    monthlyDimensions: createMonthlyDimensionGenerator(config),
    sceneScript: createSceneScriptGenerator(config),
  }
}

export function createProviders(config: AppConfig): Providers {
  const real = createRealProviders({
    script: config.scriptProvider,
    profile: config.profileProvider,
    scene: config.sceneProvider,
  })

  const mock = createMockProviders({
    mockSceneQueueMs: config.mockSceneQueueMs,
    mockSceneGenerateMs: config.mockSceneGenerateMs,
  })

  return {
    script: config.scriptProvider.mode === 'real' ? real.script : mock.script,
    profile: config.profileProvider.mode === 'real' ? real.profile : mock.profile,
    scene: config.sceneProvider.mode === 'real' ? real.scene : mock.scene,
    ...createModelProviders(config),
  }
}
export type * from './types.js'
