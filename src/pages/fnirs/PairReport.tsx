import { useEffect, useState, useRef } from 'react'
import { Button, Select } from '@/components/ui'
import { apiRequest, errorMessageOf } from '@/services/http'
import { date, modes, type Session, type Subject } from '@/services/fnirs'
import type { PairDocument, PairNarrative } from './pairOverview'
import template from './pair.html?raw'

function printReport(
  records: PairDocument['records'],
  narrative: PairNarrative | null | undefined,
  subject: Subject,
  signal: AbortSignal,
) {
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(new URL('./pair.js', import.meta.url), { type: 'module' })
    const stop = () => {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = () => {
      stop()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel)
    worker.onmessage = ({ data }) => {
      stop()
      if (data.error) reject(new Error(data.error))
      else resolve(data.file)
    }
    worker.onerror = () => {
      stop()
      reject(new Error('报告排版失败，请重新生成'))
    }
    worker.postMessage({ name: subject.name, code: subject.code, records, template, narrative })
  })
}

type Entry = Session & { latest?: { revision: number; version: number } }
export function PairReport({
  subject,
  session,
  base,
  simulation,
}: {
  subject: Subject
  session: Session
  base: string
  simulation: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2">
      <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '收起对比' : '两次测评对比'}
      </Button>
      {open && <Picker subject={subject} current={session.id} base={base} simulation={simulation} />}
    </div>
  )
}

function Picker({
  subject,
  current,
  base,
  simulation,
}: {
  subject: Subject
  current: string
  base: string
  simulation: boolean
}) {
  const [entries, setEntries] = useState<Entry[]>()
  const [ids, setIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')
  const [retry, reload] = useState(0)
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  useEffect(() => {
    const abort = new AbortController()
    async function load() {
      const rows: Entry[] = []
      for (let page = 1; ; page++) {
        const data = await apiRequest<Entry[]>(
          '/fnirs' + base + '?pageSize=200&page=' + page + (simulation ? '&data=simulation' : ''),
          { signal: abort.signal },
        )
        rows.push(...data.filter((s) => s.state === 'COMPLETE' && s.latest?.revision === s.revision))
        if (data.length < 200) break
      }
      const last = rows.find((s) => s.id === current) ?? rows[0]
      const other =
        rows.find((s) => s.id !== last?.id && s.mode === last.mode) ?? rows.find((s) => s.id !== last?.id)
      setEntries(rows)
      setIds([other?.id ?? '', last?.id ?? ''])
    }
    void load().catch((e) => {
      if (!abort.signal.aborted) setError(errorMessageOf(e))
    })
    return () => abort.abort()
  }, [base, current, simulation, retry])
  useEffect(() => () => pending.current?.abort(), [])
  async function generate() {
    const controller = (pending.current = new AbortController())
    setError('')
    setBusy(true)
    try {
      const result = await apiRequest<{ records: PairDocument['records']; narrative?: PairNarrative | null }>(
        '/fnirs/sessions/' + ids[0] + '/pair-report?other=' + encodeURIComponent(ids[1]) + '&narrative=1',
        { signal: controller.signal },
        { timeoutMs: 180000 },
      )
      if (controller.signal.aborted) return
      const file = await printReport(result.records, result.narrative, subject, controller.signal)
      if (!controller.signal.aborted) setUrl(URL.createObjectURL(file))
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessageOf(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3 space-y-3">
      {error && (
        <div role="alert" className="text-sm text-danger-600">
          {error}{' '}
          {!entries && (
            <button
              onClick={() => {
                setError('')
                reload((n) => n + 1)
              }}
            >
              重试
            </button>
          )}
        </div>
      )}
      {!entries ? (
        !error && '正在读取测评…'
      ) : entries.length < 2 ? (
        <div className="text-sm text-ink-600">可用测评 {entries.length} 次，需两次已完成且分析有效的记录</div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {[0, 1].map((i) => (
            <div className="min-w-0 flex-1 basis-56" key={i}>
              <Select
                aria-label={'测评记录' + (i + 1)}
                disabled={busy}
                value={ids[i]}
                onChange={(e) => {
                  setUrl('')
                  setError('')
                  setIds(ids.map((v, j) => (i === j ? e.target.value : v)))
                }}
              >
                {entries.map((s, j) => (
                  <option key={s.id} disabled={ids[1 - i] === s.id} value={s.id}>
                    {date(s.collectedAt)} · {modes[s.mode]} · #{entries.length - j}
                  </option>
                ))}
              </Select>
            </div>
          ))}
          <Button size="sm" loading={busy} onClick={generate}>
            {busy ? '正在生成报告' : url ? '重新生成' : '生成分析报告'}
          </Button>
          {url && (
            <a
              className="text-sm font-semibold text-brand-600"
              href={url}
              download={
                (simulation ? '模拟数据-' : '') +
                subject.name +
                '-近红外对比-' +
                ids.map((id) => id.slice(-6)).join('-') +
                '.html'
              }
            >
              下载 HTML
            </a>
          )}
        </div>
      )}
      {url && (
        <iframe
          sandbox=""
          title="近红外测评对比报告"
          className="h-[78vh] w-full rounded-control border border-line"
          src={url}
        />
      )}
    </div>
  )
}
