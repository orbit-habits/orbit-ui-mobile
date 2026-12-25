'use client'

import { useProfile } from '@/hooks/use-profile'

import { getProfileTrialEndHint } from '@orbit/shared/utils/profile-navigation'

import { useCallback, useEffect, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useDocumentTitle } from '@/hooks/use-document-title'
import {
  getTrialDaysLeft,
  getSubscriptionBillingProvider,
  shouldFetchStripeBilling,
  resolveSubscriptionScreen,
  resolveUpgradeHeader,
  playManageSubscriptionUrl,
} from '@orbit/shared/utils'
import { isSafeAuthReturnUrl } from '@orbit/shared/utils/login-attempt'
import type { SubscriptionPortalState, SubscriptionScreenState } from '@orbit/shared/utils'

import { PurchaseResult, usePurchaseOrigin } from '@/components/upgrade/purchase-result'
import { SubscriptionNotice } from '@/components/upgrade/subscription-notice'
import { BillingScreen } from '@/components/upgrade/billing-screen'
import { PlansScreen, PlansWait } from '@/components/upgrade/plans-screen'
import { StayFreeLink } from '@/components/upgrade/stay-free-link'
import { MomentScreen } from '@/components/kit/screens'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { openCustomerPortal } from '@/lib/actions/subscription'
import { getHeldAccountId } from '@/stores/auth-store'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAppToast } from '@/hooks/use-app-toast'
import { useStripeCheckout } from '@/hooks/use-stripe-checkout'
import { useStripeCheckoutReturn } from '@/hooks/use-stripe-checkout-return'
import { useBilling } from '@/hooks/use-billing'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useOffline } from '@/hooks/use-offline'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { useSubscriptionStatus } from '@/hooks/use-subscription-status'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useHeldAccountId } from '@/stores/auth-store'
import { RetryWay } from '@/components/kit/ways'

function settlingCheckout<Interval>(isSettling: boolean, checkoutLoading: Interval | null): Interval | 'yearly' | null {
  return checkoutLoading ?? (isSettling ? 'yearly' : null)
}

const BILLING_PROVIDER: Partial<Record<string, 'play' | 'app_store'>> = { play: 'play', app_store: 'app_store' }
const PORTAL_RETURN_KEY = 'orbit.subscription.portal-return'
const AI_SETTINGS_ROUTE = '/profile/ai'
const LEGACY_AI_SETTINGS_ROUTE = '/profile/astra'

function knownOrigin(from: string | null): string | null {
  return from === AI_SETTINGS_ROUTE || from === LEGACY_AI_SETTINGS_ROUTE ? AI_SETTINGS_ROUTE : null
}

function purchaseOrigin(from: string | null): string | null {
  return knownOrigin(from) ?? (isSafeAuthReturnUrl(from) ? from : null)
}

function settledStatus<Status>(state: SubscriptionScreenState, status: Status | null): Status | null {
  return state === 'loading' || state === 'load-failed' ? null : status
}

export default function UpgradePage() {
  const t = useTranslations()
  const locale = useLocale()
  const from = useSearchParams().get('from')
  const fallbackRoute = knownOrigin(from) ?? '/profile'
  const goBackOrFallback = useGoBackOrFallback()
  const backLabel = useBackLabel(fallbackRoute)
  const { showSuccess, showPersistentError } = useAppToast()
  const { isOnline } = useOffline()
  const heldAccountId = useHeldAccountId()
  const {
    status: subscriptionStatus,
    isLoading: isStatusLoading,
    isError: isStatusError,
    refetch: refetchStatus,
  } = useSubscriptionStatus()

  const rememberFrom = usePurchaseOrigin(from)
  const { checkout: handleCheckout, checkoutLoading, checkoutError } = useStripeCheckout(rememberFrom)
  const { hasReturnError, isSettling, purchaseConfirmed, retryReturn } = useStripeCheckoutReturn({ toastOnSuccess: false })

  const { profile: accountProfile } = useProfile({ enabled: subscriptionStatus?.aiMessagesPeriod === 'week' || purchaseConfirmed })
  const status = useMemo(() => subscriptionStatus ? { ...subscriptionStatus, timeZone: accountProfile?.timeZone } : null, [subscriptionStatus, accountProfile?.timeZone])
  const trialDaysLeft = getTrialDaysLeft(status)
  const {
    plans,
    isLoading: isLoadingPlans,
    isError: isPlansError,
    refetch: refetchPlans,
    discountedAmount,
  } = useSubscriptionPlans()

  const provider = getSubscriptionBillingProvider(status)
  const {
    billing,
    isLoading: isBillingLoading,
    isError: isBillingError,
    refetch: refetchBilling,
  } = useBilling(shouldFetchStripeBilling(status, 'web'))

  const [showPitch, setShowPitch] = useAccountScopedState(false)
  const [portalState, setPortalState] = useAccountScopedState<SubscriptionPortalState>('idle')

  const model = resolveSubscriptionScreen({
    status,
    isStatusLoading,
    isStatusError: isStatusError || hasReturnError,
    isBillingLoading,
    isBillingError,
    billingStatus: billing?.status,
    cancelAtPeriodEnd: billing?.cancelAtPeriodEnd,
    isOnline,
    portalState,
  })
  const screenState = heldAccountId === null ? 'loading' : model.state
  const { lapsedNoticeStatus, titleKey } = resolveUpgradeHeader(status, model, showPitch, heldAccountId !== null)
  useDocumentTitle(t(titleKey ?? 'upgrade.pitchTitle'))

  const usagePercent = useMemo(() => {
    if (!status || status.aiMessagesLimit === 0) return 0
    return Math.min(100, Math.round((status.aiMessagesUsed / status.aiMessagesLimit) * 100))
  }, [status])

  useEffect(() => {
    const refreshAfterPortal = () => {
      const portalOwner = globalThis.sessionStorage.getItem(PORTAL_RETURN_KEY)
      if (portalOwner === null || heldAccountId === null) return
      const portalAccount = getAccountGeneration()
      globalThis.sessionStorage.removeItem(PORTAL_RETURN_KEY)
      if (portalOwner !== heldAccountId) return
      setPortalState('idle')
      void Promise.all([refetchStatus(), refetchBilling()]).then(() => {
        if (getAccountGeneration() === portalAccount) showSuccess(t('upgrade.billing.portalReturned'))
      })
    }
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refreshAfterPortal()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshAfterPortal()
    }
    globalThis.addEventListener('pageshow', handlePageShow)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    if (portalState !== 'opening') refreshAfterPortal()
    return () => {
      globalThis.removeEventListener('pageshow', handlePageShow)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [heldAccountId, portalState, refetchBilling, refetchStatus, setPortalState, showSuccess, t])

  const handleOpenPortal = useCallback(async () => {
    const intendedAccountId = getHeldAccountId()
    if (!isOnline || intendedAccountId === null) return
    const accountGeneration = getAccountGeneration()

    setPortalState('opening')
    try {
      if (provider === 'app_store') return
      if (provider === 'play') {
        const packageName = process.env.NEXT_PUBLIC_PLAY_PACKAGE_NAME
        if (!packageName) throw new Error('Missing NEXT_PUBLIC_PLAY_PACKAGE_NAME')
        globalThis.sessionStorage.setItem(PORTAL_RETURN_KEY, intendedAccountId)
        globalThis.location.href = playManageSubscriptionUrl(packageName)
        return
      }
      const data = await openCustomerPortal(intendedAccountId)
      if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) {
        setPortalState('idle')
        showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
        return
      }
      globalThis.sessionStorage.setItem(PORTAL_RETURN_KEY, intendedAccountId)
    globalThis.location.href = data.url
    } catch (error) {
      if (getAccountGeneration() !== accountGeneration) return
      if (reportsAccountChanged(error)) {
        setPortalState('idle')
        showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
        return
      }
      setPortalState('failed')
    }
  }, [isOnline, setPortalState, showPersistentError, provider, t])

  const retryLoad = () => {
    if (hasReturnError) { retryReturn(); return }
    void Promise.all([refetchStatus(), refetchBilling(), refetchPlans()])
  }

  const top = <TopBar onBack={() => goBackOrFallback(fallbackRoute)} backLabel={backLabel} />
  const manage = () => void handleOpenPortal()
  const stayFree = () => goBackOrFallback(fallbackRoute)

  let content
  if (screenState === 'loading') {
    content = status ? <PageSkeleton shape="plans" label={t('common.loading')} top={top} /> : <PlansWait top={top} ways={<StayFreeLink href={fallbackRoute} disabled={false} onStayFree={stayFree} t={t} />} t={t} />
  } else if (screenState === 'load-failed') {
    content = (
      <MomentScreen announce="alert" top={top} title={splitTitle(t('upgrade.billing.error'))} line={t('upgrade.billing.errorNext')} scene={{ act: 'tumble', options: { target: 'sky' } }}
        ways={<RetryWay label={t('upgrade.billing.retry')} loading={isSettling} onRetry={retryLoad} />} />
    )
  } else if (lapsedNoticeStatus) {
    content = <SubscriptionNotice top={top} status={lapsedNoticeStatus} locale={locale} onResubscribe={() => setShowPitch(true)} onStayFree={stayFree} t={t} />
  } else if (model.content === 'pitch') {
    content = (
      <PlansScreen
        top={top}
        profile={status}
        plans={plans}
        isLoadingPlans={isLoadingPlans}
        isPlansError={isPlansError}
        isOnline={isOnline}
        dateHint={getProfileTrialEndHint(status, locale, t)}
        trialDaysLeft={trialDaysLeft}
        checkoutLoading={settlingCheckout(isSettling, checkoutLoading)}
        checkoutError={checkoutError}
        discountedAmount={discountedAmount}
        onCheckout={(interval) => void handleCheckout(interval)}
        stayFreeHref={fallbackRoute}
        onStayFree={stayFree}
        onRetryPlans={() => void refetchPlans()}
        t={t}
      />
    )
  } else {
    const provider = BILLING_PROVIDER[model.content] ?? 'stripe'
    content = <BillingScreen top={top} provider={provider} state={model.state} status={status} billing={provider === 'stripe' ? billing : null} locale={locale} usagePercent={usagePercent} onManage={manage} onDone={stayFree} t={t} />
  }

  return (
    <div data-upgrade-screen="" data-state={screenState} aria-busy={screenState === 'loading'} className="flex flex-1 flex-col">
      {content}
      <PurchaseResult purchaseConfirmed={purchaseConfirmed} status={settledStatus(screenState, status)} billing={billing}
        accountId={heldAccountId} from={from} timeZone={accountProfile?.timeZone} knownOrigin={purchaseOrigin} />
    </div>
  )
}
