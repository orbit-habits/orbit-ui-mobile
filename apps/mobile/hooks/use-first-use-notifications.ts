import { useCallback } from 'react'
import { useFocusEffect } from 'expo-router'
import type { Profile } from '@orbit/shared/types/profile'
import { useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { usePushNotifications } from '@/hooks/use-push-notifications'

export function useFirstUseNotifications(profile: Profile | null | undefined) {
  const { requestFirstUsePermission } = usePushNotifications()
  const introductionClosed = useOnboardingProPending() === false
  const ready = profile?.hasCompletedOnboarding === true && introductionClosed
  useFocusEffect(useCallback(() => {
    if (!ready) return
    let focused = true
    void requestFirstUsePermission(() => focused)
    return () => { focused = false }
  }, [ready, requestFirstUsePermission]))
}
