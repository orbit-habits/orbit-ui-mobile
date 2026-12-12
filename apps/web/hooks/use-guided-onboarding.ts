'use client'

import { resolveGuidedOnboarding } from '@orbit/shared/utils'
import { useConfig } from './use-config'

/** True when the guided onboarding shows: from the first frame, before the config loads, and after it unless the flag `orbit_guided_flows` is off. */
export function useGuidedOnboarding(): boolean {
  return resolveGuidedOnboarding(useConfig().resolvedConfig)
}
