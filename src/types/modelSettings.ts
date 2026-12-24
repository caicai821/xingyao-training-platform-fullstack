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

export type DirectModelQuickConnectStatus =
  | 'online'
  | 'offline'
  | 'unauthorized'
  | 'unverified'
  | 'starting'
  | 'unconfigured'
  | 'invalid'
  | 'external'

export interface DirectModelQuickConnectResult {
  ok: boolean
  status: DirectModelQuickConnectStatus
  message: string
  /** 本次请求是否新建了 SSH 隧道 */
  started: boolean
  /** 本次请求是否启动了 GPU 服务器上的 Qwen 服务 */
  serviceStarted: boolean
  checkedAt: string
  /** 连通后保存并生效的直连配置 */
  config?: ModelSettings
}
