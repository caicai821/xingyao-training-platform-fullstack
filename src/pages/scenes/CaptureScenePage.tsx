import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Download,
  FolderOpen,
  Play,
  Trash2,
  Upload,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { PageHeader } from '@/components/layout/PageHeader'
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionCard,
  Select,
} from '@/components/ui'
import { Badge } from '@/components/ui/feedback'
import { Scanning3DStage } from '@/components/domain/Scanning3DStage'
import { SCENE_TYPES } from '@/lib/constants'
import { formatFileSize, relativeTime } from '@/lib/utils'
import {
  listLocalPackages,
  localPackageUrl,
  removeLocalPackage,
  saveLocalPackage,
  type LocalScenePackage,
} from '@/training/localPackages'
import type { CameraAnchor } from '@/types/training'

interface PackageForm {
  id: string
  name: string
  sceneType: string
  scriptId: string
  learnerId: string
  splatFile: string
  proxyFile: string
  actorFile: string
  anchors?: CameraAnchor[]
}

const emptyForm: PackageForm = {
  id: '',
  name: '',
  sceneType: '小学课堂',
  scriptId: '',
  learnerId: '',
  splatFile: 'scene.spz',
  proxyFile: 'proxy.glb',
  actorFile: 'actor.webm',
}

type CheckState = 'checking' | 'ok' | 'missing'

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

export default function CaptureScenePage() {
  const { scripts, learners } = useAppData()
  const { toast } = useToast()
  const [form, setForm] = useState<PackageForm>(emptyForm)
  const [photos, setPhotos] = useState<File[]>([])
  const [packages, setPackages] = useState<LocalScenePackage[]>(() => listLocalPackages())
  const [checks, setChecks] = useState<Record<string, CheckState>>({})
  const [anchorsError, setAnchorsError] = useState('')

  const confirmedScripts = useMemo(
    () => scripts.filter((script) => script.status === 'confirmed'),
    [scripts],
  )
  const formScript = confirmedScripts.find((script) => script.id === form.scriptId)
  const formLearner = learners.find(
    (learner) => learner.id === (formScript?.learnerId || form.learnerId),
  )
  const photoBytes = photos.reduce((sum, file) => sum + file.size, 0)
  const rootUrl = form.id ? `/scenes/${form.id}/` : ''

  const update = <K extends keyof PackageForm>(key: K, value: PackageForm[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  const chooseScript = (scriptId: string) => {
    const script = confirmedScripts.find((item) => item.id === scriptId)
    setForm((previous) => ({
      ...previous,
      scriptId,
      learnerId: script?.learnerId ?? previous.learnerId,
      sceneType: script?.sceneConfig.sceneType ?? previous.sceneType,
      name: previous.name || (script ? `${script.name} · 实景场景` : ''),
    }))
  }

  const importAnchors = async (file?: File) => {
    if (!file) {
      update('anchors', undefined)
      setAnchorsError('')
      return
    }
    try {
      const parsed = JSON.parse(await file.text()) as unknown
      const list = Array.isArray(parsed)
        ? parsed
        : (parsed as { anchors?: unknown }).anchors
      if (!Array.isArray(list) || list.length === 0) {
        throw new Error('需要非空数组，或 { anchors: [...] }')
      }
      const anchors: CameraAnchor[] = list.map((raw, index) => {
        const item = raw as Record<string, unknown>
        const position = Array.isArray(item.position) && item.position.length === 3
          ? (item.position.map(Number) as [number, number, number])
          : undefined
        const lookAt = Array.isArray(item.lookAt) && item.lookAt.length === 3
          ? (item.lookAt.map(Number) as [number, number, number])
          : undefined
        return {
          id: String(item.id ?? `anchor-${index + 1}`),
          label: String(item.label ?? `锚点 ${index + 1}`),
          yaw: Number(item.yaw ?? 0),
          pitch: Number(item.pitch ?? 0),
          fov: Number(item.fov ?? 60),
          position: position?.every(Number.isFinite) ? position : undefined,
          lookAt: lookAt?.every(Number.isFinite) ? lookAt : undefined,
        }
      })
      update('anchors', anchors)
      setAnchorsError('')
    } catch (cause) {
      update('anchors', undefined)
      setAnchorsError(cause instanceof Error ? cause.message : 'anchors.json 解析失败')
    }
  }

  const save = () => {
    const id = slugify(form.id || form.name)
    if (!id) {
      toast({ tone: 'error', title: '请填写场景包 ID' })
      return
    }
    if (!form.name.trim()) {
      toast({ tone: 'error', title: '请填写场景名称' })
      return
    }
    if (!form.splatFile.trim()) {
      toast({ tone: 'error', title: '请填写 3DGS 文件名' })
      return
    }
    const saved = saveLocalPackage({
      id,
      name: form.name.trim(),
      sceneType: form.sceneType,
      scriptId: form.scriptId || undefined,
      learnerId: form.learnerId || formScript?.learnerId || undefined,
      rootUrl: `/scenes/${id}/`,
      splatFile: form.splatFile.trim(),
      proxyFile: form.proxyFile.trim() || undefined,
      actorFile: form.actorFile.trim() || undefined,
      anchors: form.anchors,
    })
    setPackages(listLocalPackages())
    setForm((previous) => ({ ...previous, id }))
    toast({
      title: '场景包已登记',
      description: `把 3DGS 文件放到 public/scenes/${saved.id}/，再点“检测文件”。`,
    })
  }

  const check = async (pkg: LocalScenePackage) => {
    setChecks((previous) => ({ ...previous, [pkg.id]: 'checking' }))
    try {
      const response = await fetch(localPackageUrl(pkg, pkg.splatFile), { method: 'HEAD' })
      const contentType = response.headers.get('content-type') ?? ''
      const ok = response.ok && !contentType.includes('text/html')
      setChecks((previous) => ({ ...previous, [pkg.id]: ok ? 'ok' : 'missing' }))
    } catch {
      setChecks((previous) => ({ ...previous, [pkg.id]: 'missing' }))
    }
  }

  const remove = (pkg: LocalScenePackage) => {
    removeLocalPackage(pkg.id)
    setPackages(listLocalPackages())
    toast({ title: '场景包登记已删除', description: '不会删除 public/scenes 下的实际文件。' })
  }

  const downloadChecklist = () => {
    const id = slugify(form.id || form.name) || 'classroom-01'
    const content = `# 实景 3DGS 采集清单

- 场景名称：${form.name || '未填写'}
- 场景类型：${form.sceneType}
- 场景包 ID：${id}
- 目标目录：public/scenes/${id}/
- 必需文件：${form.splatFile || 'scene.spz'}
- 可选文件：${form.proxyFile || 'proxy.glb'}（交互代理）、${form.actorFile || 'actor.webm'}（真人视频）

## 拍摄要求

1. 只拍空教室/空房间，画面中不要出现儿童、姓名、作品或可识别信息。
2. 手机环绕拍摄 100–300 张，覆盖四面墙、角落、桌面、门和老师位。
3. 保持光线稳定，避免逆光、强闪和运动模糊。
4. 照片按拍摄顺序保留，不要裁剪或美颜。
5. 取得园所/监护人授权，原始照片仅在本机或约定环境处理。

## 重建与导入

1. 用 \`scripts/3dgs/reconstruct.ps1\` 或 Luma / Polycam 完成 3DGS 重建。
2. 导出 \`${form.splatFile || 'scene.spz'}\` 或 \`.sog\`，复制到 \`public/scenes/${id}/\`。
3. 如有代理模型和演员视频，一起放入同一目录。
4. 回到“实景重建”页面，登记场景包，点“检测文件”。
5. 关联训练脚本后，点“开始训练”。

## 注意

- Phase 1 是手动/本地管线，不在网页里做自动 3DGS 重建。
- 3DGS 需要清理 floaters/破洞；相机锚点应限制在重建质量好的区域。
- 不要把含儿童影像的照片上传到公网服务。
`
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `3dgs-capture-checklist-${id}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="mx-auto w-full max-w-page animate-fade-up space-y-5">
      <PageHeader
        title="实景重建"
        description="用空教室照片重建照片级 3DGS 场景；Phase 1 采用本地/手动管线，产物以场景包登记。"
        breadcrumbs={[
          { label: '3D 场景生成', to: '/scenes' },
          { label: '实景重建' },
        ]}
        meta={
          <>
            <Badge tone="warning">实验功能</Badge>
            <Badge tone="neutral">3DGS</Badge>
          </>
        }
        actions={
          <>
            <Button variant="outline" icon={<Download />} onClick={downloadChecklist}>
              下载采集清单
            </Button>
            <Link to="/scenes">
              <Button variant="outline">返回场景生成</Button>
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        <div className="space-y-5 lg:col-span-2">
          <SectionCard
            title="采集要求"
            description="照片质量决定 3DGS 的真实感；不要拍人和可识别信息。"
            icon={<Camera />}
          >
            <ol className="space-y-3">
              {[
                '只拍空教室/空房间；避开儿童、姓名、作品和窗外可识别信息。',
                '手机环绕拍摄 100–300 张，覆盖四面墙、角落、桌面、门和老师位。',
                '保持光线稳定，避免逆光、强闪和运动模糊；不要裁剪或美颜。',
                '取得园所/监护人授权；原始照片只在本机或约定环境处理。',
                '用 3DGS 重建后导出 scene.spz / .sog，放入 public/scenes/<id>/。',
              ].map((item, index) => (
                <li key={item} className="flex gap-2.5 text-label leading-6 text-ink-600">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-caption font-medium text-brand-700">
                    {index + 1}
                  </span>
                  {item}
                </li>
              ))}
            </ol>
            <div className="mt-4 rounded-lg border border-warning-200 bg-warning-50/60 px-3.5 py-3 text-caption leading-5 text-warning-700">
              <p className="flex items-center gap-1.5 font-medium">
                <AlertCircle className="size-3.5" />
                Phase 1 不在网页里自动重建
              </p>
              <p className="mt-1 text-warning-600">
                3DGS 重建在本地 GPU 或 Luma / Polycam 等工具完成；本页负责采集清单、场景包登记和训练入口。
              </p>
            </div>
          </SectionCard>

          <SectionCard
            title="登记场景包"
            description="先登记，再把 3DGS 文件放进目标目录；检测通过后即可关联脚本训练。"
            icon={<FolderOpen />}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="场景名称" required>
                <Input
                  value={form.name}
                  onChange={(event) => {
                    update('name', event.target.value)
                    if (!form.id) update('id', slugify(event.target.value))
                  }}
                  placeholder="例如：小学课堂实景 01"
                  maxLength={60}
                />
              </Field>
              <Field label="场景包 ID" required hint="只能用小写字母、数字和短横线">
                <Input
                  value={form.id}
                  onChange={(event) => update('id', slugify(event.target.value))}
                  placeholder="classroom-01"
                  maxLength={40}
                />
              </Field>
              <Field label="场景类型">
                <Select
                  value={form.sceneType}
                  onChange={(event) => update('sceneType', event.target.value)}
                >
                  {SCENE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="关联训练脚本" hint="正式训练需要已确认脚本">
                <Select
                  value={form.scriptId}
                  onChange={(event) => chooseScript(event.target.value)}
                >
                  <option value="">暂不关联</option>
                  {confirmedScripts.map((script) => (
                    <option key={script.id} value={script.id}>
                      {script.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="3DGS 文件" required>
                <Input
                  value={form.splatFile}
                  onChange={(event) => update('splatFile', event.target.value)}
                  placeholder="scene.spz"
                />
              </Field>
              <Field label="交互代理（可选）">
                <Input
                  value={form.proxyFile}
                  onChange={(event) => update('proxyFile', event.target.value)}
                  placeholder="proxy.glb"
                />
              </Field>
              <Field label="演员视频（可选）">
                <Input
                  value={form.actorFile}
                  onChange={(event) => update('actorFile', event.target.value)}
                  placeholder="actor.webm"
                />
              </Field>
              <Field label="目标目录">
                <Input value={rootUrl || '保存后生成'} readOnly />
              </Field>
              <Field
                label="3D 锚点（可选）"
                hint="anchors.json：id / label / position / lookAt / fov 世界坐标"
              >
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(event) => {
                    void importAnchors(event.target.files?.[0])
                    event.target.value = ''
                  }}
                  className="block w-full text-caption text-ink-500 file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-caption file:font-medium file:text-brand-700 hover:file:bg-brand-100"
                />
                {form.anchors?.length ? (
                  <p className="mt-1 text-caption text-success-600">
                    已导入 {form.anchors.length} 个锚点
                    {form.anchors.some((anchor) => anchor.position && anchor.lookAt)
                      ? '（含世界坐标）'
                      : '（仅 yaw/pitch）'}
                  </p>
                ) : (
                  <p className="mt-1 text-caption text-ink-400">
                    未导入时 3DGS 舞台会按包围盒自动取景；正式训练建议提供 position/lookAt。
                  </p>
                )}
                {anchorsError && (
                  <p className="mt-1 text-caption text-danger-600">{anchorsError}</p>
                )}
              </Field>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button icon={<Upload />} onClick={save}>
                登记场景包
              </Button>
              {formLearner && (
                <span className="text-caption text-ink-400">
                  关联学员：{formLearner.name}
                </span>
              )}
            </div>

            <div className="mt-5 border-t border-line pt-4">
              <p className="text-label font-medium text-ink-700">拍摄照片（仅本机统计，不上传）</p>
              <label className="mt-2 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-warm px-4 py-5 text-center transition hover:border-brand-300 hover:bg-brand-50/30">
                <Camera className="size-5 text-ink-400" />
                <span className="text-label text-ink-600">选择照片，核对数量和总大小</span>
                <span className="text-caption text-ink-400">建议 100–300 张，JPG/PNG/WebP</span>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  className="sr-only"
                  onChange={(event) => {
                    setPhotos(Array.from(event.target.files ?? []))
                  }}
                />
              </label>
              {photos.length > 0 && (
                <div className="mt-3 rounded-lg border border-line bg-white px-3.5 py-3 text-caption text-ink-500">
                  <p className="font-medium text-ink-700">
                    已选择 {photos.length} 张 · {formatFileSize(photoBytes)}
                  </p>
                  <p className="mt-1 line-clamp-2">
                    {photos.slice(0, 5).map((file) => file.name).join('、')}
                    {photos.length > 5 ? '…' : ''}
                  </p>
                  <p className="mt-1 text-ink-400">
                    这些照片不会上传；请按清单放入 captures/{form.id || '<id>'}/ 后运行重建脚本。
                  </p>
                </div>
              )}
            </div>
          </SectionCard>

          <SectionCard title="已登记场景包" description="本地登记，不上传 3DGS 文件。">
            {packages.length === 0 ? (
              <EmptyState
                compact
                icon={<FolderOpen />}
                title="还没有登记场景包"
                description="先完成 3DGS 重建，再填写上方表单登记。"
              />
            ) : (
              <div className="space-y-2.5">
                {packages.map((pkg) => {
                  const script = scripts.find((item) => item.id === pkg.scriptId)
                  const state = checks[pkg.id]
                  return (
                    <div
                      key={pkg.id}
                      className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-label font-medium text-ink-800">{pkg.name}</p>
                          <Badge tone="neutral">{pkg.sceneType}</Badge>
                          {state === 'ok' && <Badge tone="success">文件就绪</Badge>}
                          {state === 'missing' && <Badge tone="warning">文件未找到</Badge>}
                          {state === 'checking' && <Badge tone="neutral">检测中</Badge>}
                        </div>
                        <p className="mt-1 text-caption text-ink-400">
                          {pkg.id} · {pkg.rootUrl} · 登记于 {relativeTime(pkg.createdAt)}
                        </p>
                        <p className="mt-1 text-caption text-ink-500">
                          {script ? `关联脚本：${script.name}` : '未关联脚本（只能预览，不能正式训练）'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void check(pkg)}
                          loading={state === 'checking'}
                        >
                          检测文件
                        </Button>
                        {pkg.scriptId && (
                          <Link to={`/training/package/${pkg.id}`}>
                            <Button size="sm" icon={<Play />}>
                              开始训练
                            </Button>
                          </Link>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Trash2 />}
                          onClick={() => remove(pkg)}
                        >
                          删除登记
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>
        </div>

        <div className="space-y-5 lg:sticky lg:top-24">
          <Scanning3DStage
            mode="reconstruction"
            progress={packages.length > 0 ? 100 : 75}
            title="3DGS 实景重建视口"
            subtitle={
              packages.length > 0
                ? '本地场景包已登记，高斯辐射场与相机空间锚点解算完成'
                : '实景照片采集管线就绪，准备解算稀疏点云与高斯泼溅辐射场'
            }
            compact
          />

          <Card className="p-5">
            <p className="text-label font-medium text-ink-700">为什么用 3DGS</p>
            <p className="mt-2 text-caption leading-6 text-ink-500">
              3DGS 是照片级重建，不是生成模型猜出来的场景；画面接近实拍，视点移动有真实视差。
              它没有碰撞和动态光照，所以交互用不可见代理模型，光照保持稳定。
            </p>
            <ul className="mt-3 space-y-2 text-caption leading-5 text-ink-500">
              {[
                '照片来自真实教室，儿童更熟悉',
                '运行时不依赖 GPU 服务器',
                '数据留在本地，适合隐私要求',
                '可以自由视点看四周，但不是自由 WASD',
              ].map((item) => (
                <li key={item} className="flex gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success-500" />
                  {item}
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <p className="text-label font-medium text-ink-700">文件放置示例</p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-ink-950 p-3 text-[11px] leading-5 text-white/80">
{`public/scenes/${form.id || 'classroom-01'}/
  ${form.splatFile || 'scene.spz'}
  ${form.proxyFile || 'proxy.glb'}
  ${form.actorFile || 'actor.webm'}
  anchors.json`}
            </pre>
            <p className="mt-2 text-caption leading-5 text-ink-400">
              3DGS 文件建议用 SPZ/SOG 压缩；单房间 20–150MB 属于正常范围。
            </p>
          </Card>

          <Card className="p-5">
            <p className="text-label font-medium text-ink-700">下一步</p>
            <p className="mt-1 text-caption leading-5 text-ink-400">
              登记并检测通过后，训练入口和生成式场景共用同一套训练播放器、提示等级和数据闭环。
            </p>
            <Link to="/scripts">
              <Button size="sm" variant="outline" className="mt-3">
                去确认训练脚本
              </Button>
            </Link>
          </Card>
        </div>
      </div>
    </div>
  )
}
