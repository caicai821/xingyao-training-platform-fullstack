import { useAuth } from '@/context/AuthContext'
import { useAppData } from '@/context/AppDataContext'

export function useDraftKey(...parts: string[]) {
  const { user } = useAuth()
  const { settings } = useAppData()
  return 'xingyao.draft.v1:' + JSON.stringify([settings.apiMode, settings.apiBaseUrl, user?.id, ...parts])
}

export function readDraft<T>(key: string): T | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined
  } catch { return undefined }
}

export function writeDraft(key: string, value?: unknown) {
  try {
    if (value === undefined) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
    return true
  } catch { return false }
}
