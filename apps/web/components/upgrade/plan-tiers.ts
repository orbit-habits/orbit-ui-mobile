import { formatPrice, monthlyEquivalent } from '@orbit/shared/utils'
import type { useTranslations } from 'next-intl'
import type { useSubscriptionPlans } from '@/hooks/use-subscription-plans'

type SubscriptionInterval = 'monthly' | 'yearly'

export interface Tier {
  interval: SubscriptionInterval
  name: string
  price: string
  period: string
  heroLine?: string
  secondLine?: string
  couponLine?: string
}

/** The two plan cards. Every price comes from the plans read. */
export function buildPlanTiers(
  plans: NonNullable<ReturnType<typeof useSubscriptionPlans>['plans']>,
  discountedAmount: (amount: number) => number,
  t: ReturnType<typeof useTranslations>,
): { annualTier: Tier; monthlyTier: Tier } {
  const yearlyAmount = discountedAmount(plans.yearly.unitAmount)
  const couponLine = plans.couponPercentOff
    ? t('upgrade.plans.coupon.line', { percent: plans.couponPercentOff })
    : undefined
  return {
    annualTier: {
      interval: 'yearly',
      name: t('upgrade.plans.yearly.name'),
      price: formatPrice(yearlyAmount, plans.currency),
      period: t('upgrade.plans.yearly.period'),
      heroLine: t('upgrade.plans.yearly.heroLine'),
      secondLine: t('upgrade.plans.yearly.equivalent', {
        price: formatPrice(monthlyEquivalent(yearlyAmount), plans.currency),
        percent: plans.savingsPercent,
      }),
      couponLine,
    },
    monthlyTier: {
      interval: 'monthly',
      name: t('upgrade.plans.monthly.name'),
      price: formatPrice(discountedAmount(plans.monthly.unitAmount), plans.currency),
      period: t('upgrade.plans.monthly.period'),
      couponLine,
    },
  }
}

