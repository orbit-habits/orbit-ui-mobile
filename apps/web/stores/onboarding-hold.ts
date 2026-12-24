'use client'

import { useEffect, useState } from 'react'
import type { Profile } from '@orbit/shared/types/profile'
import { create } from 'zustand'
import { createOnboardingHoldState, type OnboardingHoldState } from '@orbit/shared/stores'

export const useOnboardingHold = create<OnboardingHoldState>((set) => createOnboardingHoldState(set))

/** While `active`, the first start stays closed. It opens when the page that holds it goes away. */
export function useHoldOnboarding(active: boolean) {
  const setHeld = useOnboardingHold((state) => state.setHeld)
  useEffect(() => {
    if (!active) return
    setHeld(true)
    return () => setHeld(false)
  }, [active, setHeld])
}

/** Start over clears the profile query while its clean page stands inside the profile screen, so the screen keeps the last profile until the person leaves that page. */
export function useKeptProfile(loaded: Profile | undefined, loading: boolean) {
  const held = useOnboardingHold((state) => state.held)
  const [kept, setKept] = useState(loaded)
  if (loaded && loaded !== kept) setKept(loaded)
  const profile = loaded ?? (held ? kept : undefined)
  return { profile, isLoading: loading && !(held && profile) }
}
