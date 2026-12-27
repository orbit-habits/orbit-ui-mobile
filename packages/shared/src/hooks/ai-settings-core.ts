import type { QueryClient } from '@tanstack/query-core'
import { connectionKeys, habitKeys } from '../query/keys'
import type { NotionConnection } from '../types/notion-connection'
import type { Profile } from '../types/profile'

export interface AiSettingsController {
  aiSummaryEnabled: boolean
  proactiveAiEnabled: boolean
  summaryPending: boolean
  proactivePending: boolean
  onToggleSummary: () => void
  onToggleProactive: () => void
}

export function aiSummaryOptimisticCallbacks(
  profile: Profile | undefined,
  patchProfile: (patch: Partial<Profile>) => void,
  reportSaveFailure: (error: unknown) => void,
  queryClient: QueryClient,
) {
  return {
    onMutate: (enabled: boolean) => {
      const previous = profile?.aiSummaryEnabled
      patchProfile({ aiSummaryEnabled: enabled })
      return { previous }
    },
    onError: (error: Error, _enabled: boolean, context: { previous: boolean | undefined } | undefined) => {
      reportSaveFailure(error)
      if (context?.previous !== undefined) {
        patchProfile({ aiSummaryEnabled: context.previous })
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: habitKeys.summaryPrefix() })
    },
  }
}

export function proactiveAiOptimisticCallbacks(
  profile: Profile | undefined,
  patchProfile: (patch: Partial<Profile>) => void,
  reportSaveFailure: (error: unknown) => void,
) {
  return {
    onMutate: (enabled: boolean) => {
      const previous = profile?.proactiveAiEnabled
      patchProfile({ proactiveAiEnabled: enabled })
      return { previous }
    },
    onError: (error: Error, _enabled: boolean, context: { previous: boolean | undefined } | undefined) => {
      reportSaveFailure(error)
      if (context?.previous !== undefined) {
        patchProfile({ proactiveAiEnabled: context.previous })
      }
    },
  }
}

export function buildAiSettingsControllerResult(
  profile: Profile | undefined,
  aiSummaryMutation: { isPending: boolean; mutate: (enabled: boolean) => void },
  proactiveMutation: { isPending: boolean; mutate: (enabled: boolean) => void },
): AiSettingsController {
  const aiSummaryEnabled = Boolean(profile?.hasProAccess && profile.aiSummaryEnabled)
  const proactiveAiEnabled = Boolean(profile?.hasProAccess && profile.proactiveAiEnabled)
  return {
    aiSummaryEnabled,
    proactiveAiEnabled,
    summaryPending: aiSummaryMutation.isPending,
    proactivePending: proactiveMutation.isPending,
    onToggleSummary: () => { if (!aiSummaryMutation.isPending) aiSummaryMutation.mutate(!aiSummaryEnabled) },
    onToggleProactive: () => { if (!proactiveMutation.isPending) proactiveMutation.mutate(!proactiveAiEnabled) },
  }
}

export function notionConnectionQueryOptions(
  enabled: boolean,
  isOnline: boolean,
  fetchNotionConnection: () => Promise<NotionConnection>,
) {
  return {
    queryKey: connectionKeys.notion(),
    queryFn: fetchNotionConnection,
    enabled: enabled && isOnline,
    staleTime: 0,
  }
}
