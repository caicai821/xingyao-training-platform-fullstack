import { newRequestId } from '@/lib/utils'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, Plus, Settings2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button, Field, Input, SectionCard, Select } from '@/components/ui'
import { useAuth, useIsAdmin } from '@/context/AuthContext'
import { apiUpload, errorMessageOf } from '@/services/http'
import { date, fnirs, huichuangReplay, memberSimulation, modes, states, useFnirs, type Subject, type Session } from '@/services/fnirs'
import { cn } from '@/lib/utils'
import { ReportPanel } from './ReportPanel'
import { PairReport } from './PairReport'
import { SealedFrames } from './FramePanel'
import { CapturePanel } from './CapturePanel'

const shortDate = (value: string) =>
  new Date(value).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })

function Records({ subject, loopback, replay, simulation }: {
  subject: Subject
  loopback: boolean
  replay: boolean
  simulation: boolean
}) {
  const [id, select] = useState(''),
    [refresh, reload] = useState(0),
    [creating, create] = useState(false)
  const [source, setSource] = useState('SYNTHETIC'),
    [mode, setMode] = useState('REST'),
    [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(''),
    [progress, setProgress] = useState(0),
    [page, setPage] = useState(1)
  const base = '/learners/' + subject.id + '/sessions'
  const sessions = useFnirs<Session[]>(
    base + '?pageSize=50&page=' + page + (simulation ? '&data=simulation' : ''), refresh,
  )
  const polling = ['PREVIEW', 'FORMAL', 'ANALYZING'].includes(
    sessions.data?.find((row) => row.id === id)?.state ?? '',
  )
  const status = useFnirs<Session>(id ? '/sessions/' + id + '/status' : null, refresh, polling ? 1600 : 15000)
  const s = status.data
  const list = sessions.data ?? []
  const known = source !== 'SAMPLE'
  const deviceReplay = source === huichuangReplay
  const capture = source === 'LOOPBACK' || deviceReplay
  const unavailable = source === 'LOOPBACK' ? !loopback : deviceReplay && !replay
  useEffect(() => {
    if (s?.state) reload((n) => n + 1)
  }, [s?.state])
  useEffect(() => {
    if (!id && !creating && sessions.data) {
      if (sessions.data.length) select(sessions.data[0].id)
      else if (subject.collect && subject.synthetic) create(true)
    }
  }, [sessions.data, id, creating, subject.collect, subject.synthetic])
  async function run(fn: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await fn()
      reload((n) => n + 1)
    } catch (e) {
      setMessage(errorMessageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const act = (op: string, body: unknown = {}) => void run(() => fnirs('/sessions/' + id + op, body))
  const upload = async (sid: string, file: File) => {
    if (!file?.size) throw Error('请选择 BIN 文件')
    await apiUpload(file, { url: '/fnirs/sessions/' + sid + '/artifacts', onProgress: setProgress })
  }
  const canCollect = !simulation && subject.collect && subject.synthetic
  const allowExport = !simulation && subject.export
  const canEdit = !!s?.own && canCollect
  return (
    <div className="space-y-3 text-sm text-ink-700">
      {(message || status.error || sessions.error) && (
        <div role="alert" className="rounded-control bg-danger-50 p-3 text-danger-600">
          {message || status.error || sessions.error}
        </div>
      )}
      {creating && canCollect ? (
          <SectionCard title="新建测评" icon={<Activity />} actions={<span>合成环境</span>}>
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault()
                if (unavailable) return
                const v = new FormData(e.currentTarget)
                void run(async () => {
                  const row = await fnirs<Session>(base, {
                    requestId: newRequestId(),
                    source,
                    mode: known ? mode : 'UNKNOWN',
                    age: Number(v.get('age')),
                    eyes: v.get('eyes') || 'OPEN',
                    posture: v.get('posture') || 'SITTING',
                    realtime: v.has('realtime'),
                    baseline: Number(v.get('baseline') || 60),
                  })
                  select(row.id)
                  create(false)
                  setPage(1)
                  if (source === 'UPLOAD') await upload(row.id, v.get('file') as File)
                  else if (!capture) await fnirs('/sessions/' + row.id + '/formal', {})
                })
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <Field label="数据来源">
                  <Select
                    value={source}
                    onChange={(e) => {
                      setSource(e.target.value)
                      setMode(e.target.value === 'UPLOAD' ? 'UNKNOWN' : 'REST')
                    }}
                  >
                    <option value="SYNTHETIC">独立合成 BIN</option>
                    {(loopback || source === 'LOOPBACK') && (
                      <option disabled={!loopback} value="LOOPBACK">{loopback ? '本机回环' : '本机回环已停用'}</option>
                    )}
                    {(replay || deviceReplay) && (
                      <option disabled={!replay} value={huichuangReplay}>慧创设备回放</option>
                    )}
                    <option value="SAMPLE">工具包原样本 · 90 秒</option>
                    <option value="UPLOAD">导入 BIN</option>
                  </Select>
                </Field>
                <Field label="采集时周岁">
                  <Input required type="number" name="age" min="6" max="11" placeholder="6–11 岁" />
                </Field>
                {known && (
                  <>
                    <Field label="采集协议">
                      <Select value={mode} onChange={(e) => setMode(e.target.value)}>
                        {source === 'UPLOAD' && <option value="UNKNOWN">未核验 · 仅信号复核</option>}
                        <option value="REST">静息态</option>
                        {!deviceReplay && <option value="TASK">任务态</option>}
                      </Select>
                    </Field>
                    <Field label="眼睛状态">
                      <Select name="eyes">
                        <option value="OPEN">睁眼注视</option>
                        {mode === 'REST' && <option value="CLOSED">闭眼</option>}
                      </Select>
                    </Field>
                    <Field label="体位">
                      <Select name="posture">
                        <option value="SITTING">坐姿</option>
                        <option value="SUPINE">仰卧</option>
                      </Select>
                    </Field>
                  </>
                )}
                {source !== 'SAMPLE' && (
                  <Field label="正式基线">
                    <Select name="baseline">
                      {[60, 300, 600].map((x) => (
                        <option key={x} value={x}>
                          {x} 秒
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                {source === 'UPLOAD' && (
                  <Field label="原始文件">
                    <Input required type="file" name="file" accept=".bin" />
                  </Field>
                )}
              </div>
              {source === 'LOOPBACK' && (
                <label className="flex gap-2">
                  <input name="realtime" type="checkbox" />
                  按原速接收并手动标记
                </label>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  {deviceReplay
                    ? '预采集 → 正式基线与信号 → 封存'
                    : !known || mode === 'UNKNOWN'
                      ? '无协议 · 无任务标记'
                      : mode === 'REST'
                        ? '正式基线 → 持续静息 300 秒 → 余量 10 秒'
                        : '正式基线 → 寻找星星 → 规则切换 → 图形记忆'}
                </div>
                <Button type="submit" loading={busy} disabled={unavailable}>
                  {capture ? '准备接收' : '解码并封存'}
                </Button>
              </div>
            </form>
          </SectionCard>
        ) : s ? (
          <div key={s.id} className="space-y-3">
            <div className="rounded-card border border-line bg-surface px-3 py-2.5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-base text-ink-900">{s.source === huichuangReplay ? '慧创设备回放' : modes[s.mode]}</strong>
                  {s.source === memberSimulation && (
                    <span className="rounded-full bg-warning-50 px-2.5 py-0.5 text-caption font-medium text-warning-600">
                      模拟数据
                    </span>
                  )}
                  <span className="text-label text-ink-500">
                    {simulation ? '生成于 ' : s.age + ' 岁 · '}{date(s.collectedAt)}
                  </span>
                  <strong className="rounded-full bg-brand-50 px-2.5 py-0.5 text-caption text-brand-700">
                    {states[s.state]}
                  </strong>
                  <span className="text-caption text-ink-400">
                    {s.protocol.id} · 基线 {s.protocol.baseline} s
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canEdit && (
                    <>
                      {['PREPARED', 'REVIEW', 'READY', 'PREVIEW', 'FORMAL'].includes(s.state) && (
                        <Button
                          size="sm"
                          disabled={busy}
                          variant="outline"
                          onClick={() => act('/finish')}
                        >
                          结束操作
                        </Button>
                      )}
                      {['SEALED', 'COMPLETE', 'FAILED'].includes(s.state) && (
                        <Button size="sm" loading={busy} onClick={() => act('/analyze')}>
                          {s.versions.length ? '重新分析' : '离线分析'}
                        </Button>
                      )}
                      {s.state === 'PREPARED' && ['SAMPLE', 'SYNTHETIC'].includes(s.source) && (
                        <Button size="sm" onClick={() => act('/formal')}>
                          重新解码
                        </Button>
                      )}
                    </>
                  )}
                  {canCollect && (
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<Plus />}
                      onClick={() => {
                        create(true)
                        select('')
                        setMessage('')
                      }}
                    >
                      新建
                    </Button>
                  )}
                </div>
              </div>
              <div className="mt-2 flex items-center gap-2 border-t border-line/70 pt-2">
                  <span className="shrink-0 text-caption text-ink-400">{simulation ? '模拟记录' : '历次测评'}</span>
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-none">
                  {list.length ? (
                    list.map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => {
                          select(row.id)
                          create(false)
                          setMessage('')
                        }}
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] leading-4 transition-colors',
                          id === row.id
                            ? 'border-brand-300 bg-brand-50 font-medium text-brand-700'
                            : 'border-line bg-white text-ink-600 hover:bg-warm',
                        )}
                      >
                        <span>{row.source === huichuangReplay ? '慧创回放' : modes[row.mode]}</span>
                        <span className="tnum opacity-70">{shortDate(row.collectedAt)}</span>
                        {row.state !== 'COMPLETE' ? (
                          <span className="rounded bg-muted px-1 text-[9px] text-ink-500">
                            {states[row.state]}
                          </span>
                        ) : null}
                      </button>
                    ))
                  ) : (
                    <span className="text-caption text-ink-400">暂无测评记录</span>
                  )}
                </div>
                {(page > 1 || list.length === 50) && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={page === 1}
                      onClick={() => setPage(page - 1)}
                      className="rounded border border-line px-1.5 py-0.5 text-[10px] text-ink-600 disabled:opacity-40"
                    >
                      上一页
                    </button>
                    <button
                      type="button"
                      disabled={list.length < 50}
                      onClick={() => setPage(page + 1)}
                      className="rounded border border-line px-1.5 py-0.5 text-[10px] text-ink-600 disabled:opacity-40"
                    >
                      下一页
                    </button>
                  </div>
                )}
              </div>
            </div>
            {subject.view && subject.export && (
              <PairReport key={s.id} subject={subject} session={s} base={base} simulation={simulation} />
            )}
            {s.error && <div className="text-warning-600">{s.error}</div>}
            {s.source === 'UPLOAD' && s.state === 'PREPARED' && canEdit && (
              <Field label={'导入 BIN · ' + progress + '%'}>
                <Input
                  type="file"
                  accept=".bin"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void run(() => upload(id, file))
                  }}
                />
              </Field>
            )}
            {canEdit && ['PREPARED', 'PREVIEW', 'REVIEW', 'READY', 'FORMAL'].includes(s.state) && (
              <CapturePanel s={s} act={act} refresh={refresh} />
            )}
            {s.versions.length > 0 && subject.view && (
              <ReportPanel
                key={s.versions[0].version}
                session={s}
                history={list}
                allowExport={allowExport}
                canEdit={canEdit && s.state === 'COMPLETE'}
                refresh={refresh}
                act={act}
              />
            )}
            {s.versions.length === 0 && subject.view && (s.source !== huichuangReplay || s.state !== 'INTERRUPTED') && (
              <SealedFrames session={s} allowExport={allowExport} />
            )}
            {!!s.captures.length && (
              <details className="rounded-control border border-line bg-surface px-3 py-2 text-label">
                <summary className="cursor-pointer font-semibold text-ink-800">
                  采集凭据 · {s.captures.length} 次接收
                </summary>
                {s.captures.map((c) => (
                  <div key={c.id} className="mt-2 space-y-1 break-all border-t border-line pt-2">
                    <strong>
                      {c.phase === 'PREVIEW' ? '预采集' : '正式'} · {c.manifest.complete ? '完整' : '不完整'}{' '}
                      · {c.manifest.bytes} 字节
                    </strong>
                    <div>
                      {c.manifest.segments
                        .map((v, i) => [
                          '段 ' + (i + 1), v.frames + ' 帧', v.gaps + ' 个缺口',
                          v.missing == null ? null : '缺帧 ' + v.missing,
                          v.timing == null ? null : '帧间隔异常 ' + v.timing,
                        ].filter(Boolean).join(' · '))
                        .join(' / ')}{' '}
                      · 跳过 {c.manifest.skipped} · 拒收 {c.manifest.rejected}
                    </div>
                    {c.phase === 'PREVIEW' && (
                      <div>
                        {c.checks
                          .map((x) => modes[x.id] + (x.ok ? '通过' : '需复查 ' + x.missing.join('、')))
                          .join(' / ')}
                      </div>
                    )}
                    {c.manifest.template && (
                      <div className={c.manifest.template.geometryMatch ? '' : 'text-danger-600'}>
                        头帽模板 {c.manifest.template.wavelengths.join(' / ')} nm
                        {c.manifest.template.mismatch &&
                          ' · 采集 ' + c.manifest.template.dataWavelengths.join(' / ') + ' nm'}
                        {' · '}
                        {c.manifest.template.geometryMatch ? '几何匹配' : '几何不匹配'}
                      </div>
                    )}
                    <div>SHA-256 · {c.manifest.sha256}</div>
                  </div>
                ))}
              </details>
            )}
          </div>
        ) : (
          !status.error && <SectionCard title="测评记录">{id ? '正在读取…' : '暂无可查看的测评'}</SectionCard>
        )}
    </div>
  )
}

function LearnerRecords({ subject, loopback, replay }: { subject: Subject; loopback: boolean; replay: boolean }) {
  const [showSimulation, setShowSimulation] = useState<boolean>()
  const simulation = Boolean(subject.hasSimulation && (showSimulation ?? !subject.recordedCount))
  return (
    <div className="space-y-3">
      {subject.hasSimulation && (
        <div className="flex gap-1" role="group" aria-label="测评数据来源">
          <Button size="sm" variant={simulation ? 'secondary' : 'primary'} aria-pressed={!simulation} onClick={() => setShowSimulation(false)}>
            实测记录
          </Button>
          <Button size="sm" variant={simulation ? 'primary' : 'secondary'} aria-pressed={simulation} onClick={() => setShowSimulation(true)}>
            模拟数据
          </Button>
        </div>
      )}
      <Records key={String(simulation)} subject={subject} loopback={loopback} replay={replay} simulation={simulation} />
    </div>
  )
}

function Workbench() {
  const { user } = useAuth()
  const admin = useIsAdmin()
  const [id, setId] = useState('')
  const { data, error } = useFnirs<Subject[]>('/learners', 0, 5000)
  const device = useFnirs<{
    installed: boolean
    lab: boolean
    busy: boolean
    replay: boolean
    replayBusy: boolean
    template?: {
      wavelengths: number[]
      dataWavelengths: number[]
      mismatch?: boolean
      geometryMatch?: boolean
    } | null
  }>('/devices/status', 0, 10000)
  const [search, setSearch] = useState('')
  const matches = data?.filter((s) =>
    (s.name + ' ' + (s.code ?? '')).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const subject = data?.find(s => s.id === id)
  const options = subject && !matches?.includes(subject) ? [subject, ...(matches ?? [])] : matches
  const loopback = Boolean(device.data?.installed && device.data.lab)
  return (
    <>
      <PageHeader
        title="近红外测评"
        meta={
          subject?.synthetic ? (
            <span className="rounded-full bg-warning-50 px-3 py-1 text-sm font-medium text-warning-600">
              合成数据
            </span>
          ) : (
            data && <span>{data.length} 名学员</span>
          )
        }
        actions={
          <>
            <Link className="text-sm text-ink-600" to="/neuro/fnirs/legacy">
              旧版机构报告
            </Link>
            {admin && (
              <Link className="flex items-center gap-1 text-sm text-brand-600" to="/settings?tab=fnirs">
                <Settings2 size={16} />
                近红外管理
              </Link>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-600">
          <div className="flex flex-wrap items-center gap-2">
            {data && data.length > 6 && (
              <div className="w-44 shrink-0">
                <Input
                  aria-label="搜索学员"
                  placeholder="姓名或学员编号"
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                  }}
                />
              </div>
            )}
            <div className="w-56 shrink-0">
              <Select
                aria-label="选择学员"
                value={subject?.id ?? ''}
                onChange={(e) => setId(e.target.value)}
              >
                {!subject && <option value="">{matches?.length ? '选择学员' : '没有匹配学员'}</option>}
                {options?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.code ? ' · ' + s.code : ''}
                    {s.synthetic ? ' · 合成' : s.archived ? ' · 已归档' : ''}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {loopback && <span>本机回环 · {device.data?.busy ? '占用中' : '就绪'}</span>}
          {device.data?.replay && <span>慧创设备回放 · {device.data.replayBusy ? '占用中' : '已配置'}</span>}
          {device.data?.template && (
            <span
              className={
                device.data.template.geometryMatch === false
                  ? 'font-medium text-danger-600'
                  : device.data.template.mismatch
                    ? 'font-medium text-warning-600'
                    : ''
              }
            >
              头帽模板 {device.data.template.wavelengths.join(' / ')} nm
              {device.data.template.mismatch &&
                ' · 采集 ' + device.data.template.dataWavelengths.join(' / ') + ' nm'}
              {device.data.template.geometryMatch === false && ' · 几何不匹配'}
            </span>
          )}
        </div>
      </PageHeader>
      {error && subject && <p role="status" className="mb-3 text-sm text-warning-600">名单刷新失败，已保留本次输入</p>}
      {subject ? (
        <LearnerRecords
          loopback={loopback}
          replay={Boolean(device.data?.replay)}
          key={[user?.id, subject.id, subject.collect, subject.view, subject.export].join()}
          subject={subject}
        />
      ) : (
        <SectionCard title="学员">
          {error || (!data ? '正在读取…' : !data.length ? '暂无学员' : !matches?.length ? '没有匹配学员' : id ? '原学员已不可用，请重新选择' : '请选择学员')}
        </SectionCard>
      )}
    </>
  )
}
export default function FnirsPage() {
  return <div className="animate-fade-up"><FnirsContent /></div>
}

function FnirsContent() {
  const { status, user } = useAuth()
  if (status === 'disabled')
    return (
      <>
        <PageHeader title="近红外测评" actions={<Link to="/neuro/fnirs/legacy">旧版机构报告</Link>} />
        <SectionCard title="测评记录">请登录业务服务查看测评记录</SectionCard>
      </>
    )
  return <Workbench key={user?.id} />
}
