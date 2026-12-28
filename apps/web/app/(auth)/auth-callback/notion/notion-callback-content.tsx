'use client'

import { useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getQueryClient } from '@/lib/query-client'
import { connectionKeys } from '@orbit/shared/query'
import { NOTION_CALLBACK_PATH, NOTION_RETURN_PATH, notionCallbackRequestSchema } from '@orbit/shared/types/notion-connection'
import { completeNotion } from '@/lib/actions/profile'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { getAccountGeneration } from '@/lib/session-epoch'
import { getHeldAccountId } from '@/stores/auth-store'
import { Skeleton } from '@/components/ui/skeleton'

export function NotionCallbackContent() {
  const t = useTranslations()
  const params = useSearchParams()
  const router = useRouter()
  const started = useRef(false)
  const code = params.get('code')
  const state = params.get('state')
  const error = params.get('error')
  useEffect(() => {
    if (started.current) return
    started.current = true
    const generation = getAccountGeneration()
    async function complete() {
      if (error === 'access_denied') { router.replace(NOTION_RETURN_PATH); return }
      try {
        if (error) throw new Error('Notion authorization failed')
        const request = notionCallbackRequestSchema.parse({ code, state, redirectUri: `${window.location.origin}${NOTION_CALLBACK_PATH}` })
        await completeNotion(request, accountIntentWithOrigin(getHeldAccountId()))
        if (getAccountGeneration() !== generation) return
        await getQueryClient().invalidateQueries({ queryKey: connectionKeys.notion() })
        router.replace(NOTION_RETURN_PATH)
      } catch {
        if (getAccountGeneration() === generation) router.replace(`${NOTION_RETURN_PATH}?notionError=1`)
      }
    }
    void complete()
  }, [code, state, error, router])
  return <Skeleton variant="settings" rows={2} label={t('common.loading')} />
}
