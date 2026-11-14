import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, MapPin, Save, X } from 'lucide-react'
import { Button, Select } from '@/components/ui'
import { Badge } from '@/components/ui/feedback'
import { PanoramaViewer } from '@/components/domain/PanoramaViewer'
import { previewTextureUrl } from '@/services/http'
import { cn } from '@/lib/utils'
import type { SceneAsset } from '@/types'
import type { CameraAnchor, SceneTrainingPlan } from '@/types/training'

interface ViewState {
  yaw: number
  pitch: number
  fov: number
}

export function AnchorCalibrator({
  open,
  asset,
  plan,
  onClose,
  onSave,
  saving = false,
}: {
  open: boolean
  asset: SceneAsset
  plan?: SceneTrainingPlan
  onClose: () => void
  onSave: (plan: SceneTrainingPlan) => void
  saving?: boolean
}) {
  const planRef = useRef(plan)
  planRef.current = plan
  const [draft, setDraft] = useState<SceneTrainingPlan | null>(null)
  const [selectedAnchorId, setSelectedAnchorId] = useState('')
  const [viewTarget, setViewTarget] = useState<ViewState | null>(null)
  const [currentView, setCurrentView] = useState<ViewState | null>(null)

  useEffect(() => {
    if (!open || !planRef.current) return
    const next = structuredClone(planRef.current)
    setDraft(next)
    const first = next.anchors[0]
    setSelectedAnchorId(first?.id ?? '')
    setViewTarget(first ? { yaw: first.yaw, pitch: first.pitch, fov: first.fov } : null)
    setCurrentView(first ? { yaw: first.yaw, pitch: first.pitch, fov: first.fov } : null)
  }, [open])

  const panoramaSrc = useMemo(() => {
    if (!asset.previewUrl) return ''
    return previewTextureUrl(asset.previewUrl) ?? asset.previewUrl
  }, [asset.previewUrl])

  const selectedAnchor = draft?.anchors.find((anchor) => anchor.id === selectedAnchorId)
  const selectedHotspots = draft?.hotspots.filter(
    (hotspot) => hotspot.anchorId === selectedAnchorId,
  )

  if (!open || !draft) return null

  const applyAnchorView = (anchor: CameraAnchor) => {
    setSelectedAnchorId(anchor.id)
    setViewTarget({ yaw: anchor.yaw, pitch: anchor.pitch, fov: anchor.fov })
    setCurrentView({ yaw: anchor.yaw, pitch: anchor.pitch, fov: anchor.fov })
  }

  const selectAnchor = (anchor: CameraAnchor) => {
    // 切换前把当前视角写回上一个锚点，避免拖动结果丢失。
    if (selectedAnchor && currentView) {
      setDraft((previous) =>
        previous
          ? {
              ...previous,
              anchors: previous.anchors.map((item) =>
                item.id === selectedAnchor.id ? { ...item, ...currentView } : item,
              ),
              updatedAt: new Date().toISOString(),
            }
          : previous,
      )
    }
    applyAnchorView(anchor)
  }

  const saveCurrentView = () => {
    if (!selectedAnchor || !currentView) return
    setDraft((previous) =>
      previous
        ? {
            ...previous,
            anchors: previous.anchors.map((anchor) =>
              anchor.id === selectedAnchor.id ? { ...anchor, ...currentView } : anchor,
            ),
            updatedAt: new Date().toISOString(),
          }
        : previous,
    )
    setViewTarget({ ...currentView })
  }

  const updateHotspot = (
    hotspotId: string,
    patch: Partial<{ x: number; y: number }>,
  ) => {
    setDraft((previous) =>
      previous
        ? {
            ...previous,
            hotspots: previous.hotspots.map((hotspot) =>
              hotspot.id === hotspotId ? { ...hotspot, ...patch } : hotspot,
            ),
            updatedAt: new Date().toISOString(),
          }
        : previous,
    )
  }

  const updateStepAnchor = (stepId: string, anchorId: string) => {
    setDraft((previous) => {
      if (!previous) return previous
      const hotspotIds = previous.hotspots
        .filter((hotspot) => hotspot.anchorId === anchorId)
        .map((hotspot) => hotspot.id)
      return {
        ...previous,
        steps: previous.steps.map((step) =>
          step.stepId === stepId ? { ...step, anchorId, hotspotIds } : step,
        ),
        updatedAt: new Date().toISOString(),
      }
    })
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-ink-950 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] text-white/40">训练编排 · 视角标定</p>
          <h2 className="truncate text-lg font-semibold">{asset.name}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={asset.representation === '3dgs' ? 'success' : 'neutral'}>
            {asset.representation === '3dgs' ? '3DGS 实景' : '全景场景'}
          </Badge>
          <Button
            size="sm"
            variant="ghost"
            icon={<X />}
            className="text-white/60 hover:bg-white/10 hover:text-white"
            onClick={onClose}
          >
            取消
          </Button>
          <Button
            size="sm"
            icon={<Save />}
            loading={saving}
            className="bg-brand-600 text-white hover:bg-brand-700"
            onClick={() => onSave(draft)}
          >
            保存编排
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_390px]">
        <div className="relative min-h-[320px] overflow-hidden bg-ink-950">
          {panoramaSrc ? (
            <PanoramaViewer
              src={panoramaSrc}
              alt={`${asset.name} 视角标定`}
              className="h-full w-full"
              initialView={viewTarget ?? undefined}
              onViewChange={setCurrentView}
              autoRotateDefault={false}
            />
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-[12px] leading-6 text-white/45">
              该资产没有全景预览图。3DGS 场景请通过场景包的 anchors.json 提供世界坐标锚点。
            </div>
          )}
          <div className="pointer-events-none absolute left-4 top-4 rounded-full bg-ink-950/65 px-3 py-1.5 text-[11px] text-white/70 backdrop-blur">
            拖动到目标位置 → 点右侧“保存当前视角”
          </div>
          {currentView && (
            <div className="pointer-events-none absolute bottom-4 left-4 rounded-full bg-ink-950/65 px-3 py-1.5 text-[10px] tabular-nums text-white/60 backdrop-blur">
              yaw {currentView.yaw.toFixed(2)} · pitch {currentView.pitch.toFixed(2)} · fov{' '}
              {Math.round(currentView.fov)}°
            </div>
          )}
        </div>

        <div className="min-h-0 overflow-y-auto border-t border-white/10 bg-ink-950/80 p-4 lg:border-l lg:border-t-0">
          <p className="text-[11px] font-medium text-white/45">锚点</p>
          <div className="mt-2 space-y-1.5">
            {draft.anchors.map((anchor) => (
              <button
                key={anchor.id}
                type="button"
                onClick={() => selectAnchor(anchor)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[12px] transition',
                  anchor.id === selectedAnchorId
                    ? 'border-brand-300/70 bg-brand-500/20 text-white'
                    : 'border-white/10 bg-white/5 text-white/60 hover:bg-white/10',
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <MapPin className="size-3.5 shrink-0" />
                  <span className="truncate">{anchor.label}</span>
                </span>
                <span className="shrink-0 text-[10px] text-white/35">
                  {anchor.id}
                </span>
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant="outline"
            icon={<Check />}
            className="mt-3 w-full border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"
            onClick={saveCurrentView}
          >
            保存当前视角到「{selectedAnchor?.label ?? '锚点'}」
          </Button>

          {selectedHotspots && selectedHotspots.length > 0 && (
            <div className="mt-5 border-t border-white/10 pt-4">
              <p className="text-[11px] font-medium text-white/45">热区位置（屏幕空间）</p>
              <div className="mt-2 space-y-3">
                {selectedHotspots.map((hotspot) => (
                  <div key={hotspot.id} className="rounded-lg border border-white/10 bg-white/5 p-2.5">
                    <div className="flex items-center justify-between text-[11px] text-white/65">
                      <span>{hotspot.label}</span>
                      <span className="tabular-nums text-white/35">
                        {Math.round(hotspot.x * 100)}% / {Math.round(hotspot.y * 100)}%
                      </span>
                    </div>
                    <label className="mt-2 flex items-center gap-2 text-[10px] text-white/40">
                      X
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={hotspot.x}
                        onChange={(event) =>
                          updateHotspot(hotspot.id, { x: Number(event.target.value) })
                        }
                        className="flex-1 accent-brand-400"
                      />
                    </label>
                    <label className="mt-1 flex items-center gap-2 text-[10px] text-white/40">
                      Y
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={hotspot.y}
                        onChange={(event) =>
                          updateHotspot(hotspot.id, { y: Number(event.target.value) })
                        }
                        className="flex-1 accent-brand-400"
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="text-[11px] font-medium text-white/45">步骤 → 锚点</p>
            <div className="mt-2 space-y-2">
              {draft.steps.map((step, index) => (
                <div key={step.stepId} className="rounded-lg border border-white/10 bg-white/5 p-2.5">
                  <p className="truncate text-[11px] text-white/65">
                    {index + 1}. {step.title}
                  </p>
                  <Select
                    value={step.anchorId}
                    onChange={(event) => updateStepAnchor(step.stepId, event.target.value)}
                    className="mt-1.5 h-8 text-[11px]"
                  >
                    {draft.anchors.map((anchor) => (
                      <option key={anchor.id} value={anchor.id}>
                        {anchor.label}
                      </option>
                    ))}
                  </Select>
                  <p className="mt-1 truncate text-[9px] text-white/30">
                    观察：{step.observationKeys.join('、')}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {asset.representation === '3dgs' && (
            <p className="mt-4 rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-[10px] leading-5 text-amber-100/70">
              3DGS 场景的锚点使用世界坐标（anchors.json 的 position / lookAt）；这里的 yaw/pitch 只用于全景预览。
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
