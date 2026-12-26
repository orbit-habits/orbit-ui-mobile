'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { StyleSheet, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTranslation } from 'react-i18next'
import { getDateTimeFormat, buildAccountScopedStorageKey, TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { MomentScreen } from '@/components/kit/screens'
import { ErrorText } from '@/components/kit/words'
import { ErrorState } from '@/components/ui/error-state'
import { PillButton } from '@/components/ui/pill-button'
import { PlansScreen } from '@/components/upgrade/plans-screen'
import type { SubscriptionInterval } from '@/components/upgrade/types'
import { useOnboardingPlan } from '@/hooks/use-onboarding-plan'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { useStoreBilling } from '@/hooks/store-billing-provider'
import { useOffline } from '@/hooks/use-offline'
import { useAppToast } from '@/hooks/use-app-toast'
import { getAccountId } from '@/lib/account-scope'
import { getAccountGeneration } from '@/lib/session-epoch'
import { RetryWay, Ways } from '@/components/kit/ways'

export interface OnboardingProExit { exit: (destination?: string) => void }

function useStepFinish(plan: ReturnType<typeof useOnboardingPlan>['plan'], onFinish: (destination?: string) => Promise<void>) {
  const [finishing, setFinishing] = useState(false)
  const [finishFailed, setFinishFailed] = useState(false)
  const finishPending = useRef(false)

  async function finish(destination?: string) {
    if (finishPending.current) return
    finishPending.current = true
    setFinishing(true)
    setFinishFailed(false)
    const accountId = getAccountId()
    const generation = getAccountGeneration()
    try {
      if (plan === 'Free' && accountId !== null) await AsyncStorage.setItem(buildAccountScopedStorageKey(TRIAL_EXPIRED_SEEN_KEY, accountId), '1')
      if (getAccountGeneration() === generation) await onFinish(destination)
    } catch {
      setFinishFailed(true)
      throw new Error('Onboarding completion failed')
    } finally {
      finishPending.current = false
      setFinishing(false)
    }
  }
  return { finish, finishing, finishFailed }
}

export function OnboardingProStep({ onFinish, onLeave, ref }: Readonly<{ onFinish: (destination?: string) => Promise<void>; onLeave?: () => void; ref?: Ref<OnboardingProExit> }>) {
  const { t, i18n } = useTranslation()
  const { plan, profile, retry } = useOnboardingPlan()
  const { isOnline } = useOffline()
  const { showSuccess } = useAppToast()
  const plans = useSubscriptionPlans({ enabled: plan === 'Free' })
  const { finish, finishing, finishFailed } = useStepFinish(plan, onFinish)
  const paidExitStarted = useRef(false)
  const [selectedInterval, setSelectedInterval] = useState<SubscriptionInterval>('yearly')
  const [checkoutInterval, setCheckoutInterval] = useState<SubscriptionInterval | null>(null)
  const billing = useStoreBilling({ preferReferralOffer: !!plans.plans?.couponPercentOff, onPurchased: async () => { const generation = getAccountGeneration(); await finish(); if (getAccountGeneration() === generation) showSuccess(t('upgrade.purchaseSuccess')) } })
  const checkoutLoading = billing.isProcessing ? checkoutInterval ?? selectedInterval : null

  function exit(destination?: string) {
    if (finishing || (billing.isProcessing && plan === 'Free')) return
    void finish(destination).catch(() => {
      // WHY: finish shows the completion error on this step before it throws it again: https://github.com/thomasluizon/orbit-tickets/issues/2704
    })
  }
  useImperativeHandle(ref, () => ({ exit }))
  useEffect(() => {
    if (plan !== 'Pro' || paidExitStarted.current) return
    paidExitStarted.current = true
    void finish().catch(() => {
      // WHY: finish shows the completion error on this step before it throws it again: https://github.com/thomasluizon/orbit-tickets/issues/2704
    })
  })
  async function checkout(interval: SubscriptionInterval) {
    if (!isOnline || billing.isProcessing || billing.isRestoring || finishing) return
    setCheckoutInterval(interval)
    billing.clearError()
    const started = await billing.purchase(interval)
    if (!started) setCheckoutInterval(null)
  }

  if (plan === 'Pro' && finishFailed) return <SaveFailed onRetry={() => exit()} onLeave={onLeave} t={t} />
  if (plan === 'loading' || plan === 'Pro' || plan === null) return <PlanReadState failed={plan === null} waiting={plan === 'loading'} onRetry={retry} onExit={() => exit()} t={t} />
  if (plan === 'Trial') return <TrialMoment trialEndsAt={profile?.trialEndsAt} language={i18n.language} finishing={finishing} failed={finishFailed} onExit={() => exit()} t={t} />
  return (
    <View testID="onboarding-step-paywall" style={styles.moment}>
      <PlansScreen top={null} profile={profile ?? null} plans={plans.plans} isLoadingPlans={plans.isLoading} isPlansError={plans.isError} isLoadingProducts={billing.isLoadingProducts} isProductsError={billing.isProductsError} isOnline={isOnline}
        monthlyOffer={billing.monthlyOffer} yearlyOffer={billing.yearlyOffer} trialDaysLeft={null} selectedInterval={selectedInterval} onSelectInterval={setSelectedInterval}
        checkoutLoading={checkoutLoading ?? (finishing ? 'yearly' : null)} checkoutDisabled={!isOnline || billing.isRestoring} checkoutError={billing.errorKey ? t(billing.errorKey) : ''}
        isRestoring={billing.isRestoring} onCheckout={(interval) => { void checkout(interval) }} onRestore={() => void billing.restorePurchases()} onStayFree={() => exit()}
        onRetryPlans={() => { if (isOnline) { billing.retryProducts(); void plans.refetch() } }} t={t} />
      {finishFailed ? <View style={styles.failure}><ErrorText>{t('onboarding.flow.completionFailed')}</ErrorText></View> : null}
    </View>
  )
}

type Translate = (key: string, values?: Record<string, unknown>) => string

function TrialMoment({ trialEndsAt, language, finishing, failed, onExit, t }: Readonly<{ trialEndsAt: string | null | undefined; language: string; finishing: boolean; failed: boolean; onExit: () => void; t: Translate }>) {
  const date = trialEndsAt ? t('upgrade.billing.plan.trialHint', { date: getDateTimeFormat(language, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(trialEndsAt)) }) : null
  return (
    <View testID="onboarding-step-trial" style={styles.moment}>
      <MomentScreen paper="moment" max={46} title={t('onboarding.flow.trial.title')} line={date ? `${t('onboarding.flow.trial.body')} ${date}` : t('onboarding.flow.trial.body')}
        scene={{ act: 'present', options: { target: 'sky' } }}
        // eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this label for the one way on.
        ways={<PillButton loading={finishing} onClick={onExit}>{t('onboarding.flow.done.seeDay')}</PillButton>}>
        {failed ? <ErrorText>{t('onboarding.flow.completionFailed')}</ErrorText> : null}
      </MomentScreen>
    </View>
  )
}

function SaveFailed({ onRetry, onLeave, t }: Readonly<{ onRetry: () => void; onLeave?: () => void; t: Translate }>) {
  // eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this label for the one way on.
  const leave = onLeave ? <Ways><PillButton variant="ghost" onClick={onLeave}>{t('onboarding.flow.done.seeDay')}</PillButton></Ways> : null
  return <View style={styles.stack}><ErrorState message={t('onboarding.flow.completionFailed')} action={<RetryWay label={t('upgrade.billing.retry')} onRetry={onRetry} />} />{leave}</View>
}

function PlanReadState({ failed, waiting, onRetry, onExit, t }: Readonly<{ failed: boolean; waiting: boolean; onRetry: () => void; onExit: () => void; t: Translate }>) {
  const stayFree = waiting || failed ? <Ways><PillButton variant="ghost" onClick={onExit}>{t('upgrade.convert.stayFree')}</PillButton></Ways> : null
  if (!failed) return <><PageSkeleton shape="plans" label={t('common.loading')} />{stayFree}</>
  const retry = <RetryWay label={t('upgrade.billing.retry')} onRetry={onRetry} />
  return <View style={styles.stack}><ErrorState message={t('upgrade.orbitLine.billingError')} action={retry} />{stayFree}</View>
}

const styles = StyleSheet.create({
  stack: { gap: 24 },
  moment: { flex: 1 },
  failure: { paddingHorizontal: 24, paddingVertical: 16 },
})
