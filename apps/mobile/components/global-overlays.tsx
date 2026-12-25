import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import {
  OnboardingActionsProvider,
  type OnboardingActions,
} from '@/components/onboarding/onboarding-actions-context'
import { CalendarImportPrompt } from '@/components/onboarding/calendar-import-prompt'
import { AstraImportPrompt } from '@/components/onboarding/astra-import-prompt'
import { ReferralPrompt } from '@/components/referral/referral-prompt'
import { MilestoneSharePrompt } from '@/components/milestone-share/milestone-share-prompt'
import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { ReviewMomentSheet } from '@/components/review-moment/review-moment-sheet'
import { ExpiryWarning } from '@/components/ui/expiry-warning'
import { TrialExpiredModal } from '@/components/ui/trial-expired-modal'
import { SavedOffMoment } from '@/components/pro/saved-off-moment'
import { VersionUpdateDrawer } from '@/components/version-update-drawer'

export interface OverlayLayerProps {
  signedIn: boolean
  hasCompletedOnboarding: boolean
  showRetainedOnboarding: boolean
  showPendingPro?: boolean
  pendingProLoaded?: boolean
  onboardingCovered?: boolean
  onboardingActions: OnboardingActions
}

function RetainedOnboarding({ finalStepOnly, covered }: Readonly<{ finalStepOnly: boolean; covered: boolean }>) {
  return <OnboardingFlow finalStepOnly={finalStepOnly} covered={covered} />
}

export function OverlayLayer({
  signedIn,
  hasCompletedOnboarding,
  showRetainedOnboarding,
  showPendingPro = false,
  pendingProLoaded = true,
  onboardingCovered = false,
  onboardingActions,
}: Readonly<OverlayLayerProps>) {
  const onboardingOpen = signedIn && (showRetainedOnboarding || showPendingPro)
  const noticeSuppressed = !signedIn || onboardingOpen || !pendingProLoaded
  const promptsSuppressed = noticeSuppressed || !hasCompletedOnboarding
  return (
    <>
      {signedIn ? <ExpiryWarning /> : null}
      <TrialExpiredModal suppressed={noticeSuppressed} />
      {onboardingOpen ? (
        <OnboardingActionsProvider
          actions={onboardingActions}
          isLive
        >
          <RetainedOnboarding covered={onboardingCovered} finalStepOnly={showPendingPro} />
        </OnboardingActionsProvider>
      ) : null}
      <MarketingConsentPrompt suppressed={promptsSuppressed} />
      <ReferralPrompt suppressed={promptsSuppressed} />
      <MilestoneSharePrompt suppressed={promptsSuppressed} />
      <ReviewMomentSheet suppressed={promptsSuppressed} />
      <CalendarImportPrompt suppressed={promptsSuppressed} />
      <AstraImportPrompt suppressed={promptsSuppressed} />
      <VersionUpdateDrawer suppressed={!signedIn} />
      {signedIn ? <SavedOffMoment /> : null}
    </>
  )
}
