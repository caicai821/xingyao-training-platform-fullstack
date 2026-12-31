import fs from 'node:fs'
import path from 'node:path'

/** 解析 PowerShell 7 可执行文件：优先启动器传入的路径，其次常见安装位置，最后交给 PATH。 */
export function resolvePwshCommand(env = process.env) {
  const explicit = (env.XINGYAO_PWSH_EXE || '').trim()
  if (explicit && fs.existsSync(explicit)) return explicit

  if (process.platform === 'win32') {
    const roots = [env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)']].filter(Boolean)
    for (const root of roots) {
      const candidate = path.join(root, 'PowerShell', '7', 'pwsh.exe')
      if (fs.existsSync(candidate)) return candidate
    }
    if (env.LOCALAPPDATA) {
      const candidate = path.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'pwsh.exe')
      if (fs.existsSync(candidate)) return candidate
    }
    return 'pwsh.exe'
  }

  return 'pwsh'
}
