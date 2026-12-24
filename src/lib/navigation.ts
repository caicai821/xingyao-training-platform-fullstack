import {
  Activity,
  Box,
  BrainCircuit,
  ClipboardList,
  FileText,
  FolderOpen,
  Grid3x3,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  Radar,
  ScanLine,
  Settings,
  Sparkles,
  Target,
  Upload,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

/** 全站唯一信息架构数据源：只有一个层级的叶子菜单。 */
export interface NavItem {
  id: string
  label: string
  to?: string
  icon?: LucideIcon
  children?: NavItem[]
}

export interface NavSection {
  id: string
  label: string
  items: NavItem[]
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'workspace',
    label: '工作台',
    items: [{ id: 'dashboard', label: '总览', to: '/dashboard', icon: LayoutDashboard }],
  },
  {
    id: 'learners',
    label: '学员与能力',
    items: [
      { id: 'learner-files', label: '学员档案', to: '/learners', icon: Users },
      {
        id: 'profiles',
        label: '能力画像',
        to: '/profiles',
        icon: Sparkles,
        children: [
          { id: 'profile-overview', label: '画像总览', to: '/profiles', icon: LayoutGrid },
          { id: 'profile-collect', label: '采集与交互', to: '/profiles/collect', icon: Upload },
          { id: 'profile-reference', label: '测试题参考评分', to: '/profiles/reference', icon: ClipboardList },
          { id: 'profile-analysis', label: '分析详情', to: '/profiles/analysis', icon: ScanLine },
        ],
      },
      {
        id: 'neuro',
        label: '神经评估与训练',
        to: '/neuro',
        icon: BrainCircuit,
        children: [
          { id: 'neuro-fnirs', label: '近红外神经功能评估', to: '/neuro/fnirs', icon: Radar },
          { id: 'neuro-bci', label: '脑机接口训练', to: '/neuro/bci', icon: Activity },
        ],
      },
    ],
  },
  {
    id: 'training',
    label: '训练方案',
    items: [
      { id: 'goals', label: '训练目标', to: '/goals', icon: Target },
      { id: 'scripts', label: '训练脚本', to: '/scripts', icon: FileText },
    ],
  },
  {
    id: 'scenes',
    label: '3D 场景生成',
    items: [
      { id: 'scene-center', label: '场景生成', to: '/scenes', icon: Box },
      { id: 'scene-projection', label: '三面墙投影', to: '/scenes/projection', icon: Grid3x3 },
      { id: 'scene-tasks', label: '生成任务', to: '/scenes/tasks', icon: ListChecks },
    ],
  },
  {
    id: 'assets',
    label: '资产与记录',
    items: [
      { id: 'asset-library', label: '场景资产库', to: '/assets', icon: ImageIcon },
      { id: 'records', label: '方案与任务记录', to: '/records', icon: FolderOpen },
    ],
  },
  {
    id: 'system',
    label: '系统配置',
    items: [{ id: 'system-settings', label: '系统设置', to: '/settings', icon: Settings }],
  },
]

/** 按最长前缀匹配当前叶子菜单，避免 /scenes 与 /scenes/tasks 同时高亮。 */
export function resolveActiveNav(pathname: string): string | undefined {
  let active: { id: string; length: number } | undefined
  const consider = (id: string, to?: string) => {
    if (!to) return
    const path = to.split('?')[0]
    if (pathname === path || pathname.startsWith(`${path}/`)) {
      if (!active || path.length >= active.length) {
        active = { id, length: path.length }
      }
    }
  }
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      consider(item.id, item.to)
      for (const child of item.children ?? []) consider(child.id, child.to)
    }
  }
  return active?.id
}
