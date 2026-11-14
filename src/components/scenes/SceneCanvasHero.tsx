import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Box,
  Camera,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  ListChecks,
  Play,
} from 'lucide-react'
import { Button } from '@/components/ui'
import { SceneMethodVisual } from './SceneMethodVisual'

const methods = [
  {
    key: 'text',
    title: '文本描述',
    description: '用自然语言描述空间、角色与用途。',
    points: ['自然语言描述空间', '自动带入画像适配', '可保存草稿后提交'],
    to: '/scenes/text',
    icon: FileText,
  },
  {
    key: 'image',
    title: '图像参考',
    description: '上传参考图并补充场景说明。',
    points: ['支持 JPG / PNG / WebP', '参考图辅助空间布局', '可补充文字说明'],
    to: '/scenes/image',
    icon: ImageIcon,
  },
  {
    key: 'script',
    title: '训练脚本',
    description: '从已确认脚本生成结构化请求。',
    points: ['基于已确认脚本', '自动生成结构化请求', '保留步骤与观察要点'],
    to: '/scenes/script',
    icon: ListChecks,
  },
  {
    key: 'capture',
    title: '实景重建',
    description: '用空教室照片重建照片级 3DGS 场景。',
    points: ['手机拍摄 100–300 张', '3DGS 接近实拍', '本地场景包 · 实验功能'],
    to: '/scenes/capture',
    icon: Camera,
  },
] as const

export function SceneCanvasHero() {
  return (
    <section className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-[0.08em] text-ink-400">3D 场景生成</p>
          <h1 className="mt-1 text-page font-semibold text-ink-900">场景生成</h1>
          <p className="mt-1 max-w-2xl text-label leading-5 text-ink-500">
            文本、图像、训练脚本用于生成式场景；实景重建用于核心教室的照片级 3DGS 场景。生成后编排为可训练场景包。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/training/demo">
            <Button size="sm" icon={<Play />}>
              演示训练
            </Button>
          </Link>
          <Link to="/assets">
            <Button size="sm" variant="outline" icon={<ImageIcon />}>
              场景资产库
            </Button>
          </Link>
          <Link to="/scenes/tasks">
            <Button size="sm" variant="outline" icon={<Box />}>
              任务列表
            </Button>
          </Link>
        </div>
      </div>

      <div className="mt-5 grid flex-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {methods.map((method, index) => {
          const Icon = method.icon
          return (
            <Link
              key={method.key}
              to={method.to}
              className="group flex flex-col overflow-hidden rounded-card border border-line bg-surface transition-colors hover:border-line-strong hover:bg-warm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-600/15"
            >
              <div className="relative min-h-[220px] flex-1 overflow-hidden border-b border-line bg-[#f8fbfd]">
                <SceneMethodVisual kind={method.key} />
              </div>

              <div className="flex min-h-[270px] flex-col p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-line bg-white text-ink-500 transition-colors group-hover:border-brand-200 group-hover:bg-brand-50 group-hover:text-brand-700">
                      <Icon className="size-4" strokeWidth={1.8} />
                    </span>
                    <h2 className="truncate text-xl font-semibold text-ink-900">{method.title}</h2>
                  </div>
                  <span className="tnum shrink-0 text-[11px] font-medium text-ink-300">
                    0{index + 1}
                  </span>
                </div>
                <p className="mt-3 text-body leading-6 text-ink-500">
                  {method.description}
                </p>
                <ul className="mt-4 space-y-2">
                  {method.points.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-2 text-caption leading-[18px] text-ink-500"
                    >
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-brand-500" />
                      <span className="min-w-0">{point}</span>
                    </li>
                  ))}
                </ul>
                <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-label font-medium text-brand-700">
                  开始创建
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
