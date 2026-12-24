import {
  OnboardingActionsProvider,
  useBufferOnboardingActions,
} from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftHydrated } from '@/stores/onboarding-draft-store'

export default function OnboardingScreen() {
  const actions = useBufferOnboardingActions()
  const draftHydrated = useOnboardingDraftHydrated()
  if (!draftHydrated) return null

  return (
    <OnboardingActionsProvider actions={actions} isLive={false}>
      <OnboardingFlow />
    </OnboardingActionsProvider>
  )
}
