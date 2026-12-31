import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Input, SectionCard, Field } from '@/components/ui'
import { fnirs, useFnirs, modes, type Subject } from '@/services/fnirs'
import { errorMessageOf } from '@/services/http'

type Reference = {
  id: string
  version: string
  state: string
  count: number
  manifest: {
    mode: string
    ageGroup: string
    source: string
    authorization: string
    approval: string
    inclusion: string
    window: string
  }
}
const labels: Record<string, string> = {
  VALIDATED: '待审核',
  APPROVED: '已审核',
  ACTIVE: '已启用',
  RETIRED: '已停用',
}
export function FnirsSettings() {
  const [refresh, reload] = useState(0)
  const { data, error } = useFnirs<Subject[]>('/learners', refresh)
  const device = useFnirs<{ lab: boolean }>('/devices/status', refresh)
  const refs = useFnirs<Reference[]>(device.data?.lab ? '/reference-versions' : null, refresh)
  const [notice, setNotice] = useState('')
  const [loading, busy] = useState(false)
  const [manifest, selectManifest] = useState<File>()
  const [csv, selectCsv] = useState<File>()
  const [reason, setReason] = useState('合成数据验收')
  const run = async (fn: () => Promise<unknown>) => {
    busy(true)
    setNotice('')
    try {
      await fn()
      reload((r) => r + 1)
      setNotice('已保存')
    } catch (e) {
      setNotice(errorMessageOf(e))
    } finally {
      busy(false)
    }
  }
  if (!data) return <div>{error || '正在读取学员…'}</div>
  return (
    <div className="space-y-5 pt-5 text-sm">
      <SectionCard
        title="近红外测评"
        actions={
          <Link className="text-brand-600" to="/neuro/fnirs">
            查看学员测评 →
          </Link>
        }
      >
        <div className="flex flex-wrap gap-6">
          <span>学员 {data.length} 人</span>
          {!device.data?.lab && (
            <>
              <span>已有采集 {data.filter((s) => s.recordedCount).length} 人</span>
              <span>采集记录 {data.reduce((sum, s) => sum + (s.recordedCount ?? 0), 0)} 份</span>
            </>
          )}
        </div>
      </SectionCard>
      {device.data?.lab && (
        <SectionCard title="健康参考库 · 合成" actions={<span>正式参考未启用</span>}>
          {notice && (
            <div role="status" className="mb-3 font-medium">
              {notice}
            </div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            {['REST', 'TASK'].map((mode) => (
              <Button
                key={mode}
                variant="secondary"
                disabled={loading}
                onClick={() =>
                  void run(async () => {
                    const pkg = await fnirs<{ manifest: { version: string }; csv: string }>(
                      '/reference-template?mode=' + mode,
                    )
                    pkg.manifest.version += '-' + Date.now()
                    await fnirs('/reference-versions', pkg)
                  })
                }
              >
                载入{modes[mode]}合成汇总
              </Button>
            ))}
            <Field label="说明文件">
              <Input type="file" accept=".json" onChange={(e) => selectManifest(e.target.files?.[0])} />
            </Field>
            <Field label="指标汇总">
              <Input type="file" accept=".csv" onChange={(e) => selectCsv(e.target.files?.[0])} />
            </Field>
            <Button
              disabled={!manifest || !csv || loading}
              onClick={() =>
                void run(async () =>
                  fnirs('/reference-versions', {
                    manifest: JSON.parse(await manifest!.text()),
                    csv: await csv!.text(),
                  }),
                )
              }
            >
              校验并导入
            </Button>
          </div>
          <div className="my-4 max-w-sm">
            <Field label="审核或变更依据">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          {refs.error ||
            (!refs.data?.length
              ? '暂无参考版本'
              : refs.data.map((r) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3"
                    key={r.id}
                  >
                    <details>
                      <summary className="cursor-pointer">
                        {r.version} · {modes[r.manifest.mode]} · {r.manifest.ageGroup} 岁 · {r.count} 项 ·{' '}
                        {labels[r.state]}
                      </summary>
                      <div className="mt-2">
                        {[
                          r.manifest.source,
                          r.manifest.inclusion,
                          r.manifest.authorization,
                          r.manifest.approval,
                          r.manifest.window,
                        ].join(' / ')}
                      </div>
                    </details>
                    <Button
                      variant="outline"
                      disabled={loading || !reason.trim()}
                      onClick={() =>
                        void run(() =>
                          fnirs(
                            '/reference-versions/' +
                              r.id +
                              '/' +
                              (r.state === 'VALIDATED'
                                ? 'approve'
                                : r.state === 'ACTIVE'
                                  ? 'retire'
                                  : 'activate'),
                            { reason },
                          ),
                        )
                      }
                    >
                      {r.state === 'VALIDATED'
                        ? '审核通过'
                        : r.state === 'ACTIVE'
                          ? '停用'
                          : r.state === 'RETIRED'
                            ? '恢复版本'
                            : '启用'}
                    </Button>
                  </div>
                )))}
        </SectionCard>
      )}
    </div>
  )
}
