'use client'

import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { buildAccountScopedStorageKey, getTrialDaysLeft, TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import { ErrorState } from '@/components/ui/error-state'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { Skeleton } from '@/components/ui/skeleton'
import { GuidedPricingSection, PINNED_FOOTER_CLASS } from '@/components/upgrade/guided-pricing-section'
import { PricingSection } from '@/components/upgrade/pricing-section'
import { ProPitch } from '@/components/upgrade/pro-pitch'
import { useFlag } from '@/hooks/use-flag'
import { useOnboardingPlan } from '@/hooks/use-onboarding-plan'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { useStripeCheckout } from '@/hooks/use-stripe-checkout'
import { useOffline } from '@/hooks/use-offline'
import { getHeldAccountId } from '@/stores/auth-store'
import { getAccountGeneration } from '@/lib/session-epoch'

export interface OnboardingProExit { exit: (destination?: string) => void }

export function OnboardingProStep({ onFinish, ref }: Readonly<{ onFinish: (destination?: string) => Promise<void>; ref?: Ref<OnboardingProExit> }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { plan, profile, retry } = useOnboardingPlan()
  const { isOnline } = useOffline()
  const guided = useFlag('orbit_guided_flows')
  const plans = useSubscriptionPlans({ enabled: plan === 'Free', handlesError: true })
  const [finishing, setFinishing] = useState(false)
  const [finishFailed, setFinishFailed] = useState(false)
  const finishPending = useRef(false)
  const paidExitStarted = useRef(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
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
    headingRef.current?.focus()
  }, [plan])
  useEffect(() => {
    if (plan !== 'Pro' || paidExitStarted.current) return
    paidExitStarted.current = true
    void finish().catch(() => {
      // WHY: finish shows the completion error on this step before it throws it again: https://github.com/thomasluizon/orbit-tickets/issues/2704
    })
  })

  const title = guided
    ? <h1 id="onboarding-title" ref={headingRef} tabIndex={-1} className="orbit-flow-question text-balance text-center font-display text-[28px] leading-[1.18] text-[var(--fg-1)] lg:text-[34px] lg:leading-[1.15]">{t('upgrade.question')}</h1>
    : <h1 id="onboarding-title" ref={headingRef} tabIndex={-1} translate="no" className="text-[length:var(--fs-lg)] font-medium text-pretty">{t('upgrade.pitchTitle')}</h1>
  let content
  if (plan === 'loading' || plan === 'Pro' || plan === null) content = <PlanReadState guided={guided} failed={plan === null} title={title} onRetry={retry} t={t} />
  else if (plan === 'Trial') content = <section data-onboarding-step="trial" className="flex flex-col gap-8"><GuidedOrbit guided={guided} /><ProPitch focusOnMount headingId="onboarding-title" profile={profile ?? null} trialDaysLeft={getTrialDaysLeft(profile)} titleKey="onboarding.flow.trial.title" bodyKey="onboarding.flow.trial.body" dateHint={profile?.trialEndsAt ? t('upgrade.billing.plan.trialHint', { date: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(profile.trialEndsAt)) }) : undefined} t={t} /></section>
  else if (guided) content = <section data-onboarding-step="paywall" className="flex flex-col gap-6"><GuidedPricingSection headingId="onboarding-title" focusOnMount profile={null} usage={profile ?? null} plans={plans.plans} isLoadingPlans={plans.isLoading} isPlansError={plans.isError} isOnline={isOnline} trialDaysLeft={null} checkoutLoading={checkoutLoading ?? (finishing ? 'yearly' : null)} checkoutError={checkoutError} discountedAmount={plans.discountedAmount} onCheckout={(interval) => void checkout(interval)} stayFreeHref="/" onStayFree={() => exit()} onRetryPlans={() => void plans.refetch()} t={t} /></section>
  else content = <section data-onboarding-step="paywall" className="flex flex-col gap-6">{title}{!isOnline ? <ErrorState message={t('upgrade.billing.offline')} /> : null}<PricingSection profile={null} plans={plans.plans} isLoadingPlans={plans.isLoading} isPlansError={plans.isError} isOnline={isOnline} trialDaysLeft={null} checkoutLoading={checkoutLoading ?? (finishing ? 'yearly' : null)} checkoutError={checkoutError} discountedAmount={plans.discountedAmount} onCheckout={(interval) => void checkout(interval)} stayFreeHref="/" onStayFree={() => exit()} onRetryPlans={() => void plans.refetch()} t={t} /></section>
  if (plan === 'Free') return <div className="w-full py-8">{content}<FinishFailure failed={finishFailed} t={t} /></div>
  return <div className="w-full pt-8">{content}<ExitFooter primary={plan === 'Trial'} finishing={finishing} failed={finishFailed} onExit={() => exit()} t={t} /></div>
}

function FinishFailure({ failed, t }: Readonly<{ failed: boolean; t: ReturnType<typeof useTranslations> }>) {
  return <p role="alert" className="text-center text-sm text-[var(--fg-2)]">{failed ? t('onboarding.flow.completionFailed') : ''}</p>
}

function ExitFooter({ primary, finishing, failed, onExit, t }: Readonly<{ primary: boolean; finishing: boolean; failed: boolean; onExit: () => void; t: ReturnType<typeof useTranslations> }>) {
  return <div data-onboarding-exit="" className={PINNED_FOOTER_CLASS}><FinishFailure failed={failed} t={t} /><PillButton variant={primary ? 'primary' : 'ghost'} loading={finishing} onClick={onExit}>{t('onboarding.flow.done.seeDay')}</PillButton></div>
}

function PlanReadState({ guided, failed, title, onRetry, t }: Readonly<{
  guided: boolean
  failed: boolean
  title: ReactNode
  onRetry: () => void
  t: ReturnType<typeof useTranslations>
}>) {
  const heading = guided ? <><GuidedOrbit guided />{title}</> : title
  if (!failed) return <section aria-busy aria-label={t('common.loading')} className="flex flex-col gap-6">{heading}<ProSkeleton /></section>
  const retry = <IconButton label={t('upgrade.billing.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
  return <section className="flex flex-col gap-6">{heading}<ErrorState message={t(guided ? 'upgrade.orbitLine.billingError' : 'upgrade.billing.error')} action={retry} /></section>
}

function GuidedOrbit({ guided }: Readonly<{ guided: boolean }>) {
  const mascotSize = useStateMascotSize()
  if (!guided) return null
  return <span data-onboarding-orbit="" aria-hidden="true" className="self-center"><OrbitMascot size={mascotSize} state="parado" /></span>
}

function ProSkeleton() {
  return <div aria-hidden="true" data-pro-skeleton="" className="flex flex-col gap-8">
    <div className="flex flex-col gap-3">{['h-3 w-1/3', 'h-16 w-4/5', 'h-14 w-full'].map((size) => <ProSkeletonBlock key={size} className={size} />)}</div>
    <ProSkeletonBlock className="h-[136px] w-full overflow-hidden rounded-[var(--r-card)]" />
    <div className="flex flex-col gap-3">{[0, 1, 2].map((key) => <ProSkeletonBlock key={key} className="h-16 w-full" />)}</div>
  </div>
}

function ProSkeletonBlock({ className }: Readonly<{ className: string }>) {
  return <div className={className}><Skeleton variant="fill" grouped /></div>
}
