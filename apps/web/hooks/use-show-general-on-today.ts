'use client'

import { useEffect, useSyncExternalStore } from 'react'
import type { Profile } from '@orbit/shared/types/profile'
import { createShowGeneralOnTodayMigration, resolveShowGeneralOnToday } from '@orbit/shared/utils'
import { updateShowGeneralOnToday } from '@/lib/actions/profile'
import { useAccountId } from '@/lib/account-scope'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { showGeneralOnTodayStorage, subscribeToShowGeneralOnToday } from '@/lib/show-general-on-today-storage'
import { useHeldAccountId } from '@/stores/auth-store'
import { useAccountScopedMutation } from './use-account-scoped-mutation'
import { useSaveFailure } from './use-save-failure'

const migrate = createShowGeneralOnTodayMigration()
const serverDeviceValue = () => false

export function useShowGeneralOnToday(value: Profile['showGeneralOnToday']): boolean {
  const accountId = useAccountId()
  const legacy = useSyncExternalStore(subscribeToShowGeneralOnToday, showGeneralOnTodayStorage(accountId).read, serverDeviceValue)
  return resolveShowGeneralOnToday(value, legacy)
}

export function useShowGeneralOnTodayMigration(
  value: Profile['showGeneralOnToday'],
  online: boolean,
  refetch: () => Promise<unknown>,
): void {
  const accountId = useHeldAccountId()

  useEffect(() => {
    if (!accountId || !online) return
    void migrate(accountId, value, showGeneralOnTodayStorage(accountId), async () => {
      await updateShowGeneralOnToday({ enabled: true, onlyIfUnset: true }, accountIntentWithOrigin(accountId))
      await refetch()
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
    mutationFn: (next: boolean, intendedAccountId) =>
      updateShowGeneralOnToday({ enabled: next }, intendedAccountId),
    onMutate: (next) => {
      patchProfile({ showGeneralOnToday: next })
      return { previous: value }
    },
    onError: (error, _next, context) => {
      patchProfile({ showGeneralOnToday: context?.previous })
      reportSaveFailure(error)
    },
  })

  function toggle() {
    if (value !== undefined) mutate(!enabled)
    else {
      try {
        showGeneralOnTodayStorage().write(!enabled)
      } catch (error) {
        reportSaveFailure(error)
      }
    }
  }

  return { enabled, toggle }
}
