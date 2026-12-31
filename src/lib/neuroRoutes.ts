import type { NeuroModality } from '@/types'

export const NEURO_MODULE_LABELS: Record<NeuroModality, string> = {
  fnirs: '近红外神经功能评估',
  bci: '脑机接口训练',
}

export function hasFnirsWorkspace() {
  return import.meta.env.VITE_FNIRS_ENABLED !== 'false' && !window.xingyao
}

export function neuroListHref(modality: NeuroModality) {
  if (modality === 'fnirs' && hasFnirsWorkspace()) return '/neuro/fnirs/legacy'
  return `/neuro/${modality}`
}

export function neuroRecordHref(learnerId: string, recordId: string, modality: NeuroModality) {
  return `/neuro/${modality}/${learnerId}/${recordId}`
}

export function neuroEditHref(learnerId: string, recordId: string, modality: NeuroModality) {
  return `/neuro/${modality}/${learnerId}/${recordId}/edit`
}

export function neuroNewHref(learnerId: string, modality: NeuroModality) {
  return `/neuro/${modality}/${learnerId}/new`
}
