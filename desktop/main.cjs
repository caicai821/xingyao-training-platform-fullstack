'use strict'

/**
 * 星耀童行桌面版主进程。
 *
 * 启动顺序：
 *   内置 PostgreSQL（首次先 initdb）→ 建库 → 迁移 → 后端 Fastify → 打开窗口
 * 全部就绪前显示启动画面；任一步失败都弹出可读错误并指明日志位置，
 * 而不是让用户面对一个白屏。
 */
const path = require('node:path')
const fs = require('node:fs')
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')

const { ConfigStore } = require('./runtime/config.cjs')
const { resolvePaths } = require('./runtime/paths.cjs')
const db = require('./runtime/database.cjs')
const { runMigrations } = require('./runtime/migrate.cjs')
const { BackendProcess, httpGet } = require('./runtime/server.cjs')

const APP_NAME = '星耀童行'
const APP_ID = 'com.qicheng.xingyao'

app.setName(APP_NAME)
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

// 部分 Windows 环境（老旧显卡驱动、远程桌面、虚拟 GPU、受限沙箱）下 Chromium
// 的 GPU 进程会直接崩溃并带崩整个应用。这类表单/看板界面不需要硬件加速，
// 统一走软件渲染以换取稳定性。
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('disable-gpu-compositing')
app.commandLine.appendSwitch('disable-dev-shm-usage')
if (process.env.XINGYAO_NO_SANDBOX) {
  // 少数企业管控环境下 Chromium 沙箱无法初始化，可用环境变量临时关闭
  app.commandLine.appendSwitch('no-sandbox')
}

/**
 * 数据目录必须落在纯 ASCII 路径上。
 *
 * PostgreSQL 的 initdb.exe 在路径含中文时会以失败退出
 * （postgres 的 post-bootstrap 阶段报 invalid byte sequence），
 * 因此中文只用于界面展示，所有落盘路径统一走 ASCII。
 */
const userDataCandidates = [
  path.join(app.getPath('appData'), 'XingyaoTongxing'),
  path.join(process.env.ProgramData || 'C:\\ProgramData', 'XingyaoTongxing'),
]
const ASCII_DATA_DIR =
  userDataCandidates.find((candidate) => db.isAsciiPath(candidate)) || userDataCandidates[1]
try {
  fs.mkdirSync(ASCII_DATA_DIR, { recursive: true })
  app.setPath('userData', ASCII_DATA_DIR)
} catch {
  // 创建失败时退回默认目录，启动流程会给出明确错误
}

let config = null
let paths = null
let splash = null
let mainWindow = null
let backend = null
let dbHandle = null
let booting = false
let shuttingDown = false
let runtimeInfo = { serverPort: null, dbPort: null, logsDir: null }

/** 启动日志：既进内存，也写文件，出问题时用户可以直接把文件发过来 */
function createLogger(logsDir) {
  fs.mkdirSync(logsDir, { recursive: true })
  const file = path.join(logsDir, 'desktop.log')
  const write = (level, message) => {
    const line = `${new Date().toISOString()} [${level}] ${message}`
    try {
      fs.appendFileSync(file, `${line}\n`, 'utf8')
    } catch {
      // 日志写不进去不应该影响启动
    }
    if (!app.isPackaged || process.env.XINGYAO_DEBUG) {
      // eslint-disable-next-line no-console
      console.log(line)
    }
  }
  return {
    file,
    info: (message) => write('info', message),
    warn: (message) => write('warn', message),
    error: (message) => write('error', message),
  }
}

function setSplashStatus(text, detail) {
  if (!splash || splash.isDestroyed()) return
  const payload = JSON.stringify({ text, detail: detail || '' })
  splash.webContents
    .executeJavaScript(`window.setStatus && window.setStatus(${payload})`)
    .catch(() => undefined)
}

function createSplash() {
  splash = new BrowserWindow({
    width: 520,
    height: 320,
    frame: false,
    resizable: false,
    show: false,
    center: true,
    backgroundColor: '#0f1b18',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  splash.loadFile(path.join(__dirname, 'splash.html'))
  splash.once('ready-to-show', () => splash && splash.show())
}

function createMainWindow(url) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(url)
    mainWindow.show()
    return mainWindow
  }

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    title: APP_NAME,
    backgroundColor: '#f7f5f0',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // preload 仅用 contextBridge + ipcRenderer.invoke，均兼容沙箱
      sandbox: true,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => {
    if (splash && !splash.isDestroyed()) splash.close()
    splash = null
    mainWindow.show()
  })

  // 站外链接一律交给系统浏览器，避免应用窗口变成"浏览器里的浏览器"
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target) && !target.startsWith(currentOrigin())) {
      shell.openExternal(target)
      return { action: 'deny' }
    }
    return { action: 'allow' }
  })

  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(currentOrigin())) {
      event.preventDefault()
      // 只把 http/https 交给系统浏览器；file:、javascript: 等协议一律拒绝
      if (/^https?:\/\//i.test(target)) shell.openExternal(target)
    }
  })

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    dialog.showMessageBox({
      type: 'error',
      title: '页面异常',
      message: '界面进程异常退出',
      detail: `原因：${details.reason}。可以重新加载页面，若反复出现请把日志目录发给技术支持。`,
      buttons: ['重新加载', '退出'],
      defaultId: 0,
    }).then((result) => {
      if (result.response === 0 && mainWindow) mainWindow.reload()
      else app.quit()
    })
  })

  mainWindow.loadURL(url)
  return mainWindow
}

function currentOrigin() {
  return runtimeInfo.serverPort ? `http://127.0.0.1:${runtimeInfo.serverPort}` : ''
}

async function startStack() {
  const userData = app.getPath('userData')
  const logsDir = path.join(userData, 'logs')
  const log = createLogger(logsDir)
  runtimeInfo.logsDir = logsDir

  config = new ConfigStore(userData)
  config.load()
  paths = resolvePaths({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: path.join(__dirname, '..'),
  })

  log.info(`应用启动 v${app.getVersion()} packaged=${app.isPackaged}`)
  log.info(`数据库组件：${paths.pgRoot}`)
  log.info(`后端目录：${paths.serverRoot}`)

  const cfg = config.get()
  const dataDir = path.join(userData, 'pgdata')
  const uploadsDir = path.join(userData, 'uploads')
  fs.mkdirSync(uploadsDir, { recursive: true })

  // ---------- 1. 数据库 ----------
  // initdb 不能运行在含中文的路径下，先确保运行时目录是纯 ASCII
  setSplashStatus('正在准备内置数据库', '首次启动需要初始化数据目录')
  const pgRuntime = db.prepareRuntime({
    sourceRoot: paths.pgRoot,
    targetRoot: path.join(userData, 'pgsql'),
    version: app.getVersion(),
    log: (message) => {
      log.info(message)
      setSplashStatus('正在准备内置数据库', message)
    },
  })
  if (pgRuntime.copied) log.info(`已复制数据库组件到 ${pgRuntime.root}`)
  const pg = db.createPg(pgRuntime.root)

  let dbPort = cfg.database.port
  if (db.isClusterRunning(pg, dataDir)) {
    dbPort = db.runningPort(dataDir) || dbPort
    log.info(`检测到已运行的数据库实例，端口 ${dbPort}`)
  } else {
    db.ensureCluster({
      pg,
      dataDir,
      user: cfg.database.user,
      password: cfg.database.password,
      log: (message) => {
        log.info(message)
        setSplashStatus('正在初始化内置数据库', message)
      },
    })
    dbPort = await db.pickPort(cfg.database.port)
    config.patch({ database: { ...config.get().database, port: dbPort } })
    db.start({ pg, dataDir, port: dbPort, log: (message) => log.info(message) })
  }
  dbHandle = { pg, dataDir, log }
  runtimeInfo.dbPort = dbPort

  setSplashStatus('正在连接数据库', `端口 ${dbPort}`)
  const credentials = {
    port: dbPort,
    user: cfg.database.user,
    password: cfg.database.password,
  }
  try {
    await db.waitReady(paths.serverRoot, credentials, (message) => log.info(message))
  } catch (error) {
    const tail = db.readDiagnostics(dataDir)
    throw new Error(`${error.message}${tail ? `\n\n数据库日志：\n${tail}` : ''}`)
  }
  await db.ensureDatabase(paths.serverRoot, { ...credentials, database: cfg.database.name })
  log.info('数据库连接正常')

  // ---------- 2. 迁移 ----------
  setSplashStatus('正在检查数据表', '首次启动会创建全部数据表')
  const migrationsDir = path.join(paths.serverRoot, 'prisma', 'migrations')
  const migrationResult = await runMigrations({
    serverRoot: paths.serverRoot,
    connection: { ...credentials, database: cfg.database.name },
    migrationsDir,
    log: (message) => {
      log.info(message)
      setSplashStatus('正在升级数据结构', message)
    },
  })
  log.info(
    `迁移完成：新应用 ${migrationResult.applied.length} 个，跳过 ${migrationResult.skipped.length} 个`,
  )

  // ---------- 3. 后端 ----------
  setSplashStatus('正在启动后台服务', '首次启动较慢，请稍候')
  const serverPort = await db.pickPort(config.get().server.port)
  runtimeInfo.serverPort = serverPort
  config.patch({ server: { port: serverPort } })

  const scene = config.getSceneSecret()
  const serverEnv = {
    NODE_ENV: 'production',
    PORT: String(serverPort),
    HOST: '127.0.0.1',
    DATABASE_URL: `postgresql://${encodeURIComponent(cfg.database.user)}:${encodeURIComponent(
      cfg.database.password,
    )}@127.0.0.1:${dbPort}/${cfg.database.name}?schema=public&connection_limit=12`,
    CORS_ORIGINS: `http://127.0.0.1:${serverPort}`,
    PUBLIC_BASE_URL: `http://127.0.0.1:${serverPort}`,
    UPLOAD_DIR: uploadsDir,
    UPLOAD_SIGNING_SECRET: config.get().upload.signingSecret,
    WEB_DIST_DIR: paths.webDist,
    LOG_LEVEL: 'info',
    DOCS_ENABLED: 'false',
    COOKIE_SECURE: 'false',
    SESSION_SLIDING: 'true',
    ENABLE_TASK_RUNNER: 'true',
    TASK_POLL_INTERVAL_MS: '1000',
    PROVIDER_TIMEOUT_MS: '30000',
    // 3D 场景：指向 GPU 服务器上的混元世界适配器
    // 注意：这里不做「缺令牌就静默降级到 mock」的处理——否则界面显示「真实模型」，
    // 实际却产出演示资产，用户会误以为已经接通。配置不全时交给后端的
    // isProviderConfigured 判定，提交任务会明确返回 PROVIDER_NOT_CONFIGURED。
    SCENE_PROVIDER: scene.mode === 'real' ? 'real' : 'mock',
    SCENE_PROVIDER_URL: scene.url || '',
    SCENE_PROVIDER_TOKEN: scene.token || '',
    // 语言类能力当前为演示实现（界面已明确标注「演示数据」）
    SCRIPT_PROVIDER: 'mock',
    PROFILE_PROVIDER: 'mock',
  }

  backend = new BackendProcess({
    serverRoot: paths.serverRoot,
    env: serverEnv,
    logFile: path.join(logsDir, 'server.log'),
    onLog: (line) => {
      if (process.env.XINGYAO_DEBUG) console.log(`[server] ${line}`)
    },
  })
  backend.start()

  const baseUrl = `http://127.0.0.1:${serverPort}`
  await backend.waitHealthy(baseUrl)
  log.info(`后端就绪：${baseUrl}（3D 模式 ${serverEnv.SCENE_PROVIDER}）`)

  return baseUrl
}

async function boot() {
  if (booting) return
  booting = true
  createSplash()
  try {
    const url = await startStack()
    createMainWindow(url)
  } catch (error) {
    const message = error && error.message ? error.message : String(error)
    if (splash && !splash.isDestroyed()) splash.close()
    splash = null
    if (backend) {
      try {
        await backend.stop()
      } catch {
        // 尽力而为，避免遗留后端进程占用端口
      }
    }
    if (dbHandle) {
      try {
        db.stop(dbHandle)
      } catch {
        // 尽力而为
      }
    }
    dialog.showMessageBoxSync({
      type: 'error',
      title: '启动失败',
      message: '应用未能启动',
      detail: `${message}\n\n日志目录：${runtimeInfo.logsDir || app.getPath('userData')}`,
      buttons: ['退出'],
    })
    app.exit(1)
  } finally {
    booting = false
  }
}

async function restartBackend({ reason } = {}) {
  if (!config || !paths) throw new Error('应用尚未完成启动')
  const log = createLogger(path.join(app.getPath('userData'), 'logs'))
  log.info(`按请求重启后端：${reason || '未说明'}`)

  if (backend) await backend.stop()

  const cfg = config.get()
  const scene = config.getSceneSecret()
  const serverPort = runtimeInfo.serverPort
  backend = new BackendProcess({
    serverRoot: paths.serverRoot,
    env: {
      NODE_ENV: 'production',
      PORT: String(serverPort),
      HOST: '127.0.0.1',
      DATABASE_URL: `postgresql://${encodeURIComponent(cfg.database.user)}:${encodeURIComponent(
        cfg.database.password,
      )}@127.0.0.1:${runtimeInfo.dbPort}/${cfg.database.name}?schema=public&connection_limit=12`,
      CORS_ORIGINS: `http://127.0.0.1:${serverPort}`,
      PUBLIC_BASE_URL: `http://127.0.0.1:${serverPort}`,
      UPLOAD_DIR: path.join(app.getPath('userData'), 'uploads'),
      UPLOAD_SIGNING_SECRET: cfg.upload.signingSecret,
      WEB_DIST_DIR: paths.webDist,
      LOG_LEVEL: 'info',
      DOCS_ENABLED: 'false',
      COOKIE_SECURE: 'false',
      SESSION_SLIDING: 'true',
      ENABLE_TASK_RUNNER: 'true',
      TASK_POLL_INTERVAL_MS: '1000',
      PROVIDER_TIMEOUT_MS: '30000',
      SCENE_PROVIDER: scene.mode === 'real' ? 'real' : 'mock',
      SCENE_PROVIDER_URL: scene.url || '',
      SCENE_PROVIDER_TOKEN: scene.token || '',
      SCRIPT_PROVIDER: 'mock',
      PROFILE_PROVIDER: 'mock',
    },
    logFile: path.join(app.getPath('userData'), 'logs', 'server.log'),
  })
  backend.start()
  await backend.waitHealthy(`http://127.0.0.1:${serverPort}`)
  return { ok: true }
}

function registerIpc() {
  ipcMain.handle('desktop:info', () => ({
    appVersion: app.getVersion(),
    packaged: app.isPackaged,
    userData: app.getPath('userData'),
    logsDir: runtimeInfo.logsDir,
    serverPort: runtimeInfo.serverPort,
    dbPort: runtimeInfo.dbPort,
    platform: `${process.platform}-${process.arch}`,
    version: process.versions.electron,
  }))

  ipcMain.handle('desktop:scene-config:get', () => config.getScenePublic())

  ipcMain.handle('desktop:scene-config:set', async (_event, payload) => {
    const saved = config.setSceneProvider({
      mode: payload?.mode,
      url: payload?.url,
      token: payload?.token === undefined || payload?.token === '' ? undefined : payload.token,
    })
    await restartBackend({ reason: '更新 3D 服务配置' })
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload()
    return saved
  })

  ipcMain.handle('desktop:scene-config:test', async (_event, payload) => {
    const url = String(payload?.url || '').trim().replace(/\/$/, '')
    const token = payload?.token ? String(payload.token) : config.getSceneSecret().token
    if (!url) return { ok: false, message: '请先填写服务地址' }
    const health = url.replace(/\/api\/v1$/, '') + '/healthz'
    const startedAt = Date.now()
    const result = await httpGet(health, 6000)
    const elapsed = Date.now() - startedAt
    if (result.status === 0) {
      return {
        ok: false,
        message: `无法连接 ${health}，请确认服务器已启动、端口已放行（耗时 ${elapsed}ms）`,
      }
    }
    let parsed = null
    try {
      parsed = JSON.parse(result.body)
    } catch {
      parsed = null
    }
    if (result.status === 200) {
      return {
        ok: true,
        message: `连接成功（${elapsed}ms）`,
        detail: parsed ? JSON.stringify(parsed) : result.body.slice(0, 300),
      }
    }
    if (result.status === 401) {
      return { ok: false, message: '服务可达，但 Token 校验失败（HTTP 401），请核对访问令牌' }
    }
    return { ok: false, message: `服务返回 HTTP ${result.status}`, detail: result.body.slice(0, 300) }
  })

  ipcMain.handle('desktop:open-logs', async () => {
    const dir = runtimeInfo.logsDir || path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
    return dir
  })

  ipcMain.handle('desktop:open-external', async (_event, url) => {
    if (/^https?:\/\//i.test(String(url))) await shell.openExternal(String(url))
  })

  ipcMain.handle('desktop:restart-backend', async () => restartBackend({ reason: '手动重启' }))
}

// ------------------------------ 生命周期 ------------------------------

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    registerIpc()
    boot()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && runtimeInfo.serverPort) {
        createMainWindow(`http://127.0.0.1:${runtimeInfo.serverPort}`)
      }
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  if (shuttingDown) return
  shuttingDown = true
  event.preventDefault()

  const finish = () => {
    try {
      if (dbHandle) db.stop(dbHandle)
    } catch {
      // 尽力而为
    }
    app.exit(0)
  }

  if (backend) {
    backend.stop().then(finish).catch(finish)
    setTimeout(finish, 12000)
  } else {
    finish()
  }
})
