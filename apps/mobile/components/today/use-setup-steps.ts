import { getSetupChecklist } from '@orbit/shared/utils'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { useProfile } from '@/hooks/use-profile'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'

export interface SetupSteps {
  items: readonly { key: 'createHabit' | 'logHabit' | 'tryAstra'; done: boolean }[]
  failed: boolean
  dismiss: () => void
}

/** The first steps of an account, as the three moons that the day shows after its habits. It is null when there is nothing to show. */
export function useSetupSteps(enabled: boolean): SetupSteps | null {
  const { profile } = useProfile()
  const dismissed = useUIStore((state) => state.setupChecklistDismissed)
  const setDismissed = useUIStore((state) => state.setSetupChecklistDismissed)
  const preferencesReady = useUIPreferencesReadiness((state) => state.ready)
  const [pending, setPending] = useAccountScopedState(false)
  const [failed, setFailed] = useAccountScopedState(false)
  useResetOnTodayReset(() => setFailed(false))
  const checklist = getSetupChecklist(profile)
  if (!enabled || !preferencesReady || !checklist || (dismissed && !pending)) return null
  const dismiss = () => {
    if (pending) return
    setPending(true)
    setFailed(false)
    setDismissed(true).catch(() => setFailed(true)).finally(() => setPending(false))
  }
  return { items: checklist.items, failed, dismiss }
}
