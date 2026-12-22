interface ModelConnection {
  baseUrl: string
  model: string
  asrPath: string
  asrModel: string
}

export interface ModelSettings extends ModelConnection {
  enabled: boolean
  hasApiKey: boolean
  keyFromEnvironment?: boolean
}

export interface ModelSettingsInput extends ModelConnection {
  apiKey: string
}

export type ModelSettingsUpdate = ({ enabled: true } & ModelSettingsInput) | { enabled: false }

export interface ModelConnectionTest {
  ok: boolean
  message: string
}
