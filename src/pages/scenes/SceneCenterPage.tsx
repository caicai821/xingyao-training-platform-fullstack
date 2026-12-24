import { Link } from 'react-router-dom'
import {
  ArrowRight,
  FileText,
  Image as ImageIcon,
  ListChecks,
  Play,
  SlidersHorizontal,
  SquarePen,
} from 'lucide-react'
import { WorkspaceHero } from '@/components/domain/WorkspaceHero'
import { SceneProviderStatus } from '@/components/scenes/SceneProviderStatus'
import workspacePlayMarket from '@/assets/workspace-play-market.webp'

const entries = [
  {
    title: '文本描述',
    description: '用几句话描述空间、布置和训练用途。',
    action: '写场景描述',
    to: '/scenes/text',
    icon: SquarePen,
    tone: 'mint',
  },
  {
    title: '图像参考',
    description: '上传一张参考图，补充希望保留的布局。',
    action: '添加参考图',
    to: '/scenes/image',
    icon: ImageIcon,
    tone: 'sky',
  },
  {
    title: '训练脚本',
    description: '选用已确认的训练脚本，生成配套场景。',
    action: '选择脚本',
    to: '/scenes/script',
    icon: FileText,
    tone: 'sun',
  },
  {
    title: '个性化匹配',
    description: '按学员的训练目标、兴趣和感官偏好匹配已有场景。',
    action: '开始匹配',
    to: '/scenes/match',
    icon: SlidersHorizontal,
    tone: 'lilac',
  },
]

export default function SceneCenterPage() {
  return (
    <div className="mx-auto w-full max-w-page animate-fade-up">
      <WorkspaceHero
        title="场景生成"
        description="创建新的 3D 训练场景，或为学员匹配已有场景。"
        artwork={workspacePlayMarket}
        actions={
          <>
            <Link to="/training/demo" className="studio-button ui-action" data-variant="primary">
              <Play aria-hidden="true" /> 演示训练
            </Link>
            <Link to="/assets" className="studio-button ui-action" data-variant="outline">
              <ImageIcon aria-hidden="true" /> 场景资产库
            </Link>
            <Link to="/scenes/tasks" className="studio-button ui-action" data-variant="outline">
              <ListChecks aria-hidden="true" /> 任务列表
            </Link>
          </>
        }
      />
      <div className="mt-4">
        <SceneProviderStatus />
      </div>
      <section aria-label="创建与匹配方式" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {entries.map(({ to, title, description, action, icon: Icon, tone }) => (
          <Link key={to} to={to} className="studio-entry" data-tone={tone}>
            <span className="studio-entry__icon">
              <Icon className="size-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <h2 className="mt-3 text-title font-semibold text-ink-900">{title}</h2>
            <p className="mt-1 text-label leading-5 text-ink-600">{description}</p>
            <span className="studio-entry__link">
              {action} <ArrowRight aria-hidden="true" />
            </span>
          </Link>
        ))}
      </section>
    </div>
  )
}
