import { applySubscriptionDiscount, formatLocaleDate, formatPrice, monthlyEquivalent } from '@orbit/shared/utils'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'
import type { StoreOffer } from '@/hooks/use-play-billing'

export type SubscriptionInterval = 'monthly' | 'yearly'
export type UpgradeTextFn = (key: string, params?: Record<string, unknown>) => string

export function formatBillingDate(isoDate: string, locale: string) {
  return formatLocaleDate(isoDate, locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function monthlyEquivalentPriceLabel(plans: SubscriptionPlans, yearlyOffer: StoreOffer | null): string {
  if (yearlyOffer?.priceAmountMicros) {
    return formatPrice(
      monthlyEquivalent(Math.round(Number(yearlyOffer.priceAmountMicros) / 10_000)),
      yearlyOffer.currency ?? plans.currency,
    )
  }
  const discountedYearly = applySubscriptionDiscount(plans.yearly.unitAmount, plans.couponPercentOff)
  return formatPrice(monthlyEquivalent(discountedYearly), plans.currency)
}
