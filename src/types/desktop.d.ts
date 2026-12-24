/**
 * 桌面版（Electron）通过 preload 暴露的桥接接口。
 * 浏览器环境下 window.xingyao 不存在，相关 UI 自动隐藏。
 */

import type { ModelConnectionTest, ModelSettings, ModelSettingsInput, ModelSettingsUpdate } from './modelSettings'

export interface DesktopSceneConfig {
  mode: 'mock' | 'real'
  url: string
  hasToken: boolean
  tokenSealedKind: 'none' | 'os' | 'base64'
}

export interface DesktopGatewayConfig {
  baseUrl: string
  chatModel: string
  asrModel: string
  syncScene: boolean
  hasToken: boolean
  tokenSealedKind: 'none' | 'os' | 'base64'
}

export interface DesktopInfo {
  appVersion: string
  packaged: boolean
  userData: string
  logsDir: string
  serverPort: number
  dbPort: number
  platform: string
  version: string
}

export interface DesktopTestResult {
  ok: boolean
  message: string
  detail?: string
}

export interface DesktopQuickConnectResult {
  ok: boolean
  message?: string
  url: string
  hasPresetToken?: boolean
  needsPassword?: boolean
}

export interface DesktopModelPreset extends Omit<ModelSettingsInput, 'apiKey'> {
  hasPresetKey: boolean
}

type PresetOption = { usePresetKey?: boolean; usePresetToken?: boolean }

export interface DesktopBridge {
  isDesktop: true
  getInfo(): Promise<DesktopInfo>
  getSceneConfig(): Promise<DesktopSceneConfig>
  quickConnectScene(payload: { sshPassword?: string; token?: string }): Promise<DesktopQuickConnectResult>
  saveSceneConfig(payload: {
    mode?: 'mock' | 'real'
    url?: string
    token?: string
    usePresetToken?: boolean
  }): Promise<DesktopSceneConfig>
  testSceneConfig(payload: { url?: string; token?: string; usePresetToken?: boolean }): Promise<DesktopTestResult>
  getDirectModelConfig(): Promise<ModelSettings>
  getDirectModelPreset(): Promise<DesktopModelPreset>
  saveDirectModelConfig(payload: ModelSettingsUpdate & PresetOption): Promise<ModelSettings>
  testDirectModelConfig(payload: ModelSettingsInput & PresetOption): Promise<ModelConnectionTest>
  getAiConfig(): Promise<DesktopGatewayConfig>
  saveAiConfig(payload: {
    baseUrl?: string
    chatModel?: string
    asrModel?: string
    syncScene?: boolean
    token?: string
  }): Promise<DesktopGatewayConfig>
  testAiConfig(payload: { baseUrl?: string; token?: string }): Promise<DesktopTestResult>
  restartBackend(): Promise<{ ok: boolean }>
  openLogs(): Promise<string>
  openExternal(url: string): Promise<void>
}

declare global {
  interface Window {
    xingyao?: DesktopBridge
  }
}
