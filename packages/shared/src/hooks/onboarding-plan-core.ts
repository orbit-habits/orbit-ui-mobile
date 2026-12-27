import type { Profile } from '../types/profile'
import { resolveOnboardingPlan } from '../utils/onboarding'
import type { StateHook } from './state-adapter'

type PlanState = { plan: 'Free' | 'Pro' | 'Trial' | 'loading' | null; profile: Profile | undefined }

interface OnboardingPlanAdapters {
  useState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useProfile: () => {
    profile: Profile | undefined
    refetch: () => Promise<{ data: Profile | undefined; isError: boolean }>
  }
  useOffline: () => { isOnline: boolean }
}

export function createUseOnboardingPlan({
  useState,
  useEffect,
  useProfile,
  useOffline,
}: OnboardingPlanAdapters) {
  return function useOnboardingPlan() {
    const { profile, refetch } = useProfile()
    const { isOnline } = useOffline()
    const [cachedProfile] = useState(profile)
    const [attempt, setAttempt] = useState(0)
    const [state, setState] = useState<PlanState>({ plan: 'loading', profile: undefined })
    useEffect(() => {
      let cancelled = false
      async function refresh() {
        if (!isOnline) {
          if (!cancelled) setState({ profile: cachedProfile, plan: resolveOnboardingPlan(cachedProfile, true) })
          return
        }
        const result = await refetch()
        if (cancelled) return
        const currentProfile = result.data ?? cachedProfile
        setState({ profile: currentProfile, plan: resolveOnboardingPlan(currentProfile, result.isError) })
      }
      void refresh()
      return () => { cancelled = true }
    }, [attempt, cachedProfile, isOnline, refetch])
    function retry() {
      setState({ plan: 'loading', profile: undefined })
      setAttempt((current) => current + 1)
    }
    return { ...state, retry }
  }
}
