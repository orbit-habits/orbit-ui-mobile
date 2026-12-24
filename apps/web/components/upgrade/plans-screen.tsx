'use client'

import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { useLocale, type useTranslations } from 'next-intl'
import { createAstraAllowanceTranslator, plural, type AstraAllowance } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { getStoreName } from '@orbit/shared/utils/store-name'
import { Check, X } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { MomentScreen } from '@/components/kit/screens'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { Caption, ErrorText } from '@/components/kit/words'
import { Fact, Facts } from '@/components/kit/facts'
import { RetryWay, Ways } from '@/components/kit/ways'
import { formatPrice, monthlyEquivalent, type useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { buildPlanTiers, type Tier } from './plan-tiers'
import { StayFreeLink } from './stay-free-link'

type Translate = ReturnType<typeof useTranslations>
type Interval = 'monthly' | 'yearly'
type Plans = ReturnType<typeof useSubscriptionPlans>['plans']
const OUTCOMES = ['astra', 'calendar', 'retrospective', 'noticing'] as const

/** The benefits of Pro as a plain list. `off` marks what stops when Pro ends. */
export function HasList({ items, off = false, label }: Readonly<{ items: readonly string[]; off?: boolean; label: string }>) {
  return (
    <ul aria-label={label} className={`k-has${off ? ' k-off' : ''}`}>
      {items.map((item) => <li key={item}>{off ? <X className="k-i" size={16} strokeWidth={3} aria-hidden="true" /> : <Check className="k-i" size={16} strokeWidth={3} aria-hidden="true" />}<span>{item}</span></li>)}
    </ul>
  )
}

function Deal({ tier, name, big, note, on, disabled, onPress }: Readonly<{ tier: Tier; name: string; big: string; note: string; on: boolean; disabled: boolean; onPress: () => void }>) {
  return (
    <button type="button" data-tier={tier.interval} data-scene={on ? 'deal' : undefined} className={`k-deal k-press${on ? ' k-on' : ''}`} role="radio" aria-checked={on} tabIndex={on ? 0 : -1} disabled={disabled} onClick={onPress}>
      <small>{name}</small><strong>{big}</strong><span>{note}</span>
    </button>
  )
}

function Deals({ plans, discountedAmount, selected, disabled, onSelect, t }: Readonly<{ plans: NonNullable<Plans>; discountedAmount: (amount: number) => number; selected: Interval; disabled: boolean; onSelect: (interval: Interval) => void; t: Translate }>) {
  const { annualTier, monthlyTier } = buildPlanTiers(plans, discountedAmount, t)
  const yearly = formatPrice(monthlyEquivalent(discountedAmount(plans.yearly.unitAmount)), plans.currency)
  const order: Interval[] = ['yearly', 'monthly']
  function move(event: KeyboardEvent<HTMLFieldSetElement>) {
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number | undefined>)[event.key]
    if (step === undefined || disabled) return
    event.preventDefault()
    const next = order[(order.indexOf(selected) + step + order.length) % order.length]!
    onSelect(next)
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-tier="${next}"]`)?.focus()
  }
  return (
    <fieldset role="radiogroup" aria-label={t('upgrade.question')} className="k-deals min-w-0" data-plan-options="loaded" onKeyDown={move}>
      <Deal tier={annualTier} name={annualTier.name} big={yearly} note={`${annualTier.price}${annualTier.period}`} on={selected === 'yearly'} disabled={disabled} onPress={() => onSelect('yearly')} />
      <Deal tier={monthlyTier} name={monthlyTier.name} big={monthlyTier.price} note={monthlyTier.period.trim()} on={selected === 'monthly'} disabled={disabled} onPress={() => onSelect('monthly')} />
    </fieldset>
  )
}

export interface PlansScreenProps {
  top: ReactNode
  dateHint?: string
  profile: ({ isTrialActive?: boolean } & AstraAllowance) | null
  plans: Plans
  isLoadingPlans: boolean
  isPlansError: boolean
  isOnline: boolean
  trialDaysLeft: number | null
  checkoutLoading: Interval | null
  checkoutError: string
  discountedAmount: (amount: number) => number
  onCheckout: (interval: Interval) => void
  stayFreeHref?: string
  onStayFree: () => void
  onRetryPlans: () => void
  t: Translate
}

function planLine(trial: boolean, trialDaysLeft: number | null, t: Translate): string {
  if (!trial) return t('upgrade.convert.allowanceNote')
  return t(trialDaysLeft !== null && trialDaysLeft <= 1 ? 'upgrade.convert.trialLastDay' : 'upgrade.convert.trialEyebrow')
}

function planTitle(trial: boolean, trialDaysLeft: number | null, t: Translate): string {
  if (!trial) return splitTitle(t('upgrade.convert.freeHeading').replace(/\.$/, ''))
  if (trialDaysLeft !== null && trialDaysLeft > 1) return splitTitle(plural(t('upgrade.convert.trialDaysLeft', { days: trialDaysLeft }), trialDaysLeft))
  return splitTitle(t('upgrade.convert.trialHeading'))
}

function PlansWays({ failed, plans, isOnline, pending, interval, selected, stayFreeHref, onCheckout, onStayFree, onRetryPlans, t }: Readonly<{ failed: boolean; plans: Plans; isOnline: boolean; pending: boolean; interval: string; selected: Interval; stayFreeHref: string; onCheckout: (interval: Interval) => void; onStayFree: () => void; onRetryPlans: () => void; t: Translate }>) {
  const stayFree = <StayFreeLink href={stayFreeHref} disabled={pending} onStayFree={onStayFree} t={t} />
  if (failed) return <><RetryWay label={t('upgrade.plans.retry')} onRetry={onRetryPlans} />{stayFree}</>
  return (
    <>
      <PillButton loading={pending} disabled={!plans || !isOnline} accessibleName={t(selected === 'yearly' ? 'upgrade.plans.checkoutLabelRecommended' : 'upgrade.plans.checkoutLabel', { interval })} onClick={() => onCheckout(selected)}>
        {t('upgrade.plans.checkoutLabel', { interval: interval.toLowerCase() })}
      </PillButton>
      {stayFree}
    </>
  )
}

function PlansDeals({ plans, discountedAmount, selected, pending, onSelect, t }: Readonly<{ plans: NonNullable<Plans>; discountedAmount: (amount: number) => number; selected: Interval; pending: boolean; onSelect: (interval: Interval) => void; t: Translate }>) {
  const monthly = formatPrice(monthlyEquivalent(discountedAmount(plans.yearly.unitAmount)), plans.currency)
  return (
    <>
      <div className="k-s80" />
      <Deals plans={plans} discountedAmount={discountedAmount} selected={selected} disabled={pending} onSelect={onSelect} t={t} />
      <div className="k-s16" />
      {selected === 'yearly' ? <Caption>{t('upgrade.plans.yearly.equivalent', { price: monthly, percent: plans.savingsPercent })}</Caption> : null}
      {plans.couponPercentOff ? <Caption>{t('upgrade.plans.coupon.line', { percent: plans.couponPercentOff })}</Caption> : null}
    </>
  )
}

/** What the free plan and Pro hold for AI messages, side by side, with the weekly renewal line. */
export function AllowanceFacts({ profile, t }: Readonly<{ profile: AstraAllowance | null; t: Translate }>) {
  const allowanceText = createAstraAllowanceTranslator(t, profile, useLocale())
  return (
    <section className="grid gap-3" aria-label={t('upgrade.convert.allowanceLabel')}>
      <Facts>
        <Fact value={t('upgrade.convert.freeAllowance')} label={`${t('upgrade.free')} · ${t('upgrade.convert.perDay')}`} />
        <Fact value={t('upgrade.convert.proAllowance')} label={`Pro · ${t('upgrade.convert.perWeek')}`} />
      </Facts>
      {profile?.aiMessagesPeriod === 'week' ? <Caption>{allowanceText('shell.composer.limit.renewal')}</Caption> : null}
    </section>
  )
}

function PlansHolds({ dateHint, profile, t }: Readonly<{ dateHint?: string; profile: AstraAllowance | null; t: Translate }>) {
  const store = getStoreName('web')
  return (
    <div className="grid gap-3">
      <AllowanceFacts profile={profile} t={t} />
      <HasList label={t('upgrade.outcomes.label')} items={OUTCOMES.map((key) => t(`upgrade.outcomes.${key}`))} />
      <Caption>{`${t('upgrade.convert.trustLine')} ${t('upgrade.convert.cancelAnytime')}`}</Caption>
      <Caption>{t('upgrade.plans.renewalNote', { store })}</Caption>
      <Caption>{t('upgrade.convert.handOff', { store })}</Caption>
      {dateHint ? <Caption>{dateHint}</Caption> : null}
    </div>
  )
}

/** The orange wait of the plans page, while the account or the prices load. */
export function PlansWait({ top, ways, t }: Readonly<{ top: ReactNode; ways?: ReactNode; t: PlansScreenProps['t'] }>) {
  return <MomentScreen paper="moment" top={top} title={splitTitle(t('upgrade.plans.loading'))} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} ways={ways} />
}

/** The plans: orange paper, two prices as text, what Pro holds, one way to subscribe and one to stay free. */
export function PlansScreen({ top, dateHint, profile, plans, isLoadingPlans, isPlansError, isOnline, trialDaysLeft, checkoutLoading, checkoutError, discountedAmount, onCheckout, stayFreeHref = '/profile', onStayFree, onRetryPlans, t }: Readonly<PlansScreenProps>) {
  const [selected, setSelected] = useState<Interval>('yearly')
  const trial = Boolean(profile?.isTrialActive)
  const pending = checkoutLoading !== null
  const wide = useIsWideDesktop()
  if (isLoadingPlans) {
    return <PlansWait top={top} ways={<StayFreeLink href={stayFreeHref} disabled={false} onStayFree={onStayFree} t={t} />} t={t} />
  }
  const failed = isPlansError && !plans
  const interval = t(`upgrade.plans.${selected === 'yearly' ? 'interval.annual' : 'interval.monthly'}`)
  const line = failed ? t('upgrade.plans.error') : planLine(trial, trialDaysLeft, t)
  const ready = plans && !failed
  const deals = ready ? <PlansDeals plans={plans} discountedAmount={discountedAmount} selected={selected} pending={pending} onSelect={setSelected} t={t} /> : null
  const ways = <PlansWays failed={failed} plans={plans} isOnline={isOnline} pending={pending} interval={interval} selected={selected} stayFreeHref={stayFreeHref} onCheckout={onCheckout} onStayFree={onStayFree} onRetryPlans={onRetryPlans} t={t} />
  return (
    <MomentScreen
      paper="moment"
      top={top}
      title={planTitle(trial, trialDaysLeft, t)}
      max={38}
      line={line}
      scene={ready ? { act: 'perch', options: { target: 'deal', x: 0.28, size: 0.72, dy: -0.12 } } : { act: 'tumble', options: { target: 'sky' } }}
      ways={wide ? undefined : ways}
      side={wide ? <>{deals}<div className="k-s16" /><Ways>{ways}</Ways></> : undefined}
    >
      {wide ? null : deals}
      {ready ? <PlansHolds dateHint={dateHint} profile={profile} t={t} /> : null}
      {checkoutError ? <ErrorText>{checkoutError}</ErrorText> : null}
      <div role="status">{isOnline ? null : <Caption>{t('upgrade.billing.offline')}</Caption>}</div>
    </MomentScreen>
  )
}
