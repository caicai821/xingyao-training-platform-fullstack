'use strict'

/**
 * 桌面版配置与会话密钥。
 *
 * 存放在 <userData>/config.json，随安装实例走，不写进安装目录（Program Files 只读）。
 * 各外部服务的 Token、数据库密码与上传签名密钥都用系统级凭据保护
 * （Windows DPAPI / macOS Keychain）加密后落盘，
 * 加密不可用时降级为 base64 并在配置里标记，避免「看起来加密了其实没有」。
 * 明文只存在于主进程内存（注入后端进程环境变量），不写回磁盘、不回传渲染进程。
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { safeStorage } = require('electron')

const CONFIG_FILE = 'config.json'

function randomSecret(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url')
}

/** 单个可插拔 Provider 的默认结构；token 以密文形式落盘 */
function providerDefaults() {
  return {
    mode: 'mock',
    url: '',
    tokenSealed: '',
    tokenSealedKind: 'none',
  }
}

function defaults() {
  return {
    version: 1,
    firstRun: true,
    database: {
      port: 55432,
      user: 'postgres',
      password: randomSecret(18),
      name: 'qicheng',
    },
    server: {
      port: 41000,
    },
    // 3D 场景生成（混元世界 HunyuanWorld-1.0）
    sceneProvider: providerDefaults(),
    // 能力画像 / 训练脚本生成：可插拔 Provider 契约，real 需同时配置 URL + Token
    scriptProvider: providerDefaults(),
    profileProvider: providerDefaults(),
    // 多模态证据 Analyzer（手写 / 语音 / 动作 / 场景交互）：默认 mock，零出网
    analyzerProviders: {
      handwriting: providerDefaults(),
      speech: providerDefaults(),
      motion: providerDefaults(),
      interaction: providerDefaults(),
    },
    // 证据与融合策略：儿童音视频仅存本地磁盘，保留期与监护人授权在此统一配置
    evidence: {
      maxUploadBytes: 52428800,
      retentionDays: 365,
      guardianConsentRequired: true,
      decayTauDays: 90,
    },
    upload: {
      signingSecret: randomSecret(32),
    },
  }
}

/** 通用密文封装：OS 凭据保护优先，不可用时降级 base64 并显式标记 */
function sealValue(plain) {
  if (!plain) return { sealed: '', kind: 'none' }
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return { sealed: safeStorage.encryptString(plain).toString('base64'), kind: 'os' }
    }
  } catch {
    // 继续走降级分支
  }
  return { sealed: Buffer.from(plain, 'utf8').toString('base64'), kind: 'base64' }
}

function revealValue(sealed, kind) {
  if (!sealed) return ''
  try {
    if (kind === 'os' && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(sealed, 'base64'))
    }
    return Buffer.from(sealed, 'base64').toString('utf8')
  } catch {
    return ''
  }
}

function sealToken(plain) {
  const { sealed, kind } = sealValue(plain)
  return { tokenSealed: sealed, tokenSealedKind: kind }
}

/** 解密任意 Provider 段的令牌；scene / script / profile / analyzer 共用 */
function revealProviderToken(provider) {
  return revealValue(provider?.tokenSealed, provider?.tokenSealedKind)
}

/** 兼容原有调用：默认读取 3D 场景 Provider */
function revealToken(config) {
  return revealProviderToken(config?.sceneProvider)
}

/** 单个 Provider 的脱敏视图（给渲染进程看，不含明文 token） */
function publicProvider(provider) {
  return {
    mode: provider.mode,
    url: provider.url,
    hasToken: Boolean(provider.tokenSealed),
    tokenSealedKind: provider.tokenSealedKind,
  }
}

/** 合并写入：token 为 undefined / 空串时保持原密文不变 */
function mergeProvider(current, patch) {
  if (!patch || typeof patch !== 'object') return current
  const next = {
    ...current,
    mode: patch.mode === 'real' ? 'real' : 'mock',
    url: String(patch.url ?? current.url ?? '').trim(),
  }
  if (patch.token !== undefined && patch.token !== '') {
    Object.assign(next, sealToken(String(patch.token).trim()))
  }
  return next
}

/**
 * 补齐缺失字段（旧配置升级时不丢用户设置）。
 * 注意：每新增一个配置段都必须在这里显式 deep-merge 一次。只做 `...raw` 浅合并时，
 * 局部配置会丢掉该段其余默认字段，旧配置也补不上新增字段，导致读取 tokenSealed 等
 * 字段时为 undefined。
 */
function normalize(raw) {
  const base = defaults()
  if (!raw || typeof raw !== 'object') return base
  const rawAnalyzers =
    raw.analyzerProviders && typeof raw.analyzerProviders === 'object'
      ? raw.analyzerProviders
      : {}
  const analyzerKinds = new Set([
    ...Object.keys(base.analyzerProviders),
    ...Object.keys(rawAnalyzers),
  ])
  const analyzerProviders = {}
  for (const kind of analyzerKinds) {
    const incoming = rawAnalyzers[kind]
    analyzerProviders[kind] = {
      ...(base.analyzerProviders[kind] || providerDefaults()),
      ...((incoming && typeof incoming === 'object' && incoming) || {}),
    }
  }
  return {
    ...base,
    ...raw,
    database: { ...base.database, ...(raw.database || {}) },
    server: { ...base.server, ...(raw.server || {}) },
    sceneProvider: { ...base.sceneProvider, ...(raw.sceneProvider || {}) },
    scriptProvider: { ...base.scriptProvider, ...(raw.scriptProvider || {}) },
    profileProvider: { ...base.profileProvider, ...(raw.profileProvider || {}) },
    analyzerProviders,
    evidence: { ...base.evidence, ...(raw.evidence || {}) },
    upload: { ...base.upload, ...(raw.upload || {}) },
  }
}

class ConfigStore {
  constructor(userDataDir) {
    this.dir = userDataDir
    this.file = path.join(userDataDir, CONFIG_FILE)
    this.config = null
  }

  load() {
    let raw = null
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
    } catch {
      raw = null
    }
    this.config = normalize(raw)
    // 密文字段还原为明文（仅主进程内存）；解密失败时保留默认值并告警，
    // 避免静默用随机密码连库造成「数据库突然损坏」的假象。
    const dbSealed = raw?.database?.passwordSealed
    if (dbSealed) {
      const revealed = revealValue(dbSealed, raw.database.passwordSealedKind)
      if (revealed) this.config.database.password = revealed
      else console.warn('[config] 数据库密码密文无法解密（可能更换了系统账号），请检查配置')
    }
    const uploadSealed = raw?.upload?.signingSecretSealed
    if (uploadSealed) {
      const revealed = revealValue(uploadSealed, raw.upload.signingSecretSealedKind)
      if (revealed) this.config.upload.signingSecret = revealed
      else console.warn('[config] 上传签名密钥密文无法解密，已生成新密钥（旧签名 URL 将失效）')
    }
    // 旧版明文配置在首次加载时立即重写为密文落盘
    const legacyPlaintext = Boolean(
      (raw?.database?.password && !dbSealed) || (raw?.upload?.signingSecret && !uploadSealed),
    )
    if (!raw || legacyPlaintext) this.persist()
    return this.config
  }

  get() {
    return this.config || this.load()
  }

  /** 落盘形态：DB 密码与上传签名密钥只以密文写出，明文仅存在于主进程内存 */
  serialize() {
    const cfg = this.get()
    const dbPassword = sealValue(cfg.database.password)
    const signing = sealValue(cfg.upload.signingSecret)
    return {
      ...cfg,
      database: {
        ...cfg.database,
        password: undefined,
        passwordSealed: dbPassword.sealed,
        passwordSealedKind: dbPassword.kind,
      },
      upload: {
        ...cfg.upload,
        signingSecret: undefined,
        signingSecretSealed: signing.sealed,
        signingSecretSealedKind: signing.kind,
      },
    }
  }

  persist() {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.serialize(), null, 2), 'utf8')
    fs.renameSync(tmp, this.file)
  }

  patch(patch) {
    this.config = normalize({ ...this.get(), ...patch })
    this.persist()
    return this.config
  }

  /** 更新 3D 服务连接信息；token 传 undefined 表示保持不变 */
  setSceneProvider({ mode, url, token }) {
    const current = this.get()
    const next = {
      ...current.sceneProvider,
      mode: mode === 'real' ? 'real' : 'mock',
      url: (url ?? current.sceneProvider.url ?? '').trim(),
    }
    if (token !== undefined) {
      Object.assign(next, sealToken(String(token).trim()))
    }
    this.config = normalize({ ...current, sceneProvider: next })
    this.persist()
    return this.getScenePublic()
  }

  /** 给渲染进程看的安全视图：不回传明文 token */
  getScenePublic() {
    const sp = this.get().sceneProvider
    return {
      mode: sp.mode,
      url: sp.url,
      hasToken: Boolean(sp.tokenSealed),
      tokenSealedKind: sp.tokenSealedKind,
    }
  }

  getSceneSecret() {
    const sp = this.get().sceneProvider
    return { mode: sp.mode, url: sp.url, token: revealProviderToken(sp) }
  }

  /** 画像 / 脚本 Provider 的明文连接信息，仅主进程注入后端进程环境变量 */
  getScriptSecret() {
    const provider = this.get().scriptProvider
    return { mode: provider.mode, url: provider.url, token: revealProviderToken(provider) }
  }

  getProfileSecret() {
    const provider = this.get().profileProvider
    return { mode: provider.mode, url: provider.url, token: revealProviderToken(provider) }
  }

  /** 4 类 Analyzer 的明文连接信息，仅主进程注入后端进程环境变量 */
  getAnalyzerSecrets() {
    const providers = this.get().analyzerProviders
    return Object.fromEntries(
      Object.entries(providers).map(([kind, provider]) => [
        kind,
        { mode: provider.mode, url: provider.url, token: revealProviderToken(provider) },
      ]),
    )
  }

  /** 给渲染进程看的安全视图：画像 / 脚本 / 4 类 Analyzer / 证据策略，均不含明文 token */
  getAiPublic() {
    const cfg = this.get()
    return {
      scriptProvider: publicProvider(cfg.scriptProvider),
      profileProvider: publicProvider(cfg.profileProvider),
      analyzerProviders: Object.fromEntries(
        Object.entries(cfg.analyzerProviders).map(([kind, provider]) => [
          kind,
          publicProvider(provider),
        ]),
      ),
      evidence: { ...cfg.evidence },
    }
  }

  /** 批量写入多模态 / 画像 / 脚本配置；token 省略或空串表示保持原密文 */
  setAiConfig(payload = {}) {
    const current = this.get()
    const next = {
      scriptProvider: mergeProvider(current.scriptProvider, payload.scriptProvider),
      profileProvider: mergeProvider(current.profileProvider, payload.profileProvider),
      analyzerProviders: { ...current.analyzerProviders },
      evidence: { ...current.evidence },
    }
    const incomingAnalyzers =
      payload.analyzerProviders && typeof payload.analyzerProviders === 'object'
        ? payload.analyzerProviders
        : {}
    for (const kind of Object.keys(next.analyzerProviders)) {
      next.analyzerProviders[kind] = mergeProvider(
        next.analyzerProviders[kind],
        incomingAnalyzers[kind],
      )
    }
    if (payload.evidence && typeof payload.evidence === 'object') {
      const e = payload.evidence
      for (const key of ['maxUploadBytes', 'retentionDays', 'decayTauDays']) {
        const value = Number(e[key])
        if (e[key] !== undefined && Number.isFinite(value) && value >= 1) {
          next.evidence[key] = Math.trunc(value)
        }
      }
      if (typeof e.guardianConsentRequired === 'boolean') {
        next.evidence.guardianConsentRequired = e.guardianConsentRequired
      }
    }
    this.config = normalize({ ...current, ...next })
    this.persist()
    return this.getAiPublic()
  }

  markFirstRunDone() {
    if (!this.get().firstRun) return
    this.patch({ firstRun: false })
  }
}

module.exports = { ConfigStore, defaults, sealToken, revealToken, revealProviderToken }
