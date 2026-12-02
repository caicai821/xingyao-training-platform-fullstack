#!/usr/bin/env node
/**
 * 将 Qoder 在本项目上的对话历史导出为 Markdown，供 Codex 等其他 AI 编程工具阅读。
 *
 * 数据来源：~/.qoder-cn/projects/<编码后的工作区路径>/<sessionId>.jsonl
 * 输出：docs/agent-history/qoder/（已在 .gitignore 中忽略，不会提交）
 *   sessions/YYYY-MM-DD_<sid8>.md  每个会话一份（标准版：问答全文 + 工具调用一行摘要）
 *   INDEX.md                       会话索引（倒序）
 *   memory/                        Qoder 长期记忆（用户偏好与经验）
 *
 * 用法：node scripts/export-qoder-history.mjs [--out <目录>] [--since YYYY-MM-DD] [--include-auto] [--no-memory]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const qoderHome = path.join(os.homedir(), '.qoder-cn')
const projectsDir = path.join(qoderHome, 'projects')

const { values: args } = parseArgs({
  options: {
    out: { type: 'string' },
    since: { type: 'string' },
    'include-auto': { type: 'boolean', default: false },
    'no-memory': { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
})

if (args.help) {
  console.log(`用法：node scripts/export-qoder-history.mjs [选项]

选项：
  --out <目录>       输出目录（默认 docs/agent-history/qoder）
  --since <日期>     只导出该日期（YYYY-MM-DD，本地时区）及之后的会话
  --include-auto     包含 RepoWiki 等自动生成的模板会话（默认跳过）
  --no-memory        不复制 Qoder 长期记忆（memory/ 目录）
  --help             显示本帮助`)
  process.exit(0)
}

const outDir = path.resolve(root, args.out ?? path.join('docs', 'agent-history', 'qoder'))
const sessionsDir = path.join(outDir, 'sessions')

const log = (m) => console.log(`\u001b[36m[导出]\u001b[0m ${m}`)
const fail = (m) => {
  console.error(`\u001b[31m[导出失败]\u001b[0m ${m}`)
  process.exit(1)
}

/** Qoder 自动生成的模板会话（RepoWiki 批量任务等），默认不导出 */
const AUTO_PROMPT_PATTERNS = [
  /^The following is the core objective of the document:/,
  /^Parent document structure tree:/,
  /^Output only the first level document structure\./,
  /^Repository: /,
  /^Module: /,
  /^# L2 — Module tree outline/,
  /^# Repository context \(starting point\)/,
  /^\*\*IMPORTANT: You MUST respond in zh-CN/,
]

const pad = (n) => String(n).padStart(2, '0')
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const fmtDateTime = (d) => `${fmtDate(d)} ${fmtTime(d)}`

function toDate(ts) {
  if (ts == null) return null
  const d = typeof ts === 'number' ? new Date(ts) : new Date(ts)
  return Number.isNaN(d.getTime()) ? null : d
}

/** 把项目路径编码成 Qoder 的工作区目录名：C:\Users\a → C--Users-a */
function encodeProjectPath(p) {
  return p.replace(/[:\\/]/g, '-')
}

function findWorkspaceDirs() {
  const names = [encodeProjectPath(root)]
  const alias = path.join(os.homedir(), 'Desktop', path.basename(root))
  if (alias !== root) names.push(encodeProjectPath(alias))
  const dirs = []
  for (const name of names) {
    const full = path.join(projectsDir, name)
    if (fs.existsSync(full) && !dirs.includes(full)) dirs.push(full)
  }
  return dirs
}

function blocksText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n\n')
}

const DETAIL_KEYS = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'skill', 'prompt']

function summarizeToolUse(block) {
  const name = block.name || 'unknown'
  const input = block.input && typeof block.input === 'object' ? block.input : {}
  let detail = ''
  if (typeof input.toolName === 'string' && input.toolName.trim()) {
    detail = input.toolName
  } else {
    for (const key of DETAIL_KEYS) {
      const v = input[key]
      if (typeof v === 'string' && v.trim()) {
        detail = v
        break
      }
      if (Array.isArray(v) && v.length) {
        detail = v.join(' ')
        break
      }
    }
  }
  if (!detail) {
    try {
      detail = JSON.stringify(input)
    } catch {
      detail = ''
    }
  }
  detail = detail.replace(/\s+/g, ' ').trim()
  if (detail.length > 120) detail = `${detail.slice(0, 120)}…`
  return detail ? `- [${name}] ${detail}` : `- [${name}]`
}

/** 逐行解析一个会话 JSONL，返回标准版所需的条目序列与元信息 */
function parseSession(file) {
  const sid = path.basename(file, '.jsonl')
  const raw = fs.readFileSync(file, 'utf8')
  let title = null
  let cwd = null
  let branch = null
  let badLines = 0
  const parts = []

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    let o
    try {
      o = JSON.parse(line)
    } catch {
      badLines++
      continue
    }
    if (o.type === 'custom-title' && typeof o.customTitle === 'string') {
      title = o.customTitle.trim()
      continue
    }
    if (o.type === 'system' && o.subtype === 'compact_boundary') {
      parts.push({ kind: 'compact', ts: o.timestamp })
      continue
    }
    if (o.type === 'user' && o.message && o.message.role === 'user') {
      if (o.isSidechain) continue
      if (!o.origin || o.origin.kind !== 'human') continue
      let text = o.humanInput && typeof o.humanInput.text === 'string' ? o.humanInput.text : ''
      if (!text.trim()) text = blocksText(o.message.content)
      if (!text.trim()) continue
      if (!cwd && o.cwd) cwd = o.cwd
      if (!branch && o.gitBranch) branch = o.gitBranch
      parts.push({ kind: 'user', ts: o.timestamp, text })
      continue
    }
    if (o.type === 'assistant' && o.message) {
      if (o.isSidechain) continue
      const content = o.message.content
      const text = blocksText(content).trim()
      const tools = Array.isArray(content)
        ? content.filter((b) => b && b.type === 'tool_use').map(summarizeToolUse)
        : []
      if (!text && tools.length === 0) continue
      parts.push({ kind: 'assistant', ts: o.timestamp, text, tools })
    }
  }

  const users = parts.filter((p) => p.kind === 'user')
  const assistants = parts.filter((p) => p.kind === 'assistant')
  const toolCount = assistants.reduce((n, p) => n + p.tools.length, 0)
  const timed = parts.map((p) => toDate(p.ts)).filter(Boolean)
  const start = timed[0] ?? null
  const end = timed[timed.length - 1] ?? start

  return {
    sid,
    file,
    title,
    cwd,
    branch,
    parts,
    users,
    userCount: users.length,
    assistantCount: assistants.length,
    toolCount,
    start,
    end,
    badLines,
  }
}

function isAutoSession(session) {
  const first = session.users[0]?.text.trim() ?? ''
  return AUTO_PROMPT_PATTERNS.some((re) => re.test(first))
}

function sessionTitle(session) {
  if (session.title) return session.title
  const first = session.users[0]?.text.trim() ?? ''
  const firstLine = first.split('\n').find((l) => l.trim()) ?? ''
  const clean = firstLine.replace(/^#+\s*/, '').trim()
  return clean.length > 60 ? `${clean.slice(0, 60)}…` : clean || '（无标题会话）'
}

/** 密钥/口令脱敏，返回 [文本, 命中次数] */
function sanitize(text) {
  let count = 0
  const sub = (re, replacer) => {
    text = text.replace(re, (...m) => {
      count++
      return replacer(...m)
    })
  }
  sub(/sk-[A-Za-z0-9_-]{8,}/g, () => 'sk-***')
  sub(
    /((?:api[_-]?key|access[_-]?key|secret|token|password|passwd)\s*["']?\s*[=:]\s*["']?)([A-Za-z0-9_\-./~+=]{8,})/gi,
    (m, prefix) => `${prefix}***`,
  )
  sub(/(postgres(?:ql)?:\/\/[^:@\s/]+:)[^@\s]+(@)/gi, (m, prefix, suffix) => `${prefix}***${suffix}`)
  // 工具摘要截断后连接串可能缺少 @host，单独兜底
  sub(/(postgres(?:ql)?:\/\/[^:@\s/]+:)[^\s"'`,;@)]+/gi, (m, prefix) => `${prefix}***`)
  sub(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, (m, prefix) => `${prefix}***`)
  sub(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, () => 'eyJ***')
  return [text, count]
}

function formatDuration(start, end) {
  if (!start || !end) return '—'
  const minutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000))
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

function renderSession(session) {
  const lines = []
  lines.push(`# ${sessionTitle(session)}`)
  lines.push('')
  lines.push('> Qoder 会话导出（标准版）：保留用户提问与 AI 回复全文；thinking、工具原始输出、图片/附件已省略，工具调用仅保留一行摘要。')
  lines.push('')
  lines.push(`- 会话 ID：\`${session.sid}\``)
  if (session.start) lines.push(`- 时间：${fmtDateTime(session.start)} ~ ${fmtTime(session.end)}（本地时间）`)
  if (session.cwd) lines.push(`- 工作目录：\`${session.cwd}\``)
  if (session.branch) lines.push(`- Git 分支：\`${session.branch}\``)
  lines.push(
    `- 规模：用户 ${session.userCount} 条 / 助手 ${session.assistantCount} 条 / 工具调用 ${session.toolCount} 次`,
  )
  lines.push(`- 来源：\`${session.file}\``)
  lines.push('')
  lines.push('---')
  lines.push('')

  let acc = null
  const flushAssistant = () => {
    if (!acc) return
    const when = acc.ts ? ` · ${fmtTime(acc.ts)}` : ''
    lines.push(`## 助手${when}`)
    lines.push('')
    for (const text of acc.texts) {
      lines.push(text)
      lines.push('')
    }
    if (acc.tools.length) {
      lines.push(...acc.tools)
      lines.push('')
    }
    acc = null
  }

  for (const part of session.parts) {
    if (part.kind === 'assistant') {
      if (!acc) acc = { ts: toDate(part.ts), texts: [], tools: [] }
      if (part.text) acc.texts.push(part.text)
      acc.tools.push(...part.tools)
      continue
    }
    flushAssistant()
    if (part.kind === 'user') {
      const when = toDate(part.ts)
      lines.push(`## 用户${when ? ` · ${fmtTime(when)}` : ''}`)
      lines.push('')
      lines.push(part.text.trim())
      lines.push('')
    } else {
      lines.push('> [会话压缩点] 此前的上下文已被系统压缩为摘要。')
      lines.push('')
    }
  }
  flushAssistant()

  return lines.join('\n')
}

function main() {
  const workspaceDirs = findWorkspaceDirs()
  if (workspaceDirs.length === 0) {
    fail(`未找到本项目的 Qoder 会话目录（预期位于 ${projectsDir}，请确认已在 Qoder 中打开过该项目）`)
  }

  const seen = new Set()
  const sessions = []
  let totalFiles = 0
  for (const dir of workspaceDirs) {
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.jsonl')) continue
      totalFiles++
      const sid = name.slice(0, -'.jsonl'.length)
      if (seen.has(sid)) continue
      seen.add(sid)
      const file = path.join(dir, name)
      try {
        sessions.push(parseSession(file))
      } catch (err) {
        console.warn(`  ! 跳过无法读取的会话 ${name}: ${err.message}`)
      }
    }
  }

  const since = args.since ? String(args.since) : null
  let skippedAuto = 0
  let skippedEmpty = 0
  let skippedSince = 0
  const exported = []
  let redactedTotal = 0

  fs.mkdirSync(sessionsDir, { recursive: true })
  for (const name of fs.readdirSync(sessionsDir)) {
    if (/^\d{4}-\d{2}-\d{2}_[0-9a-f]{8}\.md$/.test(name)) fs.unlinkSync(path.join(sessionsDir, name))
  }

  for (const session of sessions) {
    if (session.users.length === 0) {
      skippedEmpty++
      continue
    }
    if (!args['include-auto'] && isAutoSession(session)) {
      skippedAuto++
      continue
    }
    const date = session.start ? fmtDate(session.start) : fmtDate(fs.statSync(session.file).mtime)
    if (since && date < since) {
      skippedSince++
      continue
    }
    const [markdown, redacted] = sanitize(renderSession(session))
    redactedTotal += redacted
    const fileName = `${date}_${session.sid.slice(0, 8)}.md`
    fs.writeFileSync(path.join(sessionsDir, fileName), markdown, 'utf8')
    exported.push({ ...session, date, fileName, redacted })
  }

  exported.sort((a, b) => (a.start && b.start ? b.start - a.start : 0))

  const totalUsers = exported.reduce((n, s) => n + s.userCount, 0)
  const totalAssistants = exported.reduce((n, s) => n + s.assistantCount, 0)
  const totalTools = exported.reduce((n, s) => n + s.toolCount, 0)

  const index = []
  index.push('# Qoder 会话历史索引')
  index.push('')
  index.push(`- 导出时间：${fmtDateTime(new Date())}（本地时间）`)
  index.push(`- 项目根目录：\`${root}\``)
  index.push(`- 数据来源：${workspaceDirs.map((d) => `\`${d}\``).join('、')}`)
  index.push(
    `- 原始会话：${totalFiles} 个；已导出 ${exported.length} 个` +
      `（跳过自动生成 ${skippedAuto} 个、无人类提问 ${skippedEmpty} 个${since ? `、早于 ${since} 的 ${skippedSince} 个` : ''}）`,
  )
  index.push(`- 导出规模：用户消息 ${totalUsers} 条 / 助手回复 ${totalAssistants} 条 / 工具调用 ${totalTools} 次`)
  index.push(`- 脱敏：命中 ${redactedTotal} 处（密钥/口令/连接串已替换为 ***）`)
  index.push('')
  index.push('> 标准版导出：保留问答全文；thinking、工具原始输出、图片/附件已省略。')
  index.push('> 阅读顺序建议：先看 `HANDOFF.md`，再按需打开本索引中最近的 2~3 个会话。')
  index.push('')
  index.push('| 日期 | 标题 | 用户 | 助手 | 工具 | 时长 | 会话文件 |')
  index.push('|---|---|--:|--:|--:|--:|---|')
  for (const s of exported) {
    const title = sessionTitle(s).replace(/\|/g, '\\|')
    index.push(
      `| ${s.date} | ${title} | ${s.userCount} | ${s.assistantCount} | ${s.toolCount} | ${formatDuration(s.start, s.end)} | [${s.sid.slice(0, 8)}](sessions/${encodeURI(s.fileName)}) |`,
    )
  }
  index.push('')
  fs.writeFileSync(path.join(outDir, 'INDEX.md'), index.join('\n'), 'utf8')

  let memoryCount = 0
  const memorySrc = path.join(qoderHome, 'memory')
  if (!args['no-memory'] && fs.existsSync(memorySrc)) {
    const memoryOut = path.join(outDir, 'memory')
    fs.mkdirSync(memoryOut, { recursive: true })
    for (const name of fs.readdirSync(memoryOut)) {
      if (name.endsWith('.md')) fs.unlinkSync(path.join(memoryOut, name))
    }
    for (const name of fs.readdirSync(memorySrc)) {
      if (!name.endsWith('.md')) continue
      fs.copyFileSync(path.join(memorySrc, name), path.join(memoryOut, name))
      memoryCount++
    }
  }

  log(`导出完成：${exported.length} 个会话 → ${path.relative(root, outDir)}`)
  log(`用户消息 ${totalUsers} 条 / 助手回复 ${totalAssistants} 条 / 工具调用 ${totalTools} 次，脱敏 ${redactedTotal} 处`)
  if (memoryCount) log(`已复制长期记忆 ${memoryCount} 个文件 → memory/`)
  log(`跳过：自动生成 ${skippedAuto} 个，无人类提问 ${skippedEmpty} 个${since ? `，早于 ${since} 的 ${skippedSince} 个` : ''}`)
  if (skippedAuto > 0 && !args['include-auto']) log('如需包含自动生成会话，追加 --include-auto')
}

try {
  main()
} catch (err) {
  fail(err.stack || err.message)
}
