import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import {
  aiSummaryOptimisticCallbacks,
  buildAiSettingsControllerResult,
  notionConnectionQueryOptions,
  proactiveAiOptimisticCallbacks,
  type AiSettingsController,
} from '@orbit/shared/hooks'
import { connectionKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { NOTION_CALLBACK_PATH, notionAuthorizationSchema, notionConnectionAccess, notionConnectionSchema, type NotionConnection } from '@orbit/shared/types/notion-connection'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useSaveFailure } from '@/hooks/use-save-failure'
import { useConfig } from '@/hooks/use-config'
import { useOffline } from '@/hooks/use-offline'
import { apiClient } from '@/lib/api-client'
import { getAccountGeneration } from '@/lib/session-epoch'
import { APP_LINK_ORIGIN } from '@/lib/app-link-origin'

export type { AiSettingsController }

async function fetchNotionConnection(): Promise<NotionConnection> {
  return apiClient(API.connections.notion, {}, notionConnectionSchema)
}

export function useAiSettingsController(
  profile: Profile | undefined,
  patchProfile: (patch: Partial<Profile>) => void,
): AiSettingsController {
  const reportSaveFailure = useSaveFailure()
  const queryClient = useQueryClient()
  const aiSummaryMutation = useAccountScopedMutation({
    mutationFn: (enabled: boolean) => performQueuedApiMutation({
      type: 'setAiSummary',
      scope: 'profile',
      endpoint: API.profile.aiSummary,
      method: 'PUT',
      payload: { enabled },
      dedupeKey: 'profile-ai-summary',
    }),
    ...aiSummaryOptimisticCallbacks(profile, patchProfile, reportSaveFailure, queryClient),
  })
  // react-doctor-disable-next-line query-mutation-missing-invalidation -- The optimistic profile cache update mirrors the stored boolean and rolls back on error. https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  const proactiveMutation = useAccountScopedMutation({
    mutationFn: (enabled: boolean) => performQueuedApiMutation({
      type: 'setProactiveAi',
      scope: 'profile',
      endpoint: API.profile.proactiveAi,
      method: 'PUT',
      payload: { enabled },
      dedupeKey: 'profile-proactive-ai',
    }),
    ...proactiveAiOptimisticCallbacks(profile, patchProfile, reportSaveFailure),
  })

  return buildAiSettingsControllerResult(profile, aiSummaryMutation, proactiveMutation)
}

export function useNotionConnectionController(hasProAccess: boolean) {
  const { config } = useConfig()
  const { isOnline } = useOffline()
  const queryClient = useQueryClient()
  const { visible, enabled } = notionConnectionAccess(config.features.notion_integration?.enabled, hasProAccess)
  const connection = useQuery(notionConnectionQueryOptions(enabled, isOnline, fetchNotionConnection))
  const authorize = useMutation({
    mutationFn: async (generation: number) => {
      const authorization = await apiClient(API.connections.notionAuthorize, {
        method: 'POST', body: JSON.stringify({ redirectUri: `${APP_LINK_ORIGIN}${NOTION_CALLBACK_PATH}` }),
        isCurrent: () => getAccountGeneration() === generation,
      }, notionAuthorizationSchema)
      if (getAccountGeneration() !== generation) throw new Error('Account changed')
      return authorization
    },
  })
  const disconnect = useMutation({
    mutationFn: (generation: number) => apiClient<void>(API.connections.notion, { method: 'DELETE', isCurrent: () => getAccountGeneration() === generation }),
    onSuccess: (_response, generation) => {
      if (getAccountGeneration() !== generation) return
      void queryClient.resetQueries({ queryKey: connectionKeys.notion() })
    },
  })
  return { visible, enabled, isOnline, connection, authorize, disconnect }
}
