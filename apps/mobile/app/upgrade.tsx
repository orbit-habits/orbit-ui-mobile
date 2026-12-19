import { useProfile } from '@/hooks/use-profile'
import { ShellContent } from '@/components/shell/shell-content'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { SPACING, SHELL_CONTENT_MAX_WIDTH } from '@orbit/shared/theme'
import { useContentFrameStyle } from '@/hooks/use-content-frame-style'
import { getProfileTrialEndHint } from '@orbit/shared/utils/profile-navigation'
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { showManageSubscriptionsIOS } from 'expo-iap'
import { useTranslation } from 'react-i18next'
import { SafeAreaView } from 'react-native-safe-area-context'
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
import { createTokensV2 } from '@/lib/theme'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { useAppTheme } from '@/lib/use-app-theme'
import { useOffline } from '@/hooks/use-offline'
import { ErrorState } from '@/components/ui/error-state'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { Skeleton } from '@/components/ui/skeleton'

import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { getUpgradeFallbackRoute } from '@/lib/upgrade-route'
import { PageHeader } from '@/components/ui/page-header'
import { BillingDashboard } from '@/components/upgrade/billing-dashboard'
import { PlayBillingDashboard } from '@/components/upgrade/play-billing-dashboard'
import { GuidedPlanFooter, GuidedPricingSection, usePinnedPlanPrimary, type GuidedPricingSectionProps } from '@/components/upgrade/guided-pricing-section'
import { PricingSection } from '@/components/upgrade/pricing-section'
import { PurchaseResult } from '@/components/upgrade/purchase-result'
import { SubscriptionNotice } from '@/components/upgrade/subscription-notice'
import type { SubscriptionInterval, UpgradeTextFn } from '@/components/upgrade/types'
import { useAppToast } from '@/hooks/use-app-toast'
import { useFlag } from '@/hooks/use-flag'

function UpgradeLoadFailed({ guided, onRetry, t }: Readonly<{ guided: boolean; onRetry: () => void; t: UpgradeTextFn }>) {
  const mascotSize = useStateMascotSize()
  const retry = <IconButton label={t('upgrade.billing.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>
  if (!guided) return <View style={styles.padBlock}><ErrorState fullSurface message={t('upgrade.billing.error')} action={retry} /></View>
  return (
    <View testID="upgrade-load-failed" style={[styles.padBlock, styles.centred]}>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><OrbitMascot size={mascotSize} state="parado" /></View>
      <ErrorState message={t('upgrade.orbitLine.billingError')} action={retry} />
    </View>
  )
}

function UpgradeContent({
  state,
  content,
  billingContent,
  pitchContent,
  onRetry,
  guided,
  t,
}: Readonly<{
  guided: boolean
  state: SubscriptionScreenState
  content: SubscriptionScreenContent
  billingContent: ReactNode
  pitchContent: ReactNode
  onRetry: () => void
  t: UpgradeTextFn
}>) {
  let body = pitchContent
  if (state === 'loading') {
    body = (
      <View style={styles.padBlock}>
        <Skeleton variant="settings" label={t('common.loading')} />
        <Skeleton variant="settings" label={t('common.loading')} />
        <Skeleton variant="settings" label={t('common.loading')} />
      </View>
    )
  } else if (state === 'load-failed') {
    body = <UpgradeLoadFailed guided={guided} onRetry={onRetry} t={t} />
  } else {
    body = content === 'pitch' ? pitchContent : billingContent
  }

  return (
    <>
      {state === 'offline' && content === 'pitch' && !guided ? <View style={styles.padBlock}><ErrorState message={t('upgrade.billing.offline')} /></View> : null}
      {body}
    </>
  )
}

function UpgradePitchSection({ guided, usage, primaryInFooter, monthlyDisplayPrice, yearlyDisplayPrice, inset, ...props }: ComponentProps<typeof PricingSection> & Pick<GuidedPricingSectionProps, 'usage' | 'primaryInFooter'> & { guided: boolean }) {
  return guided
    ? <GuidedPricingSection {...props} usage={usage} primaryInFooter={primaryInFooter} />
    : <PricingSection {...props} inset={inset} monthlyDisplayPrice={monthlyDisplayPrice} yearlyDisplayPrice={yearlyDisplayPrice} />
}

function settledStatus(state: SubscriptionScreenState, status: SubscriptionStatus | null): SubscriptionStatus | null {
  return state === 'loading' || state === 'load-failed' ? null : status
}

function headerTitleIsHeading(guided: boolean, contentCap: 560 | 620): boolean {
  return !guided || contentCap !== 620
}

function upgradeContentCap(state: SubscriptionScreenState, content: SubscriptionScreenContent, hasLapsedNotice: boolean): 560 | 620 {
  const isPitch = state !== 'loading' && state !== 'load-failed' && !hasLapsedNotice && content === 'pitch'
  return isPitch ? 620 : 560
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

export default function UpgradeScreen() {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const clearance = useShellScrollerClearance()
  const { from } = useLocalSearchParams<{ from?: string | string[] }>()
  const goBackOrFallback = useGoBackOrFallback()
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const { isOnline } = useOffline()
  const { showSuccess } = useAppToast()
  const guided = useFlag('orbit_guided_flows')
  const pinnedPrimary = usePinnedPlanPrimary()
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
    onPurchased: () => { if (guided) setPurchaseConfirmed(true); else showSuccess(t('upgrade.purchaseSuccess')) },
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
  const [portalState, setPortalState] = useState<SubscriptionPortalState>('idle')
  const returningFromBillingRef = useRef(false)
  const [prevProcessing, setPrevProcessing] = useState(false)
  const fallbackRoute = getUpgradeFallbackRoute(from, '/profile')
  const backLabel = useBackLabel(typeof fallbackRoute === 'string' ? fallbackRoute : fallbackRoute.pathname)

  if (prevProcessing !== playBilling.isProcessing) {
    setPrevProcessing(playBilling.isProcessing)
    if (!playBilling.isProcessing) setCheckoutLoading(null)
  }

  const checkoutError = playBilling.errorKey ? t(playBilling.errorKey) : ''

  const usagePercent = useMemo(() => {
    if (!status || status.aiMessagesLimit === 0) return 0
    return Math.min(100, Math.round((status.aiMessagesUsed / status.aiMessagesLimit) * 100))
  }, [status])

  const usageProfile = status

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
  const { lapsedNoticeStatus, titleKey } = resolveUpgradeHeader(status, model, showPitch)
  const contentCap = upgradeContentCap(model.state, model.content, Boolean(lapsedNoticeStatus))
  const contentFrameStyle = useContentFrameStyle(contentCap)
  const resultOrigin = getUpgradeFallbackRoute(from, '/(tabs)')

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

  function handleCheckout(interval: SubscriptionInterval) {
    if (!isOnline || playBilling.isProcessing || playBilling.isRestoring) return
    playBilling.clearError()
    setCheckoutLoading(interval)
    void playBilling.purchase(interval).then((started) => { if (started === false) setCheckoutLoading(null) })
  }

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

  const billingDashboard = usesNativeBillingDashboard(model.content, isApple) ? (
    <PlayBillingDashboard
      status={status}
      provider={provider}
      displayPrice={nativePlanPrice(status, playBilling.monthlyOffer?.displayPrice, playBilling.yearlyOffer?.displayPrice)}
      locale={locale}
      usagePercent={usagePercent}
      usageProfile={usageProfile}
      portalState={portalState}
      isOnline={isOnline}
      onManagePlay={handleManageNativeStore}
      t={t}
      tokens={tokens}
    />
  ) : (
    <BillingDashboard
      state={model.state}
      data={billing}
      isOnline={isOnline}
      locale={locale}
      usagePercent={usagePercent}
      usageProfile={usageProfile}
      status={status}
      onPortal={() => void handlePortal()}
      onRetryPortal={() => void handlePortal()}
      t={t}
      tokens={tokens}
    />
  )

  const planPrimary = {
    plans,
    isLoadingPlans,
    isPlansError,
    isLoadingProducts: playBilling.isLoadingProducts,
    isProductsError: playBilling.isProductsError,
    isOnline,
    monthlyOffer: playBilling.monthlyOffer,
    yearlyOffer: playBilling.yearlyOffer,
    selectedInterval,
    checkoutLoading,
    checkoutDisabled: !isOnline || playBilling.isProcessing || playBilling.isRestoring,
    onCheckout: handleCheckout,
    t,
  }
  const footerPrimary = guided && pinnedPrimary && !lapsedNoticeStatus && model.content === 'pitch' && model.state !== 'loading' && model.state !== 'load-failed'

  const pitchContent = lapsedNoticeStatus ? (
    <SubscriptionNotice status={lapsedNoticeStatus} locale={locale} onResubscribe={() => setShowPitch(true)} t={t} tokens={tokens} />
  ) : (
    <View style={{ gap: 24 }}>
      <UpgradePitchSection
        {...planPrimary}
        guided={guided}
        primaryInFooter={footerPrimary}
        usage={status}
        inset={false}
        focusOnMount={showPitch}
        profile={status}
        dateHint={getProfileTrialEndHint(status, locale, t)}
        trialDaysLeft={trialDaysLeft}
        onSelectInterval={setSelectedInterval}
        onStayFree={() => goBackOrFallback(fallbackRoute)}
        monthlyDisplayPrice={playBilling.monthlyOffer?.displayPrice}
        yearlyDisplayPrice={playBilling.yearlyOffer?.displayPrice}
        checkoutError={checkoutError}
        isRestoring={playBilling.isRestoring}
        onRestore={() => { if (isOnline) void playBilling.restorePurchases() }}
        onRetryPlans={() => { if (isOnline) { playBilling.retryProducts(); refetchPlans().catch(() => {
          // WHY: refetch keeps a failure in the query state, and this screen shows that state: https://tanstack.com/query/latest/docs/framework/react/reference/useQuery
        }) } }}
        t={t}
        tokens={tokens}
      />
    </View>
  )

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: tokens.bg }]}
      edges={['top', 'bottom']}
    >
      <PageHeader
        onBack={() => goBackOrFallback(fallbackRoute)}
        title={titleKey ? t(titleKey) : ''}
        titleHeading={headerTitleIsHeading(guided, contentCap)}
        backLabel={backLabel}
      />

      <ShellContent style={{ flex: 1 }}><ScrollView
        style={styles.container}
        contentContainerStyle={[styles.scrollContent, clearance > 0 ? { paddingBottom: clearance } : undefined]}
        showsVerticalScrollIndicator={false}
      >
        <View style={contentFrameStyle}>
          <UpgradeContent
            state={model.state}
            content={model.content}
            billingContent={billingDashboard}
            pitchContent={pitchContent}
            onRetry={() => { void Promise.all([refetchStatus(), refetchBilling(), refetchPlans()]) }}
            guided={guided}
            t={t}
          />
        </View>
      </ScrollView></ShellContent>
      {footerPrimary ? <ShellContent><View style={contentFrameStyle}><GuidedPlanFooter {...planPrimary} checkoutError={checkoutError} tokens={tokens} /></View></ShellContent> : null}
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
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, alignSelf: 'center', width: '100%', maxWidth: SHELL_CONTENT_MAX_WIDTH },
  container: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingTop: SPACING.s16,
    paddingBottom: SPACING.s32,
  },
  padBlock: {
    paddingVertical: SPACING.s16,
    gap: 8,
    alignItems: 'stretch',
  },
  centred: { alignItems: 'center' },
})
