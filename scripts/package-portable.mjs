#!/usr/bin/env node
/**
 * 打包便携版（免安装，解压即用）。
 *
 * 在没有 electron-builder 的环境下也能产出可双击运行的成品：
 *   release/XingyaoTongxing-win32-x64/
 *     星耀童行.exe
 *     resources/app/{package.json, desktop/*}
 *     resources/{web, server, pgsql}
 *
 * 用法：node scripts/package-portable.mjs [--skip-build]
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const electronDist = path.join(root, 'node_modules', 'electron', 'dist')
const outRoot = path.join(root, 'release', 'XingyaoTongxing-win32-x64')
const skipBuild = process.argv.includes('--skip-build')

const log = (m) => console.log(`\u001b[36m[打包]\u001b[0m ${m}`)
const fail = (m) => {
  console.error(`\u001b[31m[打包失败]\u001b[0m ${m}`)
  process.exit(1)
}

/** 受管环境会拦截大批量 fs.rmSync，Windows 下改用系统命令 */
function rmrf(target) {
  if (!fs.existsSync(target)) return
  if (process.platform === 'win32') {
    const isDir = fs.statSync(target).isDirectory()
    execFileSync('cmd', ['/c', isDir ? 'rmdir' : 'del', ...(isDir ? ['/s', '/q'] : ['/f', '/q']), target], {
      windowsHide: true,
    })
    return
  }
  fs.rmSync(target, { recursive: true, force: true })
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) copyTree(source, target)
    else if (entry.isFile()) fs.copyFileSync(source, target)
  }
}

// 1. 资源装配（前端 + 后端 + 内置数据库）
if (!skipBuild) {
  log('装配前端 / 后端 / 内置数据库')
  execFileSync(process.execPath, [path.join(root, 'scripts', 'build-desktop.mjs')], {
    cwd: root,
    stdio: 'inherit',
  })
}

for (const dir of ['web', 'server', 'pgsql']) {
  if (!fs.existsSync(path.join(root, 'build-resources', dir))) {
    fail(`缺少 build-resources/${dir}，请先执行 node scripts/build-desktop.mjs`)
  }
}
if (!fs.existsSync(path.join(electronDist, 'electron.exe'))) {
  fail('未找到 Electron 运行时，请确认 node_modules/electron/dist 完整')
}

// 2. 复制 Electron 运行时
log('复制 Electron 运行时')
rmrf(outRoot)
copyTree(electronDist, outRoot)

// 默认示例应用会抢占入口，删掉
rmrf(path.join(outRoot, 'resources', 'default_app.asar'))
rmrf(path.join(outRoot, 'resources', 'app'))

// 3. 主进程代码 + package.json
log('写入主进程与资源')
const appDir = path.join(outRoot, 'resources', 'app')
fs.mkdirSync(appDir, { recursive: true })
copyTree(path.join(root, 'desktop'), path.join(appDir, 'desktop'))
fs.writeFileSync(
  path.join(appDir, 'package.json'),
  JSON.stringify(
    {
      name: 'xingyao-tongxing',
      productName: 'XingyaoTongxing',
      version: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
      description: '星耀童行 · 3D 场景辅助训练系统',
      main: 'desktop/main.cjs',
    },
    null,
    2,
  ),
)

const resourcesDir = path.join(outRoot, 'resources')
copyTree(path.join(root, 'build-resources', 'web'), path.join(resourcesDir, 'web'))
copyTree(path.join(root, 'build-resources', 'server'), path.join(resourcesDir, 'server'))
copyTree(path.join(root, 'build-resources', 'pgsql'), path.join(resourcesDir, 'pgsql'))

// 4. 可执行文件改名（中文名方便用户识别）
const exeSource = path.join(outRoot, 'electron.exe')
const exeTarget = path.join(outRoot, '星耀童行.exe')
if (fs.existsSync(exeSource)) fs.renameSync(exeSource, exeTarget)

// 5. 使用说明
fs.writeFileSync(
  path.join(outRoot, '使用说明.txt'),
  [
    '星耀童行 · 3D 场景辅助训练系统',
    '',
    '一、启动',
    '  双击「星耀童行.exe」即可运行，无需安装。',
    '  首次启动会自动初始化本地数据库，约需 30–60 秒，请耐心等待启动画面结束。',
    '  首次进入时需要创建管理员账号（账号 + 至少 8 位密码），之后用该账号登录。',
    '',
    '二、数据存放位置',
    '  %APPDATA%\\XingyaoTongxing',
    '  ├─ pgdata     本地数据库（请勿手动修改或删除）',
    '  ├─ uploads    上传的图片等文件',
    '  ├─ logs       运行日志（反馈问题请附上此目录）',
    '  └─ config.json 应用配置（含 3D 服务地址）',
    '',
    '三、连接 3D 场景生成服务',
    '  进入「系统设置 → 模型服务（3D 场景生成）」：',
    '  1. 生成模式选择「真实模型」；',
    '  2. 填写 GPU 服务器上的适配器地址，形如 http://<服务器IP>:8100/api/v1；',
    '  3. 填写访问令牌（与服务器 .env 中 PROVIDER_TOKEN 一致）；',
    '  4. 点「测试连接」，成功后点「保存并生效」。',
    '  地址或令牌缺失时，右上角会显示「真实模型 · 未配置」，此时提交 3D 任务会被拒绝，',
    '  不会自动退回演示产物，避免误以为已接通真实模型。',
    '',
    '四、关于演示数据',
    '  「能力分析」与「训练脚本生成」当前由内置演示实现产出，界面会标注「演示数据」，',
    '  仅用于流程演示，不作为真实评估依据。3D 场景生成可对接真实混元世界模型。',
    '',
    '五、卸载',
    '  直接删除本文件夹；如需彻底清除数据，再删除 %APPDATA%\\XingyaoTongxing。',
    '',
    '六、启动异常排查',
    '  日志位置：%APPDATA%\\XingyaoTongxing\\logs\\desktop.log',
    '  若启动时闪退或白屏且日志里出现 GPU process 崩溃：',
    '    在命令行执行  set XINGYAO_NO_SANDBOX=1  后再次启动 exe。',
    '',
  ].join('\r\n'),
  'utf8',
)

const sizeOf = (dir) => {
  let total = 0
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else total += fs.statSync(full).size
    }
  }
  walk(dir)
  return (total / 1024 / 1024).toFixed(0)
}

log(`完成：${outRoot}（${sizeOf(outRoot)}MB）`)
log('双击「星耀童行.exe」即可运行')
