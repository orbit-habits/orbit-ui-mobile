import type { Profile } from '../types/profile'
import { getSetupChecklist } from '../utils/setup-checklist'

export interface SetupSteps {
  items: readonly { key: 'createHabit' | 'logHabit' | 'tryAi'; done: boolean }[]
  done: number
  failed: boolean
  dismiss: () => void
}

export interface SetupStepsAdapters {
  useProfile: () => { profile: Profile | null | undefined }
  useDismissed: () => boolean
  useSetDismissed: () => (dismissed: boolean) => Promise<unknown>
  usePreferencesReady: () => boolean
  useAccountScopedState: (initial: boolean) => [boolean, (next: boolean) => void]
  useResetOnTodayReset: (reset: () => void) => void
}

/** The first steps of an account, as the three moons of the wheel, or as rows where no wheel stands. It is null when there is nothing to show. */
export function createUseSetupSteps(adapters: SetupStepsAdapters): (enabled: boolean) => SetupSteps | null {
  return function useSetupSteps(enabled: boolean): SetupSteps | null {
    const { profile } = adapters.useProfile()
    const dismissed = adapters.useDismissed()
    const setDismissed = adapters.useSetDismissed()
    const preferencesReady = adapters.usePreferencesReady()
    const [pending, setPending] = adapters.useAccountScopedState(false)
    const [failed, setFailed] = adapters.useAccountScopedState(false)
    adapters.useResetOnTodayReset(() => setFailed(false))
    const checklist = getSetupChecklist(profile ?? undefined)
    if (!enabled || !preferencesReady || !checklist || (dismissed && !pending)) return null
    const dismiss = () => {
      if (pending) return
      setPending(true)
      setFailed(false)
      setDismissed(true).catch(() => setFailed(true)).finally(() => setPending(false))
    }
    return { items: checklist.items, done: checklist.done, failed, dismiss }
  }
}
