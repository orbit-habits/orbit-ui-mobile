'use client'

import { useEffect, useId } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { buildAccountScopedStorageKey, readAccountScopedFlag, TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import { hasOpenPromptBlockingOverlay } from '@orbit/shared/stores'
import { useIsClient } from '@/hooks/use-is-client'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useHeldAccountId } from '@/stores/auth-store'
import { useTrialExpired } from '@/hooks/use-profile'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { HasList } from '@/components/upgrade/plans-screen'
import { Caption } from '@/components/kit/words'
import { useSheetHost } from '@/components/ui/sheet'
import { useUIStore } from '@/stores/ui-store'

const STORAGE_KEY = TRIAL_EXPIRED_SEEN_KEY

const PAUSED_FEATURES = [
  'trial.expired.astraCeiling',
  'trial.expired.calendarSync',
  'trial.expired.retrospective',
  'trial.expired.proactiveAstra',
] as const

export function TrialExpiredModal() {
  'use no memo' // WHY: React Compiler would cache the seen flag, so a dismissal in another tab would not show. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const router = useRouter()
  const pathname = usePathname()
  const trialExpired = useTrialExpired()
  const [dismissed, setDismissed] = useAccountScopedState(false)
  const mounted = useIsClient()
  const accountId = useHeldAccountId()
  const scopedKey = accountId === null ? null : buildAccountScopedStorageKey(STORAGE_KEY, accountId)
  const promptId = useId()
  const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
  const openOverlayIds = useUIStore((state) => state.openOverlayIds)
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)
  const reservationId = `${promptId}:${scopedKey ?? ''}`

  useEffect(() => {
    if (scopedKey === null) return
    if (!readAccountScopedFlag(localStorage.getItem(scopedKey), localStorage.getItem(STORAGE_KEY)).adoptsLegacy) return
    localStorage.setItem(scopedKey, '1')
    localStorage.removeItem(STORAGE_KEY)
  }, [scopedKey])

  const isOpen =
    mounted &&
    scopedKey !== null &&
    pathname !== '/upgrade' &&
    !dismissed &&
    trialExpired &&
    // react-doctor-disable-next-line no-unguarded-browser-global-in-render-or-hook-init -- guarded by the `mounted` (useIsClient) short-circuit at the head of this expression; localStorage is only read on the client, never during SSR https://github.com/thomasluizon/orbit-ui-mobile/issues/243
    !readAccountScopedFlag(localStorage.getItem(scopedKey), localStorage.getItem(STORAGE_KEY)).seen
  const reserved = openOverlayIds.includes(reservationId)
  const presented = isOpen && reserved
  useEffect(() => {
    if (!isOpen) {
      if (reserved) unregisterOpenOverlay(reservationId)
      return
    }
    if (!reserved && !anotherOverlayOpen) useUIStore.getState().tryReservePromptOverlay(reservationId)
  }, [anotherOverlayOpen, isOpen, reservationId, reserved, unregisterOpenOverlay])
  useEffect(() => {
    return () => unregisterOpenOverlay(reservationId)
  }, [reservationId, unregisterOpenOverlay])
  const { plans } = useSubscriptionPlans({ enabled: presented })

  function hide() {
    setDismissed(true)
    if (scopedKey !== null) localStorage.setItem(scopedKey, '1')
  }

  if (!presented) return null

  const seePlans = () =>
    closeSheet(() => {
      hide()
      router.push(`/upgrade?from=${encodeURIComponent(pathname)}`)
    })

  return (
    <PromptMoment
      ref={sheetRef}
      scene={{ act: 'nap', options: { target: 'sky', size: 1.3 } }}
      title={t('pro.trial.title')}
      sentence={t('trial.expired.subtitleQuiet')}
      onClose={hide}
      primaryLabel={t('trial.expired.subscribe')}
      onPrimary={seePlans}
      secondaryLabel={t('trial.expired.continueFree')}
      onSecondary={() => closeSheet(hide)}
    >
      <HasList off label={t('trial.expired.heading')} items={PAUSED_FEATURES.map((key) => `${t(key)} · ${t('trial.expired.paused')}`)} />
      {plans ? <Caption>{t('trial.expired.savings', { percent: plans.savingsPercent })}</Caption> : null}
    </PromptMoment>
  )
}
