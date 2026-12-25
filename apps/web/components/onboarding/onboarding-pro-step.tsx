'use client'

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { getDateTimeFormat, buildAccountScopedStorageKey, TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { MomentScreen } from '@/components/kit/screens'
import { ErrorText } from '@/components/kit/words'
import { ErrorState } from '@/components/ui/error-state'
import { PillButton } from '@/components/ui/pill-button'
import { PlansScreen } from '@/components/upgrade/plans-screen'
import { useOnboardingPlan } from '@/hooks/use-onboarding-plan'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { useStripeCheckout } from '@/hooks/use-stripe-checkout'
import { useOffline } from '@/hooks/use-offline'
import { getHeldAccountId } from '@/stores/auth-store'
import { getAccountGeneration } from '@/lib/session-epoch'
import { RetryWay, Ways } from '@/components/kit/ways'

export interface OnboardingProExit { exit: (destination?: string) => void }

export function OnboardingProStep({ onFinish, onLeave, ref }: Readonly<{ onFinish: (destination?: string) => Promise<void>; onLeave?: () => void; ref?: Ref<OnboardingProExit> }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { plan, profile, retry } = useOnboardingPlan()
  const { isOnline } = useOffline()
  const plans = useSubscriptionPlans({ enabled: plan === 'Free' })
  const [finishing, setFinishing] = useState(false)
  const [finishFailed, setFinishFailed] = useState(false)
  const finishPending = useRef(false)
  const paidExitStarted = useRef(false)
  const { checkout, checkoutLoading, checkoutError } = useStripeCheckout(() => finish())

  async function finish(destination?: string) {
    if (finishPending.current) return
    finishPending.current = true
    setFinishing(true)
    setFinishFailed(false)
    const accountId = getHeldAccountId()
    const generation = getAccountGeneration()
    try {
      if (plan === 'Free' && accountId !== null) localStorage.setItem(buildAccountScopedStorageKey(TRIAL_EXPIRED_SEEN_KEY, accountId), '1')
      if (getAccountGeneration() === generation) await onFinish(destination)
    } catch {
      setFinishFailed(true)
      throw new Error('Onboarding completion failed')
    } finally {
      finishPending.current = false
      setFinishing(false)
    }
  }
  function exit(destination?: string) {
    if (finishing || (checkoutLoading !== null && plan === 'Free')) return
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

  if (plan === 'Pro' && finishFailed) return <SaveFailed onRetry={() => exit()} onLeave={onLeave} t={t} />
  if (plan === 'loading' || plan === 'Pro' || plan === null) return <PlanReadState failed={plan === null} waiting={plan === 'loading'} onRetry={retry} onExit={() => exit()} t={t} />
  if (plan === 'Trial') return <TrialMoment profile={profile} locale={locale} finishing={finishing} failed={finishFailed} onExit={() => exit()} t={t} />
  return (
    <div data-onboarding-step="paywall" className="flex h-dvh min-h-0 flex-col">
      <PlansScreen top={null} profile={profile ?? null} plans={plans.plans} isLoadingPlans={plans.isLoading} isPlansError={plans.isError} isOnline={isOnline} trialDaysLeft={null} checkoutLoading={checkoutLoading ?? (finishing ? 'yearly' : null)} checkoutError={checkoutError} discountedAmount={plans.discountedAmount} onCheckout={(interval) => void checkout(interval)} stayFreeHref="/" onStayFree={() => exit()} onRetryPlans={() => void plans.refetch()} t={t} />
      {finishFailed ? <div className="px-6 py-4"><ErrorText>{t('onboarding.flow.completionFailed')}</ErrorText></div> : null}
    </div>
  )
}

type Translate = ReturnType<typeof useTranslations>

function TrialMoment({ profile, locale, finishing, failed, onExit, t }: Readonly<{ profile: ReturnType<typeof useOnboardingPlan>['profile']; locale: string; finishing: boolean; failed: boolean; onExit: () => void; t: Translate }>) {
  const date = profile?.trialEndsAt ? t('upgrade.billing.plan.trialHint', { date: getDateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(profile.trialEndsAt)) }) : null
  return (
    <div data-onboarding-step="trial" className="flex h-dvh min-h-0 flex-col">
      <MomentScreen paper="moment" max={46} title={t('onboarding.flow.trial.title')} line={<>{t('onboarding.flow.trial.body')}{date ? <> {date}</> : null}</>}
        scene={{ act: 'present', options: { target: 'sky' } }}
        // eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this label for the one way on.
        ways={<PillButton loading={finishing} onClick={onExit}>{t('onboarding.flow.done.seeDay')}</PillButton>}>
        {failed ? <ErrorText>{t('onboarding.flow.completionFailed')}</ErrorText> : null}
      </MomentScreen>
    </div>
  )
}

function SaveFailed({ onRetry, onLeave, t }: Readonly<{ onRetry: () => void; onLeave?: () => void; t: Translate }>) {
  // eslint-disable-next-line local/max-button-words -- The granted onboarding drawing uses this label for the one way on.
  const leave = onLeave ? <Ways><PillButton variant="ghost" onClick={onLeave}>{t('onboarding.flow.done.seeDay')}</PillButton></Ways> : null
  return <section className="flex flex-col gap-6"><ErrorState message={t('onboarding.flow.completionFailed')} action={<RetryWay label={t('upgrade.billing.retry')} onRetry={onRetry} />} />{leave}</section>
}

function PlanReadState({ failed, waiting, onRetry, onExit, t }: Readonly<{ failed: boolean; waiting: boolean; onRetry: () => void; onExit: () => void; t: Translate }>) {
  const stayFree = waiting || failed ? <Ways><PillButton variant="ghost" onClick={onExit}>{t('upgrade.convert.stayFree')}</PillButton></Ways> : null
  if (!failed) return <><PageSkeleton shape="plans" label={t('common.loading')} />{stayFree}</>
  const retry = <RetryWay label={t('upgrade.billing.retry')} onRetry={onRetry} />
  return <section className="flex flex-col gap-6"><ErrorState message={t('upgrade.orbitLine.billingError')} action={retry} />{stayFree}</section>
}
