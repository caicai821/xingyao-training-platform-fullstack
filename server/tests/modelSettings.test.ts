import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config/env.js'
import { createProviders } from '../src/providers/index.js'
import { ModelSettings } from '../src/services/modelSettings.js'

const baselineKey = 'environment-test-key'
const directKey = 'saved-test-key'
const input = {
  baseUrl: 'https://model.test/v1/chat/completions',
  model: 'web-model',
  asrPath: '/audio/transcriptions',
  asrModel: '',
  apiKey: directKey,
}

let directory: string

function runtime() {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused/test',
    MODEL_SETTINGS_DIR: directory,
    UPLOAD_SIGNING_SECRET: 'isolated-test-signing-key',
    LLM_BASE_URL: 'https://environment.test/v1',
    LLM_API_KEY: baselineKey,
    LLM_MODEL: 'environment-model',
    LLM_CHAT_TEMPLATE_KWARGS: '{"enable_thinking":false}',
    ASR_BASE_URL: 'https://asr.environment.test',
    ASR_API_KEY: 'environment-asr-key',
  })
  return { config, providers: createProviders(config) }
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'xingyao-model-settings-'))
})

afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(path.join(directory, 'settings.json'), { force: true })
  rmSync(path.join(directory, 'secret.key'), { force: true })
  rmdirSync(directory)
})

describe('网页模型直连设置', () => {
  it('保存立即切换模型，持久化密钥密文，停用恢复默认模型', async () => {
    const base = runtime()
    const settings = new ModelSettings(base)
    expect(settings.getPublicConfig()).toMatchObject({
      enabled: false, model: 'environment-model', hasApiKey: true, keyFromEnvironment: true,
    })
    expect(JSON.stringify(settings.getPublicConfig())).not.toContain(baselineKey)

    expect(settings.save({ ...input, enabled: true })).toMatchObject({
      enabled: true, baseUrl: 'https://model.test/v1', hasApiKey: true,
    })
    expect(JSON.stringify(settings.getPublicConfig())).not.toContain(directKey)
    expect(readFileSync(path.join(directory, 'settings.json'), 'utf8')).not.toContain(directKey)
    expect(settings.runtime.config.handwritingProvider).toMatchObject({ model: input.model, token: directKey })
    expect(settings.runtime.config.speechAsr).toMatchObject({ url: 'https://model.test/v1', token: directKey, path: input.asrPath })
    expect(settings.runtime.providers.scene).toBe(base.providers.scene)

    const fetchMock = vi.fn(async () => Response.json({
      choices: [{ message: { content: '{"scenePrompt":"A calm classroom with natural light."}' } }],
    }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await settings.runtime.providers.sceneScript('练习辨认图形')).toContain('A calm classroom')
    expect(fetchMock).toHaveBeenCalledWith('https://model.test/v1/chat/completions', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer ' + directKey }),
      body: expect.stringContaining('"model":"web-model"'),
    }))

    const restarted = new ModelSettings(runtime())
    expect(restarted.runtime.config.sharedLlmProvider.token).toBe(directKey)
    expect(restarted.save({ enabled: false })).toMatchObject({ enabled: false, hasApiKey: true })
    expect(restarted.runtime.config.sharedLlmProvider.model).toBe('environment-model')
    expect(new ModelSettings(runtime()).getPublicConfig().enabled).toBe(false)
  })

  it('同一服务地址保留思考参数，切换外接 API 时清除', () => {
    const base = runtime()
    const settings = new ModelSettings(base)
    settings.save({
      ...input,
      baseUrl: 'https://environment.test/v1/chat/completions',
      model: 'environment-model',
      apiKey: baselineKey,
      enabled: true,
    })
    expect(settings.runtime.config.sharedLlmProvider.chatTemplateKwargs).toEqual({ enable_thinking: false })
    // 默认模型与语音转写分属不同服务时，保存同一模型地址不应把 ASR 改到模型服务上。
    expect(settings.runtime.config.speechAsr).toMatchObject({
      url: 'https://asr.environment.test',
      token: 'environment-asr-key',
    })

    settings.save({ ...input, enabled: true })
    expect(settings.runtime.config.sharedLlmProvider.chatTemplateKwargs).toBeUndefined()
    expect(settings.runtime.config.speechAsr).toMatchObject({
      url: 'https://model.test/v1',
      token: directKey,
      path: input.asrPath,
    })
  })

  it('只在同源服务复用保存的密钥，连接测试只返回摘要', async () => {
    const settings = new ModelSettings(runtime())
    settings.save({ ...input, enabled: true })
    const fetchMock = vi.fn(async () => Response.json({ error: { message: directKey } }, { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    expect(() => settings.test({ ...input, baseUrl: 'https://other.test/v1', apiKey: '' })).toThrow('请填写此服务地址对应的 API Key')
    expect(fetchMock).not.toHaveBeenCalled()
    const outcome = await settings.test({ ...input, apiKey: '' })
    expect(outcome).toMatchObject({ ok: false, message: expect.stringContaining('HTTP 401') })
    expect(JSON.stringify(outcome)).not.toContain(directKey)
  })
})
