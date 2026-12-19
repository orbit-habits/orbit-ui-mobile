import {
  OnboardingActionsProvider,
  useBufferOnboardingActions,
} from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useFlag } from '@/hooks/use-flag'
import { useOnboardingDraftHydrated } from '@/stores/onboarding-draft-store'

export default function OnboardingScreen() {
  const actions = useBufferOnboardingActions()
  const guided = useFlag('orbit_guided_flows')
  const draftHydrated = useOnboardingDraftHydrated()
  if (!draftHydrated) return null

  return (
    <OnboardingActionsProvider actions={actions} isLive={false}>
      <OnboardingFlow guided={guided} />
    </OnboardingActionsProvider>
  )
}
