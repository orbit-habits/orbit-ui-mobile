'use client'

import { createUseSetupSteps } from '@orbit/shared/hooks'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { useProfile } from '@/hooks/use-profile'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'

export const useSetupSteps = createUseSetupSteps({
  useProfile,
  useDismissed: () => useUIStore((state) => state.setupChecklistDismissed),
  useSetDismissed: () => useUIStore((state) => state.setSetupChecklistDismissed),
  usePreferencesReady: () => useUIPreferencesReadiness((state) => state.ready),
  useAccountScopedState,
  useResetOnTodayReset,
})
