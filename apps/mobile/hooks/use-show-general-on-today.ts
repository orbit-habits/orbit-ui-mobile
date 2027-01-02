import { useEffect } from 'react'
import { API } from '@orbit/shared/api'
import type { Profile } from '@orbit/shared/types/profile'
import { createShowGeneralOnTodayMigration, resolveShowGeneralOnToday } from '@orbit/shared/utils'
import { getAccountId, useAccountId } from '@/lib/account-scope'
import { apiClient } from '@/lib/api-client'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { getAccountGeneration } from '@/lib/session-epoch'
import { showGeneralOnTodayStorage, useLegacyShowGeneralOnToday, writeShowGeneralOnToday } from '@/lib/show-general-on-today-storage'
import { useAccountScopedMutation } from './use-account-scoped-mutation'
import { useSaveFailure } from './use-save-failure'

const migrate = createShowGeneralOnTodayMigration()

export function useShowGeneralOnToday(value: Profile['showGeneralOnToday']): boolean {
  return resolveShowGeneralOnToday(value, useLegacyShowGeneralOnToday())
}

export function useShowGeneralOnTodayMigration(
  value: Profile['showGeneralOnToday'],
  online: boolean,
  refetch: () => Promise<unknown>,
): void {
  const accountId = useAccountId()

  useEffect(() => {
    if (!accountId || !online) return
    const generation = getAccountGeneration()
    const isCurrent = () => getAccountId() === accountId && getAccountGeneration() === generation
    void migrate(accountId, value, showGeneralOnTodayStorage(accountId), async () => {
      await apiClient<void>(API.profile.showGeneralOnToday, {
        method: 'PUT',
        body: JSON.stringify({ enabled: true, onlyIfUnset: true }),
        isCurrent,
      })
      if (isCurrent()) await refetch()
      if (!isCurrent()) throw new Error('Account changed')
    }).catch(() => {
      // WHY: a failed import leaves the original preference for a later attempt. https://github.com/orbit-habits/orbit-tickets/issues/3193
    })
  }, [accountId, online, value, refetch])
}

export function useShowGeneralOnTodaySwitch(
  profile: Profile | undefined,
  patchProfile: (patch: Partial<Profile>) => void,
) {
  const value = profile?.showGeneralOnToday
  const enabled = useShowGeneralOnToday(value)
  const reportSaveFailure = useSaveFailure()
  const { mutate } = useAccountScopedMutation({
    scope: { id: 'profile-show-general-on-today' },
    networkMode: 'always',
    mutationFn: ({ next, generation }: { next: boolean; generation: number }) => performQueuedApiMutation({
      type: 'setShowGeneralOnToday',
      scope: 'profile',
      endpoint: API.profile.showGeneralOnToday,
      method: 'PUT',
      payload: { enabled: next },
      dedupeKey: 'profile-show-general-on-today',
      isCurrent: () => getAccountGeneration() === generation,
    }),
    onMutate: ({ next }) => {
      patchProfile({ showGeneralOnToday: next })
      return { previous: value }
    },
    onError: (error, _next, context) => {
      patchProfile({ showGeneralOnToday: context?.previous })
      reportSaveFailure(error)
    },
  })

  async function toggle(next: boolean) {
    if (value !== undefined) mutate({ next, generation: getAccountGeneration() })
    else {
      const generation = getAccountGeneration()
      try {
        await writeShowGeneralOnToday(next)
      } catch (error) {
        if (getAccountGeneration() === generation) reportSaveFailure(error)
      }
    }
  }

  return { enabled, toggle }
}
