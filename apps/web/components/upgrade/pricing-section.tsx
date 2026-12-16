import type { AstraAllowance } from '@orbit/shared/utils'
import { ProPitch } from './pro-pitch'
import { useTranslations } from 'next-intl'
import { getStoreName } from '@orbit/shared/utils/store-name'
import Link from 'next/link'
import { PlanSelection } from './plan-selection'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'

type SubscriptionInterval = 'monthly' | 'yearly'

interface PricingSectionProps {
  stayFreeHref?: string
  dateHint?: string
  focusOnMount?: boolean
  profile: ({ isTrialActive?: boolean } & AstraAllowance) | null
  plans: ReturnType<typeof useSubscriptionPlans>['plans']
  isLoadingPlans: boolean
  isPlansError: boolean
  isOnline: boolean
  trialDaysLeft: number | null
  checkoutLoading: SubscriptionInterval | null
  checkoutError: string
  discountedAmount: (amount: number) => number
  onCheckout: (interval: SubscriptionInterval) => void
  onStayFree: () => void
  onRetryPlans: () => void
  t: ReturnType<typeof useTranslations>
}

/** The stay free action: a link to the place the person came from. A plain press runs `onStayFree`, and a modified press keeps the link. */
export function StayFreeLink({ href, disabled, onStayFree, t }: Readonly<{ href: string; disabled: boolean; onStayFree: () => void; t: ReturnType<typeof useTranslations> }>) {
  return (
    <Link
      href={href}
      aria-disabled={disabled}
      onClick={(event) => {
        if (disabled) {
          event.preventDefault()
          return
        }
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        onStayFree()
      }}
      className="group/stay-free inline-flex min-h-[var(--touch-min)] items-center text-base leading-[1.5] text-[var(--fg-2)] aria-disabled:pointer-events-none aria-disabled:opacity-40"
    >
      <span data-slot="press-surface" className="orbit-link-action orbit-link-action-persistent underline-offset-4 transition-[color,scale] [transition-duration:var(--dur-hover),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)] motion-safe:group-active/stay-free:scale-[0.96]">{t('upgrade.convert.stayFree')}</span>
    </Link>
  )
}

export function PricingSection({
  stayFreeHref = '/profile',
  focusOnMount = false,
  dateHint,
  profile,
  plans,
  isLoadingPlans,
  isPlansError,
  isOnline,
  trialDaysLeft,
  checkoutLoading,
  checkoutError,
  discountedAmount,
  onCheckout,
  onStayFree,
  onRetryPlans,
  t,
}: Readonly<PricingSectionProps>) {
  return (
    <div className="flex flex-col gap-8">
      <ProPitch dateHint={dateHint} profile={profile} trialDaysLeft={trialDaysLeft} t={t} focusOnMount={focusOnMount} />

      <div className="flex flex-col gap-4">
        <PlanSelection
          plans={plans}
          isLoading={isLoadingPlans}
          isError={isPlansError}
          isOnline={isOnline}
          discountedAmount={discountedAmount}
          checkoutLoading={checkoutLoading}
          checkoutDisabled={!isOnline}
          onCheckout={onCheckout}
          onRetry={onRetryPlans}
          t={t}
        />

        <div className="flex flex-col items-start gap-4">
          {plans ? <div className="flex flex-col items-start gap-2">
              <p
                role="alert"
                className="text-left text-sm leading-[1.55] text-[var(--fg-2)]"
              >
                {checkoutError}
              </p>
              <p className="text-pretty text-sm leading-[1.55] text-[var(--fg-2)]">
                {t('upgrade.convert.cancelAnytime')}
              </p>
              <p className="max-w-[52ch] text-pretty text-sm leading-[1.55] text-[var(--fg-3)]">
                {t('upgrade.plans.renewalNote', { store: getStoreName('web') })}
              </p>
              <p className="max-w-[52ch] text-pretty text-sm leading-[1.55] text-[var(--fg-3)]">
                {t('upgrade.convert.handOff', { store: getStoreName('web') })}
              </p>
            </div> : null}
            <StayFreeLink href={stayFreeHref} disabled={checkoutLoading !== null} onStayFree={onStayFree} t={t} />
          </div>
      </div>
    </div>
  )
}
