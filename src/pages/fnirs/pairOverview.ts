import type { Quality } from '@/services/fnirs'

type Curve = (number | null)[]
type Reading = { value: number | null; reason: string | null; curve: Curve }
type Item = 'REST' | 'STAR' | 'MEMORY'
type Wave = Omit<Quality['waves'][number], 'reference' | 'referenceCount'> & { curve: Curve }
type Channel = Pick<
  Quality,
  'channel' | 'source' | 'detector' | 'level' | 'included' | 'excluded' | 'reasons' | 'validRatio'
> & {
  waves: Wave[]
  metrics: { item: Item; count: number; components: Reading[] }[]
}
type Visit = {
  time: string
  age: number
  mode: 'REST' | 'TASK' | 'UNKNOWN'
  source: string
  eyes: string
  posture: string
  scope: string
  rule: string
  version: string
  advice: boolean
  trials?: Trial[]
  baseline: number
  axis: Record<Signal, Curve>
  channels: Channel[]
  segments: { segment: number; seconds: number; channels: number; good: number }[]
}
type Pair<T> = [T, T]
export type PairNarrative = {
  source?: 'qwen' | 'rule'
  model?: string | null
  overview?: string | null
  signal?: string | null
  task?: string | null
  advice?: string | null
}
export type PairDocument = {
  name: string
  code?: string
  records: Pair<Visit>
  template: string
  narrative?: PairNarrative | null
}

const items = { REST: '静息', STAR: '寻找星星', MEMORY: '图形记忆' }
const modes = { REST: '静息态', TASK: '任务态', UNKNOWN: '信号复核' }
const components = ['氧合血红蛋白', '脱氧血红蛋白', '总血红蛋白']
const hb = ['HbO', 'HbR', 'HbT']
const ink = ['#195192', '#a34b17']
const esc = (v: string) => v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const ch = (id: number) => 'CH' + String(id).padStart(2, '0')
const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (s: string) => {
  const d = new Date(s)
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}　${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
const finite = (v: unknown): v is number => Number.isFinite(v)
const percent = (v?: number | null) => (finite(v) ? +(100 * v).toFixed(1) + '%' : '—')
const fmt = (v?: number | null, digits = 4) => {
  if (!finite(v)) return '—'
  if (v && (Math.abs(v) < 0.5 * 10 ** -digits || Math.abs(v) > 999)) return v.toExponential(1)
  return v.toFixed(digits)
}
const signed = (v: number | null) => (finite(v) && v > 0 ? '+' : '') + fmt(v)
const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = values.slice().sort((a, b) => a - b)
  const k = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[k] : (sorted[k - 1] + sorted[k]) / 2
}
const status = ['良好', '需关注', '不可用', '待判断', '已排除']
const level = (q?: Channel) =>
  q?.excluded
    ? 4
    : q?.level === 'GOOD' && q.included
      ? 0
      : q?.level === 'REVIEW'
        ? 1
        : q?.level === 'BAD'
          ? 2
          : 3
const path = (q: Channel) => `S${q.source}-D${q.detector}`
const postureText = (v: string) => (v === 'SITTING' ? '坐位' : v === 'SUPINE' ? '仰卧' : '—')
const eyesText = (v: string) => (v === 'CLOSED' ? '闭眼' : v === 'OPEN' ? '睁眼' : '—')

function table(labels: string[], rows: (string | number)[][]) {
  return `<table><thead><tr>${labels.map((v) => `<th>${v}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}
function key(i: number) {
  return `<b class="k k${i}">${i === 0 ? '前次' : '后次'}</b>`
}
function pairValues(a: string, b: string) {
  return `<div class="values"><span>${a}</span><span>${b}</span></div>`
}
function narrativeBlock(value?: string | null) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return ''
  return text
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${esc(line)}</p>`)
    .join('')
}

type Signal = 'light' | 'rest' | 'task'
type Line = { time: Curve; values: Curve }
const domains = { light: [-10, 0], rest: [0, 300], task: [-5, 20] }
const axisLabel = (v: number) => (v !== 0 && Math.abs(v) < 0.001 ? v.toExponential(1) : String(+v.toFixed(4)))

// 两次记录共用同一纵轴。刻度向外取整，原始光强不强制从零开始，浓度变化保留零线。
function vertical(lines: Line[], light: boolean) {
  let lo = Infinity,
    hi = -Infinity
  for (const { values } of lines)
    for (const v of values) {
      if (!finite(v)) continue
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
  if (!finite(lo)) return null
  if (!light) {
    lo = Math.min(lo, 0)
    hi = Math.max(hi, 0)
  }
  const span = hi - lo || Math.abs(hi) * 0.01 || 0.002
  const step = Math.pow(10, Math.floor(Math.log10(span)) - 1)
  return [Math.floor((lo - span * 0.04) / step) * step, Math.ceil((hi + span * 0.04) / step) * step]
}

// 窗口内每个有限样本生成一个 SVG 顶点，无抽点、平滑或插值。中断处重新起笔。
function waveform(records: Pair<Visit>, values: Curve[], kind: Signal) {
  const lines = records.map((r, i) => ({ time: r.axis[kind], values: values[i] }))
  const range = vertical(lines, kind === 'light')
  if (!range) return '<div class="empty">无有效信号</div>'
  const [low, high] = range
  const [start, end] = domains[kind]
  const light = kind === 'light'
  const w = 940,
    h = 196,
    left = 77,
    right = w - 19,
    top = 9,
    bottom = h - 28
  const x = (t: number) => left + ((t - start) / (end - start)) * (right - left)
  const y = (v: number) => top + ((high - v) / (high - low)) * (bottom - top)
  const grid = []
  const ticks = light
    ? [-10, -5, 0]
    : kind === 'task'
      ? [-5, 0, 5, 10, 15, 20]
      : [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300]
  for (const t of ticks) {
    const mark = kind === 'task' && t === 0
    grid.push(
      `<path stroke="${mark ? '#888888' : '#d9d9d9'}" stroke-width="${mark ? 1.45 : 1}" d="M${x(t)} ${top}V${bottom}"/>`,
    )
    grid.push(
      `<text class="${kind === 'rest' && t % 60 ? 'minor' : 'tick'}" x="${x(t)}" y="${h - 3}" text-anchor="${t === end ? 'end' : 'middle'}">${t}</text>`,
    )
  }
  const middle = low < 0 && high > 0 ? 0 : (low + high) / 2
  for (const v of [low, high, middle]) {
    const yy = y(v)
    grid.push(`<path d="M${left} ${yy}H${right}" stroke="${v === 0 ? '#999999' : '#d9d9d9'}"/>`)
    if (v !== middle || (yy - top > 16 && bottom - yy > 16)) {
      const label = axisLabel(v)
      const fit = label.length >= 9 ? `textLength="${left - 7}" lengthAdjust="spacingAndGlyphs"` : ''
      grid.push(`<text x="${left - 5}" y="${yy + 5}" ${fit} text-anchor="end">${label}</text>`)
    }
  }
  if (kind === 'task') {
    grid.unshift(
      `<rect x="${x(5)}" y="${top}" width="${right - x(5)}" height="${bottom - top}" fill="#f2f2f2"/>`,
    )
  }
  const paths = lines.map(({ time, values }, i) => {
    if (!values.length) return ''
    if (time.length !== values.length) throw Error('时间点与波形点数不一致')
    let d = '',
      move = true,
      count = 0
    const dots = []
    for (let j = 0; j < values.length; j++) {
      const t = time[j],
        v = values[j]
      if (!finite(t) || !finite(v)) {
        move = true
        continue
      }
      const xx = x(t).toFixed(3),
        yy = y(v).toFixed(3)
      d += (move ? 'M' : 'L') + xx + ' ' + yy
      if (move && !finite(values[j + 1]))
        dots.push(`<circle cx="${xx}" cy="${yy}" r="1.35" fill="${ink[i]}"/>`)
      move = false
      count++
    }
    if (!count) return ''
    const sw = 2 * (i === 0 ? 1.15 : 1)
    return `<path class="line-${i}" data-samples="${count}" fill="none" stroke="${ink[i]}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round" d="${d}"/>${dots.join('')}`
  })
  return `<svg class="large" data-signal="${kind}" data-bounds="${low},${high}" viewBox="0 0 ${w} ${h}" fill="#444444" font-size="14" preserveAspectRatio="none">${grid.join('')}${paths.join('')}</svg>`
}

type PairRow = { id: number; a?: Channel; b?: Channel }
function pairChannels(records: Pair<Visit>) {
  const ids = [...new Set(records.flatMap((r) => r.channels.map((q) => q.channel)))].sort((a, b) => a - b)
  return ids.map((id) => {
    const [a, b] = records.map((r) => r.channels.find((q) => q.channel === id))
    return { id, a, b }
  })
}

function metricGroup(rows: PairRow[], item: Item, index: number, comparable: boolean) {
  const channels = rows.map(({ a, b, id }) => {
    const read = (q?: Channel) => q?.metrics.find((m) => m.item === item)?.components[index]
    const x = read(a),
      y = read(b)
    const samePath = a && b && path(a) === path(b)
    const change =
      comparable && samePath && level(a) === 0 && level(b) === 0 && finite(x?.value) && finite(y?.value)
        ? y.value - x.value
        : null
    return { id, x, y, change }
  })
  const valid = channels.filter((q) => q.change !== null)
  const numbers = valid.map((q) => q.change).filter(finite)
  const max = valid.slice().sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!))[0]
  return {
    item,
    index,
    channels,
    max,
    count: valid.length,
    before: median(channels.map((q) => q.x?.value).filter(finite)),
    after: median(channels.map((q) => q.y?.value).filter(finite)),
    delta: median(numbers),
    up: numbers.filter((x) => x > 0).length,
    down: numbers.filter((x) => x < 0).length,
  }
}
type Group = ReturnType<typeof metricGroup>

type Trial = {
  key: string
  task: 'STAR' | 'MEMORY'
  expected: 'PRESS' | 'WAIT'
  outcome: '命中' | '漏按' | '误按' | '正确等待'
  reactionMs: number | null
}

// 只比较两次都独立完成、指令相同的题。速度只看两次都命中的同一批题。
function taskPair(records: Pair<Visit>, task: Trial['task']) {
  const [a, b] = records.map((r) => (r.trials ?? []).filter((t) => t.task === task))
  const pairs = a.flatMap((x) => {
    const y = b.find((t) => t.key === x.key && t.expected === x.expected)
    return y ? [[x, y]] : []
  })
  if (!pairs.length) return null
  const timed = pairs.filter((p) => p.every((t) => t.outcome === '命中' && finite(t.reactionMs)))
  const press = pairs.filter((p) => p[0].expected === 'PRESS').length
  const wait = pairs.length - press
  const [before, after] = [0, 1].map((i) => {
    const misses = pairs.filter((p) => p[i].outcome === '漏按').length
    const errors = pairs.filter((p) => p[i].outcome === '误按').length
    const time = median(timed.map((p) => p[i].reactionMs).filter(finite))
    return {
      misses,
      errors,
      correct: pairs.length - misses - errors,
      time: time === null ? null : Math.round(time),
    }
  })
  const miss = after.misses - before.misses,
    error = after.errors - before.errors
  const change = (x: number, word: string) =>
    x === 0 ? word + '次数相同' : (x > 0 ? '多' : '少') + word + Math.abs(x) + '次'
  const details = [press ? change(miss, '漏按') : '', wait ? change(error, '误按') : ''].filter(Boolean)
  const speed = before.time === null || after.time === null ? null : after.time - before.time
  const timing =
    speed === null
      ? ''
      : speed === 0
        ? '，反应时间相同'
        : '，反应' + (speed < 0 ? '快' : '慢') + '了' + Math.abs(speed) + '毫秒'
  const score =
    after.correct === before.correct
      ? '两次都做对 ' + after.correct + ' 题'
      : '做对的题从 ' + before.correct + ' 道变为 ' + after.correct + ' 道'
  const finding = items[task] + '时，' + score + timing + '。' + details.join('、') + '。'
  let meaning = ''
  if (error > 0)
    meaning =
      task === 'STAR'
        ? '这次看到圆形时，有更多次没等住就按了。'
        : '这次看到相邻的不同图形时，按键次数增加了。'
  else if (miss > 0)
    meaning = task === 'STAR' ? '这次有更多星星没被按到。' : '这次更容易漏掉连续出现的相同图形。'
  else if (error < 0 || miss < 0)
    meaning = task === 'STAR' ? '这次按规则做对的题更多。' : '这次判断相邻图形是否相同，做对的题更多。'
  else meaning = after.correct === pairs.length ? '两次可比的题都做对了。' : '两次出错的次数相同。'
  if (speed !== null && speed < 0 && after.correct === before.correct && error > 0)
    meaning += '速度快了，准确率没变。'
  if (speed !== null && speed < 0 && after.correct < before.correct)
    meaning += '虽然按得更快，做对的题反而少了。'
  const practice =
    task === 'STAR'
      ? error > 0 || (error === 0 && miss <= 0 && after.errors > 0)
        ? '把星星和圆形卡片混在一起。每翻一张，先说出形状，只有看到星星才拍手。记下看到圆形时拍了几次。'
        : '每次翻一张卡片，请孩子看到星星就拍手。先慢慢翻，记下出现了几颗星星、漏掉几颗。'
      : error > 0 || (error === 0 && miss <= 0 && after.errors > 0)
        ? '并排放两张图卡，让孩子说出相同还是不同。只有相同才拍手，记下不同时误拍了几次。'
        : '翻一张卡片让孩子说出图形，盖住后再翻下一张。和上一张相同才拍手，记下漏掉了几对。'
  const rows = [before, after].map((v, i) => [
    key(i),
    v.correct + '/' + pairs.length,
    press ? v.misses + '/' + press : '—',
    wait ? v.errors + '/' + wait : '—',
    v.time === null ? '—' : v.time + ' 毫秒（' + timed.length + '题）',
  ])
  const roundOf = (value: string) => value.split('/')[1] ?? ''
  const rounds = [...new Set(pairs.map((p) => roundOf(p[0].key)))]
    .sort((x, y) => Number(x) - Number(y))
    .map((round) => {
      const list = pairs.filter((p) => roundOf(p[0].key) === round)
      const correct = [0, 1].map(
        (i) =>
          list.length -
          list.filter((p) => p[i].outcome === '漏按').length -
          list.filter((p) => p[i].outcome === '误按').length,
      )
      return { round, total: list.length, before: correct[0], after: correct[1] }
    })
  return { task, rows, rounds, finding, meaning, practice, before, after, total: pairs.length }
}

function pairRange(before: number | null, after: number | null) {
  if (finite(before) && finite(after)) return `前次 ${fmt(before)} → 后次 ${fmt(after)} µmol/L`
  if (finite(before)) return `前次 ${fmt(before)} µmol/L，后次未做此项`
  if (finite(after)) return `前次未做此项，后次 ${fmt(after)} µmol/L`
  return '两次均无有效数据'
}

function incomparableReason(records: Pair<Visit>) {
  const [a, b] = records
  return a.mode === 'UNKNOWN' || b.mode === 'UNKNOWN'
    ? '测评模式未经确认'
    : a.mode !== b.mode
      ? '一次为静息、一次为任务，指标含义不同'
      : '测评条件、年龄组或分析版本不同'
}

function visitCard(r: Visit, i: number) {
  return `<div class="visit ${i === 0 ? 'before' : 'after'}">
    <span class="tag">${i === 0 ? '前次' : '后次'}</span>
    <strong>${stamp(r.time)}</strong>
    <em>${modes[r.mode]} · ${r.age} 岁 · ${postureText(r.posture)} · ${eyesText(r.eyes)}</em>
  </div>`
}

function conditionsTable(records: Pair<Visit>) {
  return table(
    ['记录', '采集时间', '模式', '年龄', '姿势', '状态', '基线', '分析依据'],
    records.map((r, i) => [
      key(i),
      stamp(r.time),
      modes[r.mode],
      r.age + ' 岁',
      postureText(r.posture),
      eyesText(r.eyes),
      finite(r.baseline) ? r.baseline + ' s' : '—',
      esc(r.rule || '—') + ' · ' + esc(r.version || '—'),
    ]),
  )
}

function hboSummary(groups: Group[], comparable: boolean) {
  const visible = groups.filter(
    (g) => g.index === 0 && (finite(g.before) || finite(g.after) || g.count),
  )
  if (!visible.length) return ''
  return (
    `<h2>氧合血红蛋白概况<span>单位 µmol/L</span></h2>` +
    table(
      ['项目', '可比通道', '前次中位数', '后次中位数', ...(comparable ? ['差值中位数', '升高 / 降低'] : [])],
      visible.map((g) => [
        g.item === 'REST' ? '静息波动' : items[g.item] + '响应',
        comparable ? g.count : '—',
        fmt(g.before),
        fmt(g.after),
        ...(comparable ? [g.count ? signed(g.delta) : '—', g.count ? g.up + ' / ' + g.down : '—'] : []),
      ]),
    )
  )
}

function overviewPage(
  records: Pair<Visit>,
  groups: Group[],
  comparable: boolean,
  paired: NonNullable<ReturnType<typeof taskPair>>[],
  channels: PairRow[],
  narrative?: PairNarrative | null,
) {
  const [a, b] = records
  const findings: string[] = []
  const active = [...new Set(groups.filter((g) => g.count || finite(g.before) || finite(g.after)).map((g) => g.item))]
  for (const item of active) {
    const g = groups.find((v) => v.item === item && v.index === 0 && (v.count || finite(v.before) || finite(v.after)))
    if (!g) continue
    const label = item === 'REST' ? '静息波动' : items[item] + '任务'
    if (comparable && g.count) {
      findings.push(
        `<div class="finding-item"><b>${label}</b><p>氧合血红蛋白中位数由 ${fmt(g.before)} 变为 ${fmt(g.after)} µmol/L（${signed(g.delta)}）；${g.up} 个通道升高、${g.down} 个降低。</p></div>`,
      )
    } else if (finite(g.before) || finite(g.after)) {
      findings.push(
        `<div class="finding-item"><b>${label}</b><p>${pairRange(g.before, g.after)}，条件不一致，未计算差值。</p></div>`,
      )
    }
  }
  for (const t of paired) {
    const time = (x: number | null) => (x == null ? '—' : x + ' 毫秒')
    findings.push(
      `<div class="finding-item"><b>${items[t.task]}</b><p>做对 ${t.before.correct}/${t.total} → ${t.after.correct}/${t.total}，反应时间 ${time(t.before.time)} → ${time(t.after.time)}。</p></div>`,
    )
  }
  if (comparable && records.some((r) => r.mode === 'TASK') && !paired.length) {
    findings.push(
      '<div class="finding-item"><b>答题表现</b><p>两次没有可以配对的独立作答记录，本次未比较答题表现。</p></div>',
    )
  }
  const good = records.map((r) => r.channels.filter((q) => level(q) === 0).length)
  const concerns = b.channels.filter((q) => level(q) !== 0).length
  findings.push(
    `<div class="finding-item"><b>采集质量</b><p>前次、后次分别有 ${good[0]}、${good[1]} 个通道质量良好${concerns ? `；后次有 ${concerns} 个通道需复核` : ''}。</p></div>`,
  )
  const overviewNarrative = narrativeBlock(narrative?.overview)
  const summary = hboSummary(groups, comparable)
  const content = `
    <h1>近红外脑功能测评对比报告</h1>
    <div class="visit-pair">${visitCard(a, 0)}<span class="visit-arrow">→</span>${visitCard(b, 1)}</div>
    <p class="callout ${comparable ? 'ok' : 'warn'}">${
      comparable ? '两次测评条件一致，以下结果可直接比较。' : `${incomparableReason(records)}，仅并列展示，未计算差值。`
    }</p>
    ${overviewNarrative ? `<div class="narrative-card"><b>综合解读</b>${overviewNarrative}</div>` : ''}
    <h2>核心发现<span>${channels.length} 个测量通道</span></h2>
    <div class="findings">${findings.join('')}</div>
    ${summary}
    <h2>测评条件<span>条件一致方可计算差值</span></h2>
    ${conditionsTable(records)}`
  return { title: '报告概览', cls: 'overview', content }
}

function taskPage(
  paired: NonNullable<ReturnType<typeof taskPair>>[],
  missing: Item[],
  narrative?: PairNarrative | null,
) {
  const rules = { STAR: '看到星星拍手，看到圆形等待', MEMORY: '和上一张图形相同才拍手' }
  const taskNarrative = narrativeBlock(narrative?.task)
  const blocks = paired
    .map((t) => {
      const rounds = t.rounds.length
        ? `<p class="round-line">分轮做对（前次 → 后次）：${t.rounds
            .map(
              (r) =>
                `第 ${r.round || '—'} 轮 ${r.before}/${r.total} → ${r.after}/${r.total}`,
            )
            .join('　·　')}</p>`
        : ''
      return `<article class="task-block">
      <div class="block-head"><h2>${items[t.task]}</h2><span>${rules[t.task]}</span></div>
      <p class="task-finding">${esc(t.finding)}</p>
      <p class="task-meaning">${esc(t.meaning)}</p>
      ${table(['记录', '做对 / 总题', '漏按 / 应按', '误按 / 应等', '反应时间'], t.rows)}
      ${rounds}
    </article>`
    })
    .join('')
  const missingNote = missing.length
    ? `<p class="callout">${missing.map((x) => items[x]).join('、')}缺少两次都能比较的独立作答，暂不判断。</p>`
    : ''
  const content = `
    <h1>孩子做题时的表现</h1>
    ${blocks}
    ${taskNarrative ? `<div class="narrative-card"><b>综合解读</b>${taskNarrative}</div>` : ''}
    ${missingNote}
    <p class="method">只统计两次都独立完成、规则相同的题；反应时间取两次都命中的题。</p>`
  return { title: '孩子做题时的表现', cls: 'task', content }
}

function extremes(g: Group) {
  const valid = g.channels.filter((q) => q.change !== null)
  if (!valid.length) return null
  const up = valid.reduce((a, b) => (b.change! > a.change! ? b : a))
  const down = valid.reduce((a, b) => (b.change! < a.change! ? b : a))
  return { up: up.change! > 0 ? up : null, down: down.change! < 0 ? down : null }
}

function insightCard(item: Item, groups: Group[], comparable: boolean) {
  const subtitle =
    item === 'REST' ? '安静时的波动大小（标准差）' : items[item] + '时相对开始前的反应'
  const rows = groups
    .filter((g) => g.item === item)
    .map((g) => {
      const label = components[g.index] + ' ' + hb[g.index]
      if (comparable && g.count) {
        const unchanged = g.count - g.up - g.down
        const extra = unchanged > 0 ? `、${unchanged} 个不变` : ''
        const ext = extremes(g)
        const detail = ext
          ? [
              ext.up ? `升高最多 ${ch(ext.up.id)} ${signed(ext.up.change)}` : '',
              ext.down ? `降低最多 ${ch(ext.down.id)} ${signed(ext.down.change)}` : '',
            ]
              .filter(Boolean)
              .join('，')
          : ''
        return `<div class="insight-row"><b>${label}</b><p>前次 ${fmt(g.before)} → 后次 ${fmt(g.after)} µmol/L，差值 ${signed(g.delta)}；${g.count} 个可比位置中 ${g.up} 个升高、${g.down} 个降低${extra}。${detail ? detail + '。' : ''}</p></div>`
      }
      if (finite(g.before) || finite(g.after))
        return `<div class="insight-row"><b>${label}</b><p>${pairRange(g.before, g.after)}；未计算差值。</p></div>`
      return `<div class="insight-row"><b>${label}</b><p>两次没有足够的有效指标。</p></div>`
    })
    .join('')
  return `<article class="insight-card"><h2>${item === 'REST' ? '静息波动' : items[item] + '任务响应'}<span>${subtitle}</span></h2>${rows}</article>`
}

function extremeTable(item: Item, groups: Group[]) {
  const list = groups.filter((g) => g.item === item && (g.count || finite(g.before) || finite(g.after)))
  if (!list.length) return ''
  const rows = list.map((g) => {
    const ext = extremes(g)
    return [
      components[g.index] + ' ' + hb[g.index],
      ext?.up ? ch(ext.up.id) : '—',
      ext?.up ? signed(ext.up.change) : '—',
      ext?.down ? ch(ext.down.id) : '—',
      ext?.down ? signed(ext.down.change) : '—',
    ]
  })
  return `<h2>各分量通道极值<span>${item === 'REST' ? '静息波动' : items[item] + '响应'} · 可比通道内最大升高与最大降低</span></h2>${table(
    ['分量', '升高最多通道', '差值', '降低最多通道', '差值'],
    rows,
  )}`
}

function deltaMatrix(item: Item, groups: Group[]) {
  const g = groups.find((v) => v.item === item && v.index === 0)
  if (!g || !g.count || !g.channels.length) return ''
  const cells = g.channels
    .map(({ id, change }) => {
      if (!finite(change))
        return `<div class="delta-cell na"><b>${ch(id)}</b><span>—</span></div>`
      return `<div class="delta-cell"><b>${ch(id)}</b><span>${signed(change)}</span></div>`
    })
    .join('')
  return `<h2>各通道氧合血红蛋白差值<span>${item === 'REST' ? '静息波动' : items[item] + '响应'} · 后次减前次 · µmol/L</span></h2>
    <div class="delta-wrap"><div class="delta-grid">${cells}</div></div>`
}

function numbers(groups: Group[], comparable: boolean) {
  const visible = groups.filter((g) => finite(g.before) || finite(g.after) || g.count)
  if (!visible.length) return ''
  return table(
    ['指标', '可比通道', '前次中位数', '后次中位数', ...(comparable ? ['差值中位数', '升高 / 降低'] : [])],
    visible.map((g) => [
      (g.item === 'REST' ? '静息波动' : items[g.item] + '响应') + ' · ' + components[g.index] + ' ' + hb[g.index],
      comparable ? g.count : '—',
      fmt(g.before),
      fmt(g.after),
      ...(comparable ? [g.count ? signed(g.delta) : '—', g.count ? g.up + ' / ' + g.down : '—'] : []),
    ]),
  )
}

function signalPage(
  records: Pair<Visit>,
  groups: Group[],
  comparable: boolean,
  narrative?: PairNarrative | null,
) {
  const visible = groups.filter((g) => finite(g.before) || finite(g.after) || g.count)
  const active = [...new Set(visible.map((g) => g.item))]
  const parts = ['<h1>血氧信号对比</h1>']
  if (!comparable) {
    parts.push(
      `<p class="callout warn">${incomparableReason(records)}，仅并列显示，未计算差值。</p>`,
    )
  }
  if (!visible.length) {
    parts.push('<p class="callout">两次没有足够的有效血氧数据可供比较。</p>')
  } else {
    parts.push(`<h2>血红蛋白指标<span>单位 µmol/L</span></h2>`)
    parts.push(numbers(visible, comparable))
    parts.push(`<div class="insights">${active.map((item) => insightCard(item, visible, comparable)).join('')}</div>`)
    if (comparable)
      for (const item of active) {
        parts.push(extremeTable(item, groups))
        const matrix = deltaMatrix(item, groups)
        if (matrix) parts.push(matrix)
      }
  }
  const signalNarrative = narrativeBlock(narrative?.signal)
  if (signalNarrative) {
    parts.push('<h2>这对孩子意味着什么？</h2>')
    parts.push(`<div class="narrative-card"><b>综合解读</b>${signalNarrative}</div>`)
  }
  return { title: '血氧信号对比', cls: 'signal', content: parts.join('') }
}

function lineValues(row: Group['channels'][number]) {
  return (
    pairValues(fmt(row.x?.value), fmt(row.y?.value)) +
    (row.change === null ? '' : `<strong>${signed(row.change)}</strong>`)
  )
}

function focusPage(records: Pair<Visit>, rows: PairRow[], groups: Group[], item: Item) {
  const itemGroups = groups.filter((g) => g.item === item)
  const best = itemGroups
    .filter((g) => g.max)
    .sort((a, b) => Math.abs(b.max!.change!) - Math.abs(a.max!.change!))[0]
  if (!best?.max) return null
  const row = rows.find((q) => q.id === best.max!.id)
  if (!row) return null
  const panels = itemGroups
    .map((g) => {
      const r = g.channels.find((q) => q.id === row.id)
      if (!r) return ''
      return `<figure><figcaption><b>${components[g.index]} ${hb[g.index]}</b>${lineValues(r)}</figcaption>${waveform(
        records,
        [r.x?.curve ?? [], r.y?.curve ?? []],
        item === 'REST' ? 'rest' : 'task',
      )}</figure>`
    })
    .join('')
  const lead =
    best.max.change === 0
      ? `${ch(row.id)} 的${components[best.index]}两次结果相同。`
      : `${item === 'REST' ? '安静时' : items[item] + '时'}，${ch(row.id)} 的${components[best.index]}${item === 'REST' ? '波动' : '响应'}变化最大：由 ${fmt(best.max.x?.value)} ${best.max.change! > 0 ? '升至' : '降至'} ${fmt(best.max.y?.value)} µmol/L，差值 ${signed(best.max.change)}。`
  const top = best.channels
    .filter((q) => q.change !== null)
    .slice()
    .sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!))
    .slice(0, 8)
  const topTable = top.length
    ? `<h2>变化较大的通道<span>${components[best.index]} ${hb[best.index]} · 按差值绝对值排序</span></h2>${table(
        ['通道', '光路', '前次', '后次', '差值', '前次质量', '后次质量'],
        top.map((q) => {
          const pair = rows.find((r) => r.id === q.id)
          const link =
            pair?.a && pair?.b && path(pair.a) === path(pair.b)
              ? path(pair.a)
              : (pair?.a ? path(pair.a) : '—') + ' / ' + (pair?.b ? path(pair.b) : '—')
          const beforeLevel = pair?.a ? status[level(pair.a)] : '—'
          const afterLevel = pair?.b ? status[level(pair.b)] : '—'
          return [
            ch(q.id),
            link,
            fmt(q.x?.value),
            fmt(q.y?.value),
            signed(q.change),
            beforeLevel,
            afterLevel,
          ]
        }),
      )}`
    : ''
  const legend = records.map((r, i) => `<div>${key(i)}　${stamp(r.time)}</div>`).join('')
  const content = `<h1>重点通道波形 · ${item === 'REST' ? '静息波动' : items[item]}</h1>
    <div class="legend">${legend}</div>
    <p class="reason">${lead}</p>
    <div class="enlarged">${panels}</div>
    ${topTable}`
  return { title: `重点通道波形 · ${item === 'REST' ? '静息波动' : items[item]}`, cls: 'focus', content }
}

function qualityTable(records: Pair<Visit>) {
  const kinds = status
    .map((_, i) => i)
    .filter((i) => i !== 4 || records.some((r) => r.channels.some((q) => q.excluded)))
  return table(
    ['记录', '采集时间', ...kinds.map((i) => status[i])],
    records.map((r, i) => [
      key(i),
      stamp(r.time),
      ...kinds.map((k) => r.channels.filter((q) => level(q) === k).length),
    ]),
  )
}

function qualitySummary(records: Pair<Visit>) {
  return table(
    ['光强', '可用通道', '光强低', '光强高', '有缺失', '突变', '变异系数中位数'],
    [730, 808, 850].map((w) => {
      const waves = records.map((r) => r.channels.flatMap((q) => q.waves.filter((v) => v.wave === w)))
      const count = (has: (v: Wave) => boolean) => waves.map((list) => list.filter(has).length).join(' / ')
      const cv = waves.map((list) => median(list.map((t) => t.cv).filter(finite)))
      return [
        w + ' nm',
        count((v) => v.usable),
        ...(['low', 'high', 'missing', 'jumps'] as const).map((k) => count((v) => v[k] > 0)),
        cv.map((v) => (v === null ? '—' : fmt(v, 2) + '%')).join(' / '),
      ]
    }),
  )
}

function channelCell({ id, a, b }: PairRow) {
  const before = level(a),
    after = level(b)
  const short = ['良', '复核', '差', '待', '排']
  const change = before === after ? status[after] : short[before] + '→' + short[after]
  return `<div class="cell q${after}">
    <div class="num"><b>${ch(id)}</b><span class="state${before === after ? '' : ' changed'}">${change}</span></div>
    <div class="values"><span>${percent(a?.validRatio)}</span><span>${percent(b?.validRatio)}</span></div>
  </div>`
}

function qualityAction(q?: Channel) {
  if (!q) return ''
  if (q.waves.some((w) => w.low || w.high)) return '复测前检查探头位置、贴合和遮光'
  const reason = q.reasons[0]
  if (reason?.includes('采样')) return '复测前检查设备连接和数据传输'
  if (reason?.includes('静息')) return '复测时先完成静息基线采集'
  if (q.excluded) return '核对排除原因和通道位置'
  return '复测前检查探头与头皮的贴合情况'
}

function concernList(rows: PairRow[], advice: boolean) {
  const list = rows
    .filter((row) => level(row.a) !== 0 || level(row.b) !== 0)
    .sort(
      (a, b) =>
        Number(level(b.b) === 2) - Number(level(a.b) === 2) ||
        level(b.b) + level(b.a) - level(a.b) - level(a.a),
    )
  if (!list.length) return ''
  const shown = list.slice(0, 8)
  const items = shown
    .map(({ id, a, b }) => {
      const ref = a ?? b
      const parts = [
        `<b>${ch(id)}</b>`,
        `<em>${ref ? path(ref) : '—'}</em>`,
        `<span>${status[level(a)]} → ${status[level(b)]}</span>`,
        `<span>有效率 ${percent(a?.validRatio)} / ${percent(b?.validRatio)}</span>`,
      ]
      const reason = b?.reasons?.[0] ?? a?.reasons?.[0]
      if (reason) parts.push(`<span>${esc(reason)}</span>`)
      if (advice && b) {
        const action = qualityAction(b)
        if (action) parts.push(`<span>${esc(action)}</span>`)
      }
      return `<div class="concern-item">${parts.join('')}</div>`
    })
    .join('')
  const more =
    list.length > shown.length
      ? `<p class="method">另有 ${list.length - shown.length} 个通道需复核，见上方总览。</p>`
      : ''
  return `<h2>需复核通道明细<span>共 ${list.length} 个</span></h2><div class="concern-list">${items}</div>${more}`
}

function qualityPage(
  records: Pair<Visit>,
  rows: PairRow[],
  comparable: boolean,
  advice: boolean,
  multi: boolean,
) {
  const concerns = rows
    .filter((row) => level(row.b) !== 0)
    .sort((a, b) => Number(level(b.b) === 2) - Number(level(a.b) === 2))
  const beforeConcerns = rows.filter((row) => level(row.a) !== 0).length
  let summary = ''
  if (concerns.length) {
    const action = advice ? qualityAction(concerns[0].b) : ''
    summary =
      `后次有 ${concerns.length} 条通道需复核，优先检查 ${concerns
        .slice(0, 3)
        .map((row) => ch(row.id))
        .join('、')}${concerns.length > 3 ? ' 等' : ''}。` +
      (action ? action + '。' : '')
  } else if (beforeConcerns) {
    summary = `前次有 ${beforeConcerns} 条通道需复核；后次通道质量良好。`
  } else {
    summary = comparable
      ? '两次所有通道质量均为良好，可支持本次对比。'
      : '两次所有通道质量均为良好；由于测评条件不同，未计算指标差值。'
  }
  const segCount = Math.max(...records.map((r) => r.segments.length))
  const segNote =
    multi && segCount > 1
      ? `<p class="callout">采集包含多个分段，正式指标仅使用第 1 段；其余 ${segCount - 1} 段未纳入指标对比。</p>`
      : ''
  const content = `<h1>采集质量与结果可靠性</h1>
    <h2>两次采集质量<span>通道数量</span></h2>
    ${qualityTable(records)}
    <h2>${rows.length} 通道采集质量总览<span>状态为前次 → 后次，数字为浓度数据有效率（前次 / 后次）</span></h2>
    <div class="matrix quality">${rows.map(channelCell).join('')}</div>
    ${concernList(rows, advice)}
    <h2>光强质量<span>计数单位为通道，数值按前次 / 后次排列</span></h2>
    ${qualitySummary(records)}
    ${segNote}
    <p class="callout ${concerns.length || beforeConcerns ? 'warn' : 'ok'}">${esc(summary)}</p>`
  return { title: '采集质量与结果可靠性', cls: 'quality-page', content }
}

function retestTip(records: Pair<Visit>, groups: Group[], comparable: boolean, rows: PairRow[]) {
  const [, b] = records
  const concerns = rows
    .filter((row) => level(row.b) !== 0)
    .sort((a, b) => Number(level(b.b) === 2) - Number(level(a.b) === 2))
  if (concerns.length) {
    const action = qualityAction(concerns[0].b)
    return (action ? action + '，' : '') + '再按相同条件复测。'
  }
  if (!comparable) return '下次复测请保持与本次相同的测评模式、年龄组、姿势和睁眼状态，便于再次对比。'
  const hbo = groups.find((g) => g.index === 0 && g.count)
  if (!hbo) return '请先核对采集时段、事件标记和通道质量，再按相同条件复测。'
  if (hbo.item === 'REST') return `复测时保持${postureText(b.posture)}和${eyesText(b.eyes)}，记录说话、转头等情况。`
  const task = groups.find((g) => g.item !== 'REST' && g.max)?.item
  return `复测时保持相同的刺激节奏，核对“${items[task === 'MEMORY' ? 'MEMORY' : 'STAR']}”各轮是否有提示或中断。`
}

function advicePage(
  records: Pair<Visit>,
  groups: Group[],
  comparable: boolean,
  paired: NonNullable<ReturnType<typeof taskPair>>[],
  rows: PairRow[],
  advice: boolean,
  narrative?: PairNarrative | null,
) {
  if (!advice) return null
  const [a, b] = records
  const rest = a.mode === 'REST' && b.mode === 'REST'
  const parts = ['<h1>下一步建议</h1>']
  const adviceNarrative = narrativeBlock(narrative?.advice)
  if (adviceNarrative) parts.push(`<div class="narrative-card"><b>建议摘要</b>${adviceNarrative}</div>`)
  if (paired.length) {
    parts.push('<h2>下一次在家怎么练？</h2>')
    parts.push(
      `<div class="advice-grid">${paired
        .map(
          (t) =>
            `<article class="advice-card"><h3>${items[t.task]}</h3><p>${esc(t.practice)}</p></article>`,
        )
        .join('')}</div>`,
    )
    parts.push(
      '<p class="callout ok">每次先玩一轮，翻 10 张，孩子累了就停。下次用同样的规则和速度，看出错是否减少。连续几次都能独立做对，再稍微加快。</p>',
    )
  } else {
    parts.push('<h2>在家先观察什么？</h2>')
    parts.push(
      '<p>先和孩子玩一轮找星星。准备 5 张星星和 5 张圆形，打乱后逐张翻开。看到星星拍手，看到圆形就等。记录漏了几颗星、看到圆形时误拍了几次。</p>',
    )
    parts.push(
      '<p>如果常漏掉星星，就放慢翻牌速度。如果看到圆形也拍手，先让孩子说出形状再决定拍不拍。只改一个条件，下一轮再看同类错误有没有减少。</p>',
    )
    parts.push(
      rest
        ? '<p>下次测评尽量安排在相近时段，记下孩子是否困倦、是否转头。想了解注意和记忆表现，可再做有实际作答记录的找星星和图形记忆任务。</p>'
        : '<p>下次用同样的任务和节奏，记录孩子独立完成的题，把提示后完成的题单独标出来。</p>',
    )
  }
  const tip = retestTip(records, groups, comparable, rows)
  if (tip) parts.push(`<h2>复测建议</h2><p>${esc(tip)}</p>`)
  return { title: '下一步建议', cls: 'advice', content: parts.join('') }
}

export function renderPair({ name, code, records, template, narrative }: PairDocument) {
  const [a, b] = records
  const comparable = Boolean(
    a.scope &&
      a.mode !== 'UNKNOWN' &&
      a.scope === b.scope &&
      a.mode === b.mode &&
      a.rule === b.rule &&
      a.version === b.version,
  )
  const channels = pairChannels(records)
  const tasks = [...new Set(records.flatMap((r) => r.channels.flatMap((q) => q.metrics.map((m) => m.item))))]
  const groups = tasks.flatMap((t) => components.map((_, i) => metricGroup(channels, t, i, comparable)))
  const multi = records.some((r) => r.segments.length > 1)
  const origin = records.some((r) => r.source === 'SIMULATION')
    ? '模拟数据'
    : records.some((r) => ['SAMPLE', 'SYNTHETIC', 'LOOPBACK', 'HUICHUANG_REPLAY'].includes(r.source))
      ? '测试记录'
      : ''
  const paired =
    a.mode === 'TASK' && b.mode === 'TASK' && comparable
      ? (['STAR', 'MEMORY'] as const)
          .map((task) => taskPair(records, task))
          .filter((t): t is NonNullable<ReturnType<typeof taskPair>> => t !== null)
      : []
  const advice = a.advice && b.advice
  const blocks: { title: string; cls: string; content: string }[] = [
    overviewPage(records, groups, comparable, paired, channels, narrative),
  ]
  let taskBlock: { title: string; cls: string; content: string } | undefined
  if (paired.length) {
    const missing = (['STAR', 'MEMORY'] as const).filter((task) => !paired.some((p) => p.task === task))
    taskBlock = taskPage(paired, missing, narrative)
  }
  const signalBlock = signalPage(records, groups, comparable, narrative)
  const focusBlocks: { title: string; cls: string; content: string }[] = []
  for (const item of [...new Set(groups.filter((g) => g.count && g.max).map((g) => g.item))]) {
    const block = focusPage(records, channels, groups, item)
    if (block) focusBlocks.push(block)
  }
  const qualityBlock = qualityPage(records, channels, comparable, advice, multi)
  const adviceBlock = advicePage(records, groups, comparable, paired, channels, advice, narrative)

  // 概览与任务、质量与建议合并为整页，减少空白页；重点波形各占一页。
  const pages: { title: string; cls: string; content: string }[][] = []
  if (taskBlock) {
    pages.push([blocks[0], taskBlock])
    pages.push([signalBlock])
  } else {
    pages.push([blocks[0], signalBlock])
  }
  for (const focus of focusBlocks) pages.push([focus])
  pages.push(adviceBlock ? [qualityBlock, adviceBlock] : [qualityBlock])

  const footerNote = (cls: string) => {
    if (cls === 'focus') return '折线蓝色为前次，橙色为后次。血红蛋白差值为后次减前次。'
    if (cls === 'quality-page') return '通道状态仅反映采集质量。'
    if (cls === 'overview') return '近红外测评对比报告'
    return ''
  }
  const contents = pages
    .map((group, i) => {
      const note = [...new Set(group.map((b) => footerNote(b.cls)).filter(Boolean))].join('　')
      const body = group
        .map(({ cls, content }) => `<div class="block ${cls}">${content}</div>`)
        .join('\n    ')
      return `<section><main>
    <header><b>星耀童行　/　近红外测评对比</b>
      <span>${esc(name)}　${esc(code || '')}${origin ? '　·　' + origin : ''}</span></header>
    ${body}
    <footer><span>${note}</span>
      <b>第 ${i + 1} 页　/　共 ${pages.length} 页</b></footer>
  </main></section>`
    })
    .join('')
  return template.replace('<!--PAGES-->', () => contents)
}
