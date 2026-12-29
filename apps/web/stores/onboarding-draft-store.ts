'use client'

import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import {
  createOnboardingDraftState,
  getPersistedOnboardingDraft,
  mergeOnboardingDraft,
  migrateOnboardingDraft,
  ONBOARDING_DRAFT_STORAGE_VERSION,
  type OnboardingDraftState,
  type PersistedOnboardingDraft,
} from '@orbit/shared/stores'
import { getPersistStorage } from '@/lib/persist-storage'
import { getAccountId } from '@/lib/account-scope'
import { ONBOARDING_DONE_COOKIE, readClientCookie, writeClientCookie } from '@/lib/client-cookie'

export const useOnboardingDraftStore = create<OnboardingDraftState>()(
  persist(
    (set, get) =>
      createOnboardingDraftState(
        set as Parameters<typeof createOnboardingDraftState>[0],
        get,
      ),
    {
      name: 'orbit-onboarding-draft',
      version: ONBOARDING_DRAFT_STORAGE_VERSION,
      storage: createJSONStorage<PersistedOnboardingDraft>(getPersistStorage),
      migrate: migrateOnboardingDraft,
      partialize: getPersistedOnboardingDraft,
      skipHydration: true,
      merge: (persisted, current) => ({
        ...current,
        ...mergeOnboardingDraft(persisted, current, getAccountId()),
        ...(persisted === undefined && readClientCookie(ONBOARDING_DONE_COOKIE) === '1' ? { onboardingLocallyDone: true } : {}),
      }),
    },
  ),
)

// WHY: the proxy reads this cookie to send the first slide or the sign-in page as finished HTML. The browser storage is the older record, so a browser from before the cookie gets it on its next visit, and a browser with the cookie and no saved draft keeps the sign-in that the server sent: https://github.com/orbit-habits/orbit-tickets/issues/3155
useOnboardingDraftStore.subscribe((state, previous) => {
  if (state.onboardingLocallyDone && !previous.onboardingLocallyDone) writeClientCookie(ONBOARDING_DONE_COOKIE, '1')
})

/** Reactive selector: true once the onboarding draft store has rehydrated from localStorage. */
export function useOnboardingDraftHydrated(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => useOnboardingDraftStore.persist.onFinishHydration(onStoreChange),
    () => useOnboardingDraftStore.persist.hasHydrated(),
    () => false,
  )
}

/** Reactive selector: true when the draft store holds unflushed pre-auth onboarding answers. */
export function useOnboardingHasPendingAnswers(): boolean {
  return useOnboardingDraftStore((state) => state.hasPendingAnswers())
}
