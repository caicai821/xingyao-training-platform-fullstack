import { newRequestId } from '@/lib/utils'
import { useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAppData } from '@/context/AppDataContext'
import { useToast } from '@/context/ToastContext'
import { readDraft, useDraftKey, writeDraft } from './useDraftKey'
import type { PromptScriptGenerationInput } from '@/types'

export function useSceneDescription() {
  const { services, refreshAll, active } = useAppData()
  const { toast } = useToast()
  const navigate = useNavigate()
  const key = useDraftKey('scene-description')
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])

  async function generateDescription(input: PromptScriptGenerationInput) {
    if (!active()) return
    const savedKey = key + JSON.stringify(input)
    const requestId = readDraft<string>(savedKey) ?? newRequestId()
    writeDraft(savedKey, requestId)
    const result = await services.scripts.generate({ ...input, requestId })
    writeDraft(savedKey)
    if (!active()) return
    await refreshAll(true)
    if (!active()) return
    const href = '/scripts/' + result.id
    if (here.current) navigate(href)
    else toast({
      title: '场景描述已生成',
      description: <Link className="text-brand-700 underline" to={href}>查看场景描述</Link>,
    })
  }

  return { here, generateDescription }
}
