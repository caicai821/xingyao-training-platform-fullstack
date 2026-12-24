import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Radio } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import { useAppData } from '@/context/AppDataContext'
import type { SceneProviderStatus as SceneProviderStatusValue } from '@/services/contracts'

const statusLabels: Record<SceneProviderStatusValue['status'], string> = {
  mock: '演示模式',
  unconfigured: '未配置',
  configured: '已配置，尚未检查',
  unverified: '服务地址已响应，连接尚未确认',
  unauthorized: '服务可达，访问令牌校验失败',
  online: '3D 生成服务可连接',
  offline: '暂时无法连接 3D 生成服务',
}

function capabilityLabel(value?: boolean) {
  return value === undefined ? '未确认' : value ? '支持' : '不支持'
}

export function SceneProviderStatus() {
  const navigate = useNavigate()
  const { services } = useAppData()
  const [status, setStatus] = useState<SceneProviderStatusValue>()
  const [loadError, setLoadError] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    let active = true
    setStatus(undefined)
    setLoadError(false)
    services.tasks.providerStatus().then((result) => {
      if (active) setStatus(result)
    }).catch(() => {
      if (active) setLoadError(true)
    })
    return () => { active = false }
  }, [services])

  const check = async () => {
    setChecking(true)
    setLoadError(false)
    try {
      setStatus(await services.tasks.providerStatus(true))
    } catch {
      setLoadError(true)
    } finally {
      setChecking(false)
    }
  }

  const needsConfig = status?.status === 'mock' || status?.status === 'unconfigured'
  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="space-y-1">
        <h2 className="text-label font-semibold text-ink-800">3D 生成服务</h2>
        <p role="status" className="text-caption text-ink-600">
          {loadError
            ? '无法读取服务状态'
            : checking
              ? '正在检查连接…'
              : status
                ? statusLabels[status.status]
                : '正在读取配置…'}
        </p>
        {status?.status === 'online' && (
          <p className="text-caption text-ink-500">
            原样提示词{capabilityLabel(status.capabilities?.verbatimText)} · 原始全景
            {capabilityLabel(status.capabilities?.originalPanorama)}
          </p>
        )}
      </div>
      {needsConfig ? (
        <Button size="sm" variant="outline" onClick={() => navigate('/settings?tab=service')}>
          配置生成服务
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          icon={<Radio />}
          loading={checking}
          disabled={!status && !loadError}
          onClick={() => void check()}
        >
          检查连接
        </Button>
      )}
    </Card>
  )
}
