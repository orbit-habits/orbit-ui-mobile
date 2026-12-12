'use client'

import {
  OnboardingActionsProvider,
  useBufferOnboardingActions,
} from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useGuidedOnboarding } from '@/hooks/use-guided-onboarding'

export default function OnboardingPage() {
  const actions = useBufferOnboardingActions()
  const guided = useGuidedOnboarding()

  return (
    <OnboardingActionsProvider actions={actions} isLive={false}>
      <OnboardingFlow guided={guided} />
    </OnboardingActionsProvider>
  )
}
