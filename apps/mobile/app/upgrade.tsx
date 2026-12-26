import { useProfile } from '@/hooks/use-profile'
import { getProfileTrialEndHint } from '@orbit/shared/utils/profile-navigation'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Linking, Platform, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { showManageSubscriptionsIOS } from 'expo-iap'
import { useTranslation } from 'react-i18next'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import { API } from '@orbit/shared/api'
import {
  getTrialDaysLeft,
  getSubscriptionBillingProvider,
  shouldFetchStripeBilling,
  playManageSubscriptionUrl,
  resolveSubscriptionScreen,
  resolveUpgradeHeader,
} from '@orbit/shared/utils'
import type {
  SubscriptionPortalState,
  SubscriptionScreenContent,
  SubscriptionScreenState,
} from '@orbit/shared/utils'
import { apiClient } from '@/lib/api-client'
import { useBilling } from '@/hooks/use-billing'
import { useStoreBilling } from '@/hooks/store-billing-provider'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { useSubscriptionStatus } from '@/hooks/use-subscription-status'
import { useOffline } from '@/hooks/use-offline'

import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { getUpgradeFallbackRoute } from '@/lib/upgrade-route'
import { PurchaseResult } from '@/components/upgrade/purchase-result'
import { SubscriptionNotice } from '@/components/upgrade/subscription-notice'
import { BillingScreen } from '@/components/upgrade/billing-screen'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { PlansScreen, PlansWait } from '@/components/upgrade/plans-screen'
import { MomentScreen } from '@/components/kit/screens'
import { RetryWay } from '@/components/kit/ways'
import { TopBar } from '@/components/kit/top-bar'
import { PillButton } from '@/components/ui/pill-button'
import { splitTitle } from '@orbit/shared/utils/split-title'
import type { SubscriptionInterval } from '@/components/upgrade/types'
import { useAppToast } from '@/hooks/use-app-toast'

function settledStatus(state: SubscriptionScreenState, status: SubscriptionStatus | null): SubscriptionStatus | null {
  return state === 'loading' || state === 'load-failed' ? null : status
}

function usesNativeBillingDashboard(content: SubscriptionScreenContent, isApple: boolean): boolean {
  return isApple || content === 'play' || content === 'app_store'
}

function nativePlanPrice(status: SubscriptionStatus | null, monthlyPrice?: string, yearlyPrice?: string): string | undefined {
  if (!status || status.isLifetimePro) return undefined
  const provider = getSubscriptionBillingProvider(status)
  const nativeProvider = Platform.OS === 'ios' ? 'app_store' : 'play'
  if (provider !== nativeProvider) return undefined
  return status.subscriptionInterval === 'yearly' ? yearlyPrice : monthlyPrice
}

function usagePercentOf(status: SubscriptionStatus | null): number {
  if (!status || status.aiMessagesLimit === 0) return 0
  return Math.min(100, Math.round((status.aiMessagesUsed / status.aiMessagesLimit) * 100))
}

const PORTAL_SCREEN_STATE: Partial<Record<SubscriptionPortalState, SubscriptionScreenState>> = { opening: 'portal-opening', failed: 'portal-failed' }

function nativeBillingState(isOnline: boolean, portalState: SubscriptionPortalState, modelState: SubscriptionScreenState): SubscriptionScreenState {
  if (!isOnline) return 'offline'
  return PORTAL_SCREEN_STATE[portalState] ?? modelState
}

function keepFailureInQuery(refetch: Promise<unknown>) {
  refetch.catch(() => {
    // WHY: refetch keeps a failure in the query state, and this screen shows that state: https://tanstack.com/query/latest/docs/framework/react/reference/useQuery
  })
}

interface BillingPortalInput {
  isOnline: boolean
  isApple: boolean
  refetchStatus: () => Promise<unknown>
  refetchBilling: () => Promise<unknown>
  showSuccess: (message: string) => void
  t: (key: string) => string
}

function useBillingPortal({ isOnline, isApple, refetchStatus, refetchBilling, showSuccess, t }: Readonly<BillingPortalInput>) {
  const [portalState, setPortalState] = useState<SubscriptionPortalState>('idle')
  const returningFromBillingRef = useRef(false)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' || !returningFromBillingRef.current) return
      returningFromBillingRef.current = false
      setPortalState('idle')
      void Promise.all([refetchStatus(), refetchBilling()]).then(() => {
        showSuccess(t('upgrade.billing.portalReturned'))
      })
    })
    return () => subscription.remove()
  }, [refetchBilling, refetchStatus, showSuccess, t])

  function handleManagePlay() {
    if (!isOnline) return
    const packageName = Constants.expoConfig?.android?.package
    if (!packageName) {
      setPortalState('failed')
      return
    }
    setPortalState('opening')
    returningFromBillingRef.current = true
    Linking.openURL(playManageSubscriptionUrl(packageName))
      .catch(() => {
        returningFromBillingRef.current = false
        setPortalState('failed')
      })
  }

  async function handleManageApple() {
    if (!isOnline) return
    setPortalState('opening')
    try {
      await showManageSubscriptionsIOS()
      await refetchStatus()
      setPortalState('idle')
    } catch { setPortalState('failed') }
  }

  async function handlePortal() {
    if (!isOnline || isApple) return

    setPortalState('opening')
    try {
      const res = await apiClient<{ url: string }>(API.subscription.portal, {
        method: 'POST',
      })
      returningFromBillingRef.current = true
      await Linking.openURL(res.url)
    } catch {
      returningFromBillingRef.current = false
      setPortalState('failed')
    }
  }

  function handleManageNativeStore() {
    if (isApple) void handleManageApple()
    else handleManagePlay()
  }

  return { portalState, handlePortal, handleManageNativeStore }
}

function UpgradeWait({ known, top, onStayFree }: Readonly<{ known: boolean; top: ReactNode; onStayFree: () => void }>) {
  const { t } = useTranslation()
  if (known) return <PageSkeleton shape="plans" label={t('common.loading')} top={top} />
  return <PlansWait top={top} ways={<PillButton variant="ghost" onClick={onStayFree}>{t('upgrade.convert.stayFree')}</PillButton>} t={t} />
}

export default function UpgradeScreen() {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { from } = useLocalSearchParams<{ from?: string | string[] }>()
  const goBackOrFallback = useGoBackOrFallback()
  const { t, i18n } = useTranslation()
  const { isOnline } = useOffline()
  const { showSuccess } = useAppToast()
  const router = useRouter()
  const [purchaseConfirmed, setPurchaseConfirmed] = useState(false)
  const locale = i18n.language
  const {
    status: subscriptionStatus,
    isLoading: isStatusLoading,
    isError: isStatusError,
    refetch: refetchStatus,
  } = useSubscriptionStatus()

  const { profile: accountProfile } = useProfile({ enabled: subscriptionStatus?.aiMessagesPeriod === 'week' || purchaseConfirmed })
  const status = useMemo(() => subscriptionStatus ? { ...subscriptionStatus, timeZone: accountProfile?.timeZone } : null, [subscriptionStatus, accountProfile?.timeZone])
  const trialDaysLeft = getTrialDaysLeft(status)
  const {
    plans,
    isLoading: isLoadingPlans,
    isError: isPlansError,
    refetch: refetchPlans,
  } = useSubscriptionPlans()
  const playBilling = useStoreBilling({
    preferReferralOffer: !!plans?.couponPercentOff,
    onPurchased: () => setPurchaseConfirmed(true),
  })
  const provider = getSubscriptionBillingProvider(status)
  const isApple = Platform.OS === 'ios'
  const {
    billing,
    isLoading: isBillingLoading,
    isError: isBillingError,
    refetch: refetchBilling,
  } = useBilling(shouldFetchStripeBilling(status, Platform.OS))
  const [selectedInterval, setSelectedInterval] = useState<SubscriptionInterval>('yearly')
  const [checkoutLoading, setCheckoutLoading] = useState<SubscriptionInterval | null>(null)
  const [showPitch, setShowPitch] = useState(false)
  const { portalState, handlePortal, handleManageNativeStore } = useBillingPortal({ isOnline, isApple, refetchStatus, refetchBilling, showSuccess, t })
  const [prevProcessing, setPrevProcessing] = useState(false)
  const fallbackRoute = getUpgradeFallbackRoute(from, '/profile')
  const backLabel = useBackLabel(typeof fallbackRoute === 'string' ? fallbackRoute : fallbackRoute.pathname)

  if (prevProcessing !== playBilling.isProcessing) {
    setPrevProcessing(playBilling.isProcessing)
    if (!playBilling.isProcessing) setCheckoutLoading(null)
  }
  const checkoutBusy = playBilling.isProcessing || playBilling.isRestoring

  const checkoutError = playBilling.errorKey ? t(playBilling.errorKey) : ''

  const usagePercent = usagePercentOf(status)

  const model = resolveSubscriptionScreen({
    status,
    isStatusLoading,
    isStatusError,
    isBillingLoading,
    isBillingError,
    canUseStripeBilling: !isApple,
    billingStatus: billing?.status,
    cancelAtPeriodEnd: billing?.cancelAtPeriodEnd,
    isOnline,
    portalState,
  })
  const { lapsedNoticeStatus } = resolveUpgradeHeader(status, model, showPitch)
  const resultOrigin = getUpgradeFallbackRoute(from, '/(tabs)')

  function handleCheckout(interval: SubscriptionInterval) {
    if (!isOnline || checkoutBusy) return
    playBilling.clearError()
    setCheckoutLoading(interval)
    void playBilling.purchase(interval).then((started) => { if (started === false) setCheckoutLoading(null) })
  }

  const nativeStore = usesNativeBillingDashboard(model.content, isApple)
  const billingState = nativeStore ? nativeBillingState(isOnline, portalState, model.state) : model.state
  const top = <TopBar onBack={() => goBackOrFallback(fallbackRoute)} backLabel={backLabel} />
  const stayFree = () => goBackOrFallback(fallbackRoute)

  let content: ReactNode
  if (model.state === 'loading') {
    content = <UpgradeWait known={Boolean(status)} top={top} onStayFree={stayFree} />
  } else if (model.state === 'load-failed') {
    content = (
      <MomentScreen announce="alert" top={top} title={splitTitle(t('upgrade.orbitLine.billingError'))} line={t('upgrade.billing.errorNext')} scene={{ act: 'tumble', options: { target: 'sky' } }}
        ways={<RetryWay label={t('upgrade.billing.retry')} onRetry={() => { void Promise.all([refetchStatus(), refetchBilling(), refetchPlans()]) }} />} />
    )
  } else if (lapsedNoticeStatus) {
    content = <SubscriptionNotice top={top} status={lapsedNoticeStatus} locale={locale} onResubscribe={() => setShowPitch(true)} onStayFree={stayFree} t={t} />
  } else if (model.content === 'pitch') {
    content = (
      <PlansScreen
        top={top}
        profile={status}
        dateHint={getProfileTrialEndHint(status, locale, t)}
        plans={plans}
        isLoadingPlans={isLoadingPlans}
        isPlansError={isPlansError}
        isLoadingProducts={playBilling.isLoadingProducts}
        isProductsError={playBilling.isProductsError}
        isOnline={isOnline}
        monthlyOffer={playBilling.monthlyOffer}
        yearlyOffer={playBilling.yearlyOffer}
        trialDaysLeft={trialDaysLeft}
        selectedInterval={selectedInterval}
        onSelectInterval={setSelectedInterval}
        checkoutLoading={checkoutLoading}
        checkoutDisabled={!isOnline || checkoutBusy}
        checkoutError={checkoutError}
        isRestoring={playBilling.isRestoring}
        onCheckout={handleCheckout}
        onRestore={() => { if (isOnline) void playBilling.restorePurchases() }}
        onStayFree={stayFree}
        onRetryPlans={() => { if (isOnline) { playBilling.retryProducts(); keepFailureInQuery(refetchPlans()) } }}
        t={t}
      />
    )
  } else {
    content = <BillingScreen top={top} provider={provider ?? 'stripe'} state={billingState} status={status} billing={nativeStore ? null : billing ?? null} locale={locale} usagePercent={usagePercent}
      displayPrice={nativePlanPrice(status, playBilling.monthlyOffer?.displayPrice, playBilling.yearlyOffer?.displayPrice)}
      onManage={nativeStore ? handleManageNativeStore : () => void handlePortal()} onDone={stayFree} t={t} />
  }

  return (
    <View testID="upgrade-screen" style={{ flex: 1 }}>
      {content}
      <PurchaseResult
        purchaseConfirmed={purchaseConfirmed}
        status={settledStatus(model.state, status)}
        billing={billing ?? null}
        timeZone={accountProfile?.timeZone}
        returnsToOrigin={resultOrigin !== '/(tabs)'}
        onOpen={() => {
          setPurchaseConfirmed(false)
          if (resultOrigin === '/(tabs)') router.replace('/(tabs)')
          else goBackOrFallback(resultOrigin)
        }}
        onClose={() => setPurchaseConfirmed(false)}
      />
    </View>
  )
}
