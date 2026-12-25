import type { StateHook } from '../hooks/state-adapter'
import type { Profile } from '../types/profile'

export interface OnboardingHoldState {
  held: boolean
  setHeld: (held: boolean) => void
}

/** A page that must stay in front (the clean page after Start over) holds the first start back until the person leaves it. */
export function createOnboardingHoldState(set: (state: Partial<OnboardingHoldState>) => void): OnboardingHoldState {
  return { held: false, setHeld: (held) => set({ held }) }
}

interface OnboardingHoldAdapters {
  useState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useOnboardingHold: <Selected>(selector: (state: OnboardingHoldState) => Selected) => Selected
}

interface OnboardingHoldHooks {
  useHoldOnboarding: (active: boolean) => void
  useKeptProfile: (loaded: Profile | undefined, loading: boolean) => { profile: Profile | undefined; isLoading: boolean }
}

/**
 * `useHoldOnboarding`: while `active`, the first start stays closed. It opens when the page that holds it goes away.
 *
 * `useKeptProfile`: Start over clears the profile query while its clean page stands inside the profile screen, so the screen keeps the last profile until the person leaves that page.
 */
export function createOnboardingHoldHooks({ useState, useEffect, useOnboardingHold }: OnboardingHoldAdapters): OnboardingHoldHooks {
  return {
    useHoldOnboarding: function useHoldOnboarding(active) {
      const setHeld = useOnboardingHold((state) => state.setHeld)
      useEffect(() => {
        if (!active) return
        setHeld(true)
        return () => setHeld(false)
      }, [active, setHeld])
    },
    useKeptProfile: function useKeptProfile(loaded, loading) {
      const held = useOnboardingHold((state) => state.held)
      const [kept, setKept] = useState(loaded)
      if (loaded && loaded !== kept) setKept(loaded)
      const profile = loaded ?? (held ? kept : undefined)
      return { profile, isLoading: loading && !(held && profile) }
    },
  }
}
