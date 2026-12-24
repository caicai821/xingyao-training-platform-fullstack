import type {
  DirectModelQuickConnectResult,
  ModelConnectionTest,
  ModelSettings,
  ModelSettingsInput,
  ModelSettingsUpdate,
} from '@/types/modelSettings'
import { apiRequest } from './http'

const path = '/settings/ai-model'

export const modelSettingsApi = {
  getDirectModelConfig: () => apiRequest<ModelSettings>(path),
  saveDirectModelConfig: (input: ModelSettingsUpdate) => apiRequest<ModelSettings>(path, {
    method: 'PUT',
    body: JSON.stringify(input),
  }),
  testDirectModelConfig: (input: ModelSettingsInput) => apiRequest<ModelConnectionTest>(`${path}/test`, {
    method: 'POST',
    body: JSON.stringify(input),
  }, { timeoutMs: 25_000 }),
  quickConnectDirectModel: () => apiRequest<DirectModelQuickConnectResult>(`${path}/quick-connect`, {
    method: 'POST',
  }, { timeoutMs: 120_000 }),
}
