'use strict'

/**
 * 解析运行期资源路径。
 *
 * 打包后（electron-builder）：
 *   resources/pgsql    内置 PostgreSQL（bin/lib/share）
 *   resources/server   后端 dist + node_modules + prisma 迁移
 *   resources/web      前端构建产物
 * 开发时直接指向仓库内目录，改代码即可热重载后端。
 */
const fs = require('node:fs')
const path = require('node:path')

function firstExisting(candidates, label) {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  throw new Error(
    `未找到${label}。已尝试：\n${candidates.filter(Boolean).join('\n')}\n安装包可能不完整，请重新安装。`,
  )
}

function resolvePaths({ isPackaged, resourcesPath, appRoot }) {
  const repoRoot = appRoot
  // npm 包名用 windows/darwin/linux + 架构（注意不是 node 的 win32）
  const platformSlug = process.platform === 'win32' ? 'windows' : process.platform
  const pgCandidates = isPackaged
    ? [
        path.join(resourcesPath, 'pgsql'),
        path.join(resourcesPath, 'app.asar.unpacked', 'pgsql'),
      ]
    : [
        path.join(repoRoot, 'server', 'node_modules', '@embedded-postgres', `${platformSlug}-${process.arch}`, 'native'),
      ]

  const serverCandidates = isPackaged
    ? [path.join(resourcesPath, 'server')]
    : [path.join(repoRoot, 'server')]

  const webCandidates = isPackaged
    ? [path.join(resourcesPath, 'web')]
    : [path.join(repoRoot, 'dist')]

  return {
    pgRoot: firstExisting(pgCandidates, '内置数据库组件'),
    serverRoot: firstExisting(serverCandidates, '后端程序目录'),
    webDist: firstExisting(webCandidates, '前端构建产物'),
  }
}

module.exports = { resolvePaths }
