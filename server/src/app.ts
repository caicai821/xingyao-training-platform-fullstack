import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { Prisma, PrismaClient } from '@prisma/client'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import Fastify from 'fastify'
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod'
import { loadConfig, type AppConfig } from './config/env.js'
import { createRequireAuth, requireRole } from './middleware/auth.js'
import { createProviders, type Providers } from './providers/index.js'
import { activityRoutes } from './routes/activities.js'
import { authRoutes } from './routes/auth.js'
import { bootstrapRoutes } from './routes/bootstrap.js'
import { evidenceRoutes } from './routes/evidence.js'
import { goalRoutes } from './routes/goals.js'
import { healthRoutes } from './routes/health.js'
import { learnerRoutes } from './routes/learners.js'
import { modelSettingsRoutes } from './routes/modelSettings.js'
import { neuroRoutes } from './routes/neuro.js'
import { fnirsRoutes } from './routes/fnirs.js'
import { profileRoutes } from './routes/profiles.js'
import { sceneRoutes } from './routes/scenes.js'
import { scriptRoutes } from './routes/scripts.js'
import { uploadRoutes } from './routes/uploads.js'
import { workspaceRoutes } from './routes/workspace.js'
import { startTaskRunner, type RunnerLogger } from './services/taskRunner.js'
import { ModelSettings } from './services/modelSettings.js'
import { reweightStoredProfiles } from './services/profilePipeline.js'
import {
  AppError,
  forbidden,
  isAppError,
} from './utils/errors.js'
import type { RouteDeps } from './routes/types.js'

/** 桌面版静态资源用到的 MIME 表（覆盖前端构建产物与 3D 模型） */
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.spz': 'application/octet-stream',
  '.ply': 'application/octet-stream',
  '.sog': 'application/octet-stream',
  '.splat': 'application/octet-stream',
  '.ksplat': 'application/octet-stream',
  '.zip': 'application/zip',
}

export interface BuildAppOptions {
  config?: AppConfig
  prisma?: PrismaClient
  providers?: Providers
  startRunner?: boolean
  logger?: boolean
}

export async function buildApp(options: BuildAppOptions = {}) {
  const config = options.config ?? loadConfig()
  const ownsPrisma = !options.prisma
  const prisma =
    options.prisma ??
    new PrismaClient({
      datasources: { db: { url: config.databaseUrl } },
      log: config.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
    })

  if (ownsPrisma) {
    try {
      await prisma.$connect()
    } catch (error) {
      throw new Error(
        `数据库连接失败，请检查 DATABASE_URL 与数据库服务：${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
  }

  const providers = options.providers ?? createProviders(config)
  // 桌面版由 Electron 主进程管理模型配置，通过环境变量传给本地后端。
  const modelSettings = process.env.ELECTRON_RUN_AS_NODE === '1' ? undefined : new ModelSettings({ config, providers })
  const allowedOrigins = new Set(config.corsOrigins)
  try {
    allowedOrigins.add(new URL(config.publicBaseUrl).origin)
  } catch {
    // PUBLIC_BASE_URL is validated by config; ignore parsing edge cases.
  }

  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : {
            level: config.logLevel,
            redact: [
              'req.headers.cookie',
              'req.headers.authorization',
              'res.headers["set-cookie"]',
            ],
          },
    genReqId: () => randomUUID(),
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: config.trustProxy,
  })
  if (ownsPrisma) {
    const updated = await reweightStoredProfiles(prisma, config.fusionDecayTauDays)
    if (updated) app.log.info({ updated }, '已按新版来源权重重算当前画像')
  }

  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  await app.register(cookie)
  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true)
        return
      }
      callback(null, false)
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  })
  // 生产启用 CSP：内联主题脚本以 sha256 哈希放行（哈希对 index.html 与构建产物实测一致，
  // 改动该内联脚本后需重新计算）；开发模式 Vite 注入 react-refresh 内联脚本，保持关闭。
  // 注意：生产若显式开启 DOCS_ENABLED，Swagger UI 的内联初始化脚本会被 CSP 拦截。
  await app.register(helmet, {
    contentSecurityPolicy:
      config.nodeEnv === 'production'
        ? {
            useDefaults: false,
            directives: {
              'default-src': ["'self'"],
              'script-src': [
                "'self'",
                // Spark 在同源 Worker 中编译 WebAssembly 用于读取 SPZ。
                "'wasm-unsafe-eval'",
                "'sha256-+be/zlAuL79xNtieVvyjQ+ySLWXc8BYYP5s+Qe5NDjc='",
              ],
              'style-src': ["'self'", "'unsafe-inline'"],
              'img-src': ["'self'", 'data:', 'blob:'],
              'media-src': ["'self'", 'blob:'],
              'font-src': ["'self'", 'data:'],
              'connect-src': ["'self'", ...config.corsOrigins],
              'worker-src': ["'self'", 'blob:'],
              'object-src': ["'none'"],
              'base-uri': ["'self'"],
              'form-action': ["'self'"],
              'frame-ancestors': ["'none'"],
            },
          }
        : false,
    crossOriginResourcePolicy: false,
  })
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
  })
  await app.register(multipart, {
    limits: {
      fileSize: Math.max(config.maxUploadBytes, config.maxEvidenceUploadBytes),
      files: 1,
      fields: 12,
    },
  })

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id)
    const origin = request.headers.origin
    if (origin && !allowedOrigins.has(origin)) {
      throw forbidden('请求来源不在允许列表中')
    }
  })

  if (config.docsEnabled) {
    await app.register(swagger, {
      openapi: {
        openapi: '3.0.3',
        info: {
          title: '启澄 · 3D 场景辅助训练系统 API',
          version: '0.1.0',
          description:
            '学员档案 → 能力画像 → 训练目标 → 训练脚本 → 场景任务 → 场景资产。除健康检查与登录外，所有接口均要求登录（HttpOnly Cookie 会话）。',
        },
        servers: [{ url: config.publicBaseUrl }],
        components: {
          securitySchemes: {
            cookieAuth: {
              type: 'apiKey',
              in: 'cookie',
              name: config.sessionCookieName,
            },
          },
        },
      },
      transform: jsonSchemaTransform,
    })
    await app.register(swaggerUi, {
      routePrefix: '/api/docs',
      uiConfig: { docExpansion: 'list', deepLinking: true },
    })
  }

  // 桌面版：同一个端口同时提供 API 与前端静态资源，页面与接口同源，
  // Cookie 会话无需跨域处理。WEB_DIST_DIR 未设置或目录不存在时保持纯 API 模式。
  //
  // 这里不用 @fastify/static：它依赖 ESM-only 的 @fastify/send，
  // 在 Electron 内置的 Node 20 上会抛 ERR_REQUIRE_ESM，自己托管更可控。
  const webDistDir = config.webDistDir
  const webIndexFile = webDistDir ? path.join(webDistDir, 'index.html') : undefined
  const serveWeb = Boolean(webIndexFile && existsSync(webIndexFile))

  if (serveWeb && webDistDir && webIndexFile) {
    const rootDir = path.resolve(webDistDir)

    const resolveAsset = (requestUrl: string): string | null => {
      let pathname = requestUrl.split('?')[0].split('#')[0]
      try {
        pathname = decodeURIComponent(pathname)
      } catch {
        return null
      }
      if (pathname === '/' || pathname === '') return null
      const candidate = path.resolve(rootDir, `.${pathname}`)
      // 阻止 ../ 穿越到 dist 之外
      if (candidate !== rootDir && !candidate.startsWith(`${rootDir}${path.sep}`)) return null
      return candidate
    }

    app.get('/*', async (request, reply) => {
      const pathname = request.url.split('?')[0]
      if (pathname.startsWith('/api')) {
        return reply.code(404).send({
          error: { code: 'NOT_FOUND', message: `未找到接口 ${request.method} ${request.url}` },
          requestId: request.id,
        })
      }

      const asset = resolveAsset(request.url)
      if (asset && existsSync(asset) && statSync(asset).isFile()) {
        const ext = path.extname(asset).toLowerCase()
        // 带哈希的构建产物可长期缓存
        const immutable = /[\\/]assets[\\/]/.test(asset)
        return reply
          .type(MIME_TYPES[ext] ?? 'application/octet-stream')
          .header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
          .send(createReadStream(asset))
      }

      const wantsHtml = (request.headers.accept ?? '').includes('text/html')
      if (wantsHtml || pathname === '/') {
        return reply
          .type('text/html; charset=utf-8')
          .header('Cache-Control', 'no-cache')
          .send(createReadStream(webIndexFile))
      }

      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: `未找到资源 ${request.url}` },
        requestId: request.id,
      })
    })
  }

  const deps: RouteDeps = {
    prisma,
    get config() { return modelSettings?.runtime.config ?? config },
    get providers() { return modelSettings?.runtime.providers ?? providers },
    requireAuth: createRequireAuth(prisma, config),
    requireAdminRole: requireRole('ADMIN'),
  }

  app.setNotFoundHandler((request, reply) => {
    return reply.code(404).send({
      error: {
        code: 'NOT_FOUND',
        message: `未找到接口 ${request.method} ${request.url}`,
      },
      requestId: request.id,
    })
  })

  app.setErrorHandler((error, request, reply) => {
    const requestId = request.id

    if (isAppError(error)) {
      if (error.statusCode >= 500) {
        request.log.error({ err: error, code: error.code }, 'request failed')
      }
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
        requestId,
      })
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = (error.validation ?? []).map((issue) => ({
        path: issue.instancePath,
        message: issue.message,
      }))
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: details[0]?.message
            ? `请求参数校验失败：${details[0].message}`
            : '请求参数校验失败',
          details,
        },
        requestId,
      })
    }

    const errorCode = (error as { code?: string }).code
    if (errorCode === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({
        error: { code: 'UPLOAD_TOO_LARGE', message: '上传文件超过大小限制' },
        requestId,
      })
    }
    if (errorCode === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      return reply.code(415).send({
        error: {
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: '文件上传请求必须使用 multipart/form-data',
        },
        requestId,
      })
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return reply.code(409).send({
          error: { code: 'CONFLICT', message: '数据已存在，违反唯一性约束' },
          requestId,
        })
      }
      if (error.code === 'P2025') {
        return reply.code(404).send({
          error: { code: 'NOT_FOUND', message: '记录不存在或已被删除' },
          requestId,
        })
      }
      if (error.code === 'P2003') {
        return reply.code(409).send({
          error: { code: 'CONFLICT', message: '存在关联数据，无法完成该操作' },
          requestId,
        })
      }
    }

    if (errorCode === 'RATE_LIMITED' || (error as { statusCode?: number }).statusCode === 429) {
      return reply.code(429).send({
        error: { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试' },
        requestId,
      })
    }

    const statusCode = (error as { statusCode?: number }).statusCode
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: {
          code: (errorCode as string) ?? 'REQUEST_ERROR',
          message: (error as Error).message,
        },
        requestId,
      })
    }

    request.log.error({ err: error }, 'unhandled request error')
    return reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: '服务器内部错误，请稍后重试',
      },
      requestId,
    })
  })


  const routePlugins = [
    healthRoutes,
    bootstrapRoutes,
    authRoutes,
    learnerRoutes,
    profileRoutes,
    goalRoutes,
    scriptRoutes,
    sceneRoutes,
    uploadRoutes,
    activityRoutes,
    workspaceRoutes,
    evidenceRoutes,
    neuroRoutes,
    fnirsRoutes,
  ]

  for (const plugin of routePlugins) {
    await app.register(async (scope) => plugin(scope, deps), { prefix: '/api/v1' })
  }
  if (modelSettings) {
    await app.register(async (scope) => modelSettingsRoutes(scope, deps, modelSettings), { prefix: '/api/v1' })
  }

  let stopRunner: (() => Promise<void>) | undefined
  if (options.startRunner ?? config.enableTaskRunner) {
    stopRunner = startTaskRunner(
      prisma,
      config,
      providers,
      app.log as unknown as RunnerLogger,
    )
  }

  app.addHook('onClose', async () => {
    // 先等在途 tick 结束再断库，否则 Runner 的在途查询会因连接关闭报错。
    await stopRunner?.()
    if (ownsPrisma) await prisma.$disconnect()
  })

  return app
}

export type { AppError }
