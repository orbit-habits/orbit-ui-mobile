import { applySubscriptionDiscount } from '@orbit/shared/utils'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'
import type { StoreOffer } from '@/hooks/use-play-billing'
import { formatPrice } from '@/hooks/use-subscription-plans'
import { monthlyEquivalentPriceLabel, type SubscriptionInterval, type UpgradeTextFn } from './types'

export interface Tier {
  interval: SubscriptionInterval
  name: string
  price: string
  period: string
  heroLine?: string
  secondLine?: string
  couponLine?: string
}

function appStoreEquivalent(monthlyOffer: StoreOffer | null, yearlyOffer: StoreOffer | null, t: UpgradeTextFn): string | undefined {
  const nativeMonthly = Number(monthlyOffer?.priceAmountMicros)
  const nativeYearly = Number(yearlyOffer?.priceAmountMicros)
  const nativeSavings = Math.round((1 - nativeYearly / (nativeMonthly * 12)) * 100)
  return nativeMonthly > 0 && nativeYearly > 0 && nativeSavings > 0
    && monthlyOffer?.currency === yearlyOffer?.currency && yearlyOffer?.currency
    ? t('upgrade.plans.yearly.equivalent', { price: formatPrice(Math.round(nativeYearly / 120_000), yearlyOffer.currency.toLowerCase()), percent: nativeSavings })
    : undefined
}

/** The two plan cards. A price comes from the store offer, or from the plans read. */
export function buildTiers({ plans, monthlyOffer, yearlyOffer, monthlyPrice, yearlyPrice, isApple }: {
  plans: SubscriptionPlans | null; monthlyOffer: StoreOffer | null; yearlyOffer: StoreOffer | null
  monthlyPrice?: string; yearlyPrice?: string; isApple: boolean
}, t: UpgradeTextFn) {
  const monthlyCharge = monthlyPrice ?? monthlyOffer?.displayPrice ?? formatPrice(
    applySubscriptionDiscount(plans!.monthly.unitAmount, plans!.couponPercentOff),
    plans!.currency,
  )
  const yearlyCharge = yearlyPrice ?? yearlyOffer?.displayPrice ?? formatPrice(
    applySubscriptionDiscount(plans!.yearly.unitAmount, plans!.couponPercentOff),
    plans!.currency,
  )
  const couponLine = !isApple && plans?.couponPercentOff
    ? t('upgrade.plans.coupon.line', { percent: plans.couponPercentOff })
    : undefined
  const appleEquivalent = isApple ? appStoreEquivalent(monthlyOffer, yearlyOffer, t) : undefined
  const annualTier: Tier = {
    interval: 'yearly',
    name: t('upgrade.plans.yearly.name'),
    price: yearlyCharge,
    period: t('upgrade.plans.yearly.period'),
    heroLine: t('upgrade.plans.yearly.heroLine'),
    secondLine: !isApple && plans ? t('upgrade.plans.yearly.equivalent', {
      price: monthlyEquivalentPriceLabel(plans, yearlyOffer),
      percent: plans.savingsPercent,
    }) : appleEquivalent,
    couponLine: !isApple && yearlyOffer?.isReferral ? couponLine : undefined,
  }
  const monthlyTier: Tier = {
    interval: 'monthly',
    name: t('upgrade.plans.monthly.name'),
    price: monthlyCharge,
    period: t('upgrade.plans.monthly.period'),
    couponLine: !isApple && monthlyOffer?.isReferral ? couponLine : undefined,
  }
  return { annualTier, monthlyTier }
}
