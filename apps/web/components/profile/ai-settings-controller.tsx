'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  aiSummaryOptimisticCallbacks,
  buildAiSettingsControllerResult,
  notionConnectionQueryOptions,
  proactiveAiOptimisticCallbacks,
  type AiSettingsController,
} from '@orbit/shared/hooks'
import type { Profile } from '@orbit/shared/types/profile'
import { connectionKeys } from '@orbit/shared/query'
import { updateAiSummary, updateProactiveAi, authorizeNotion, disconnectNotion } from '@/lib/actions/profile'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useSaveFailure } from '@/hooks/use-save-failure'
import { NOTION_CALLBACK_PATH, notionConnectionAccess, notionConnectionSchema, type NotionConnection } from '@orbit/shared/types/notion-connection'
import { useConfig } from '@/hooks/use-config'
import { useOffline } from '@/hooks/use-offline'
import { fetchWithThrottle } from '@/lib/throttle-fetch'
import { API } from '@orbit/shared/api'
import { createApiClientError } from '@orbit/shared/utils'

export type { AiSettingsController }

async function fetchNotionConnection(): Promise<NotionConnection> {
  const response = await fetchWithThrottle(API.connections.notion)
  if (!response.ok) throw createApiClientError(response.status, null, 'Connection unavailable')
  return notionConnectionSchema.parse(await response.json())
}

export function useAiSettingsController(
  profile: Profile | undefined,
  patchProfile: (patch: Partial<Profile>) => void,
): AiSettingsController {
  const reportSaveFailure = useSaveFailure()
  const queryClient = useQueryClient()
  const aiSummaryMutation = useAccountScopedMutation({
    mutationFn: (enabled: boolean, intendedAccountId) =>
      updateAiSummary({ enabled }, intendedAccountId),
    ...aiSummaryOptimisticCallbacks(profile, patchProfile, reportSaveFailure, queryClient),
  })
  // react-doctor-disable-next-line query-mutation-missing-invalidation -- The optimistic profile cache update mirrors the stored boolean and rolls back on error. https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  const proactiveMutation = useAccountScopedMutation({
    mutationFn: (enabled: boolean, intendedAccountId) =>
      updateProactiveAi({ enabled }, intendedAccountId),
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
  const authorize = useAccountScopedMutation({
    mutationFn: (_input: void, intendedAccountId) => authorizeNotion({ redirectUri: `${window.location.origin}${NOTION_CALLBACK_PATH}` }, intendedAccountId),
  })
  const disconnect = useAccountScopedMutation({
    mutationFn: (_input: void, intendedAccountId) => disconnectNotion(intendedAccountId),
    onSuccess: () => {
      void queryClient.resetQueries({ queryKey: connectionKeys.notion() })
    },
  })
  return { visible, enabled, isOnline, connection, authorize, disconnect }
}
