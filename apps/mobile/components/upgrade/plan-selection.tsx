import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { ProBenefits } from './pro-benefits'
import { useState, type ReactNode } from 'react'
import { Platform, Text, View, useWindowDimensions } from 'react-native'
import { Easing, FadeOut, ReduceMotion } from 'react-native-reanimated'
import { RESPONSIVE_TYPE_BREAKPOINT, SPACING, motionDurations, motionEasings } from '@orbit/shared/theme'
import { applySubscriptionDiscount } from '@orbit/shared/utils'
import { getUpgradeTierReservation } from '@orbit/shared/utils/upgrade'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'
import { Badge } from '@/components/ui/badge'
import { EntranceView, type EntranceMotion } from '@/components/ui/entrance'
import { ErrorState } from '@/components/ui/error-state'
import { PillButton } from '@/components/ui/pill-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import type { StoreOffer } from '@/hooks/use-play-billing'
import { formatPrice } from '@/hooks/use-subscription-plans'
import { usePrefersReducedMotion } from '@/lib/motion'
import { styles } from './styles'
import {
  monthlyEquivalentPriceLabel,
  type SubscriptionInterval,
  type Tokens,
  type UpgradeTextFn,
} from './types'

const WIDE_SHELL_WIDTH = 1024

function usePlanColumns() {
  const { width } = useWindowDimensions()
  const twoColumns = width >= RESPONSIVE_TYPE_BREAKPOINT
  return {
    twoColumns,
    intervalStyle: width >= WIDE_SHELL_WIDTH ? styles.intervalCapped : undefined,
    loadingChoicesStyle: twoColumns ? [styles.planChoices, styles.planChoicesRow] : styles.planChoices,
    choicesStyle: twoColumns ? [styles.planChoices, styles.planChoicesRow, styles.planChoicesHug] : styles.planChoices,
  }
}

export interface Tier {
  interval: SubscriptionInterval
  name: string
  price: string
  period: string
  heroLine?: string
  secondLine?: string
  couponLine?: string
}

const PLAN_ENTER: EntranceMotion = { duration: motionDurations.base, easing: motionEasings.enter }

const motionPurpose = {
  load: 'preventing a jarring change',
} as const

function motionTestId(purpose: string) {
  return `upgrade-motion-${purpose.replaceAll(' ', '-')}`
}

function PlanLoadMotion({
  stateKey,
  reduced,
  children,
}: Readonly<{ stateKey: string; reduced: boolean; children: ReactNode }>) {
  const [transition, setTransition] = useState({ stateKey, shouldEnter: false })
  if (transition.stateKey !== stateKey) {
    setTransition({
      stateKey,
      shouldEnter: true,
    })
  }

  return (
    <EntranceView
      key={stateKey}
      motion={transition.shouldEnter && !reduced ? PLAN_ENTER : undefined}
      exiting={!reduced
        ? FadeOut.duration(motionDurations.routeExit)
            .easing(Easing.bezier(...motionEasings.exit))
            .reduceMotion(ReduceMotion.System)
        : undefined}
      testID={motionTestId(motionPurpose.load)}
    >
      {children}
    </EntranceView>
  )
}

export function PlanSelection({
  inset = true,
  plans,
  isLoading,
  isError,
  isOnline,
  monthlyPrice,
  yearlyPrice,
  monthlyOffer,
  yearlyOffer,
  selectedInterval,
  checkoutLoading,
  checkoutError,
  checkoutDisabled,
  onSelectInterval,
  onCheckout,
  onRetry,
  t,
  tokens,
}: Readonly<{
  inset?: boolean
  plans: SubscriptionPlans | null | undefined
  isLoading: boolean
  isError: boolean
  isOnline: boolean
  monthlyOffer: StoreOffer | null
  yearlyOffer: StoreOffer | null
  monthlyPrice?: string
  yearlyPrice?: string
  selectedInterval: SubscriptionInterval
  checkoutLoading: SubscriptionInterval | null
  checkoutError: string
  checkoutDisabled: boolean
  onSelectInterval: (interval: SubscriptionInterval) => void
  onCheckout: (interval: SubscriptionInterval) => void
  onRetry: () => void
  t: UpgradeTextFn
  tokens: Tokens
}>) {
  const prefersReducedMotion = usePrefersReducedMotion()
  const { twoColumns, intervalStyle, loadingChoicesStyle, choicesStyle } = usePlanColumns()
  const checkoutPending = checkoutLoading !== null
  const selectInterval = (interval: string) => {
    if (interval !== 'monthly' && interval !== 'yearly') return
    onSelectInterval(interval)
  }

  const intervalControl = (
    <View style={intervalStyle}>
      <SegmentedControl
        label={t('upgrade.plans.intervalLabel')}
        options={[
          { value: 'monthly', label: t('upgrade.plans.interval.monthly') },
          { value: 'yearly', label: t('upgrade.plans.interval.annual') },
        ]}
        value={selectedInterval}
        onChange={selectInterval}
        disabled={checkoutPending}
        fullWidth
      />
    </View>
  )

  if (isLoading) {
    return (
      <PlanLoadMotion stateKey="loading" reduced={prefersReducedMotion}>
        <View style={[styles.planState, !inset && { paddingHorizontal: SPACING.s0 }]}>
          {intervalControl}
          <View style={loadingChoicesStyle}>
            {(['yearly', 'monthly'] as const).map((interval) => (
              <TierReservation key={interval} interval={interval} column={twoColumns} t={t} tokens={tokens}>
                <View style={styles.planChoices}>
                  {[0, 1, 2].map((rowIndex) => (
                    <Skeleton
                      key={rowIndex}
                      variant="settings"
                      label={t('upgrade.plans.loading')}
                    />
                  ))}
                </View>
              </TierReservation>
            ))}
          </View>
          <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[styles.errorText, { color: tokens.statusBadText }]}>{checkoutError}</Text>
        </View>
      </PlanLoadMotion>
    )
  }

  const isApple = Platform.OS === 'ios'
  if ((isError || (isApple && (!monthlyOffer || !yearlyOffer))) && (!plans || isApple) && isOnline) {
    return (
      <PlanLoadMotion stateKey="error" reduced={prefersReducedMotion}>
        <View style={[styles.planState, !inset && { paddingHorizontal: SPACING.s0 }]}>
          {intervalControl}
          <ErrorState
            message={t('upgrade.plans.error')}
            action={
              <>
                { }
                <IconButton label={t('upgrade.plans.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton>
              </>
            }
          />
        </View>
      </PlanLoadMotion>
    )
  }

  if (!plans && !isApple) return null
  if (isApple && (!monthlyOffer || !yearlyOffer)) return null

  const { annualTier, monthlyTier } = buildTiers({ plans: plans ?? null, monthlyOffer, yearlyOffer, monthlyPrice, yearlyPrice, isApple }, t)
  const tiers = selectedInterval === 'yearly'
    ? [annualTier, monthlyTier]
    : [monthlyTier, annualTier]

  return (
    <PlanLoadMotion stateKey="loaded" reduced={prefersReducedMotion}>
      <View style={[styles.planGroup, !inset && { paddingHorizontal: SPACING.s0 }]}>
        {intervalControl}
        <View style={choicesStyle}>
          {tiers.map((tier) => (
            <TierCard
              key={tier.interval}
              column={twoColumns}
              tier={tier}
              recommended={tier.interval === 'yearly'}
              selected={tier.interval === selectedInterval}
              loading={checkoutLoading === tier.interval}
              disabled={checkoutPending || checkoutDisabled}
              onCheckout={onCheckout}
              t={t}
              tokens={tokens}
            />
          ))}
        </View>
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={[styles.errorText, { color: tokens.fg2 }]}
        >
          {checkoutError}
        </Text>
      </View>
    </PlanLoadMotion>
  )
}

function TierReservation({ interval, column, t, tokens, children }: Readonly<{
  interval: SubscriptionInterval
  column: boolean
  t: UpgradeTextFn
  tokens: Tokens
  children: ReactNode
}>) {
  const [height, setHeight] = useState(0)
  const [contentHeight, setContentHeight] = useState(0)
  return (
    <View testID={`upgrade-reservation-${interval}`} style={[column ? styles.planChoiceColumn : null, { minHeight: Math.max(height, contentHeight) }]}>
      <View
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={{ opacity: 0 }}
        onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
        testID={`upgrade-measurement-${interval}`}
      >
        <TierCard
          tier={getUpgradeTierReservation(interval, t)}
          recommended={interval === 'yearly'}
          selected={false}
          loading={false}
          disabled
          measurement
          onCheckout={() => {}}
          t={t}
          tokens={tokens}
        />
      </View>
      <View
        testID={`upgrade-content-${interval}`}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, minHeight: height }}
        onLayout={({ nativeEvent }) => setContentHeight(nativeEvent.layout.height)}
      >
        {children}
      </View>
    </View>
  )
}

function TierCard({
  tier,
  recommended,
  selected,
  loading,
  disabled,
  column = false,
  measurement = false,
  onCheckout,
  t,
  tokens,
}: Readonly<{
  tier: Tier
  recommended: boolean
  selected: boolean
  loading: boolean
  disabled: boolean
  column?: boolean
  measurement?: boolean
  onCheckout: (interval: SubscriptionInterval) => void
  t: UpgradeTextFn
  tokens: Tokens
}>) {
  return (
    <View
      testID={measurement ? undefined : `upgrade-tier-${tier.interval}`}
      style={[
        styles.tierCard,
        column ? styles.planChoiceColumn : null,
        {
          backgroundColor: selected ? tokens.primaryDim : tokens.bgCard,
          borderColor: selected ? tokens.primary : tokens.hairline,
          borderWidth: selected ? 1.5 : 1,
        },
      ]}
    >
      <View style={styles.tierHeader}>
        <Text accessibilityRole="header" style={[styles.tierName, { color: tokens.fg1 }]}>{tier.name}</Text>
        {recommended ? (
          <Badge>{t('upgrade.plans.recommended')}</Badge>
        ) : null}
      </View>
      <Text style={[styles.tierPrice, { color: tokens.fg1 }]}>
        {tier.price}<Text style={[styles.tierPeriod, { color: selected ? tokens.fg2 : tokens.fg3 }]}>{tier.period}</Text>
      </Text>
      {tier.heroLine ? <Text style={[styles.tierHero, { color: tokens.fg2 }]}>{tier.heroLine}</Text> : null}
      {tier.secondLine ? <Text style={[styles.tierSecond, { color: selected ? tokens.fg2 : tokens.fg3 }]}>{tier.secondLine}</Text> : null}
      {tier.couponLine ? <Text style={[styles.tierCoupon, { color: tokens.fg2 }]}>{tier.couponLine}</Text> : null}
      <ProBenefits t={t} tokens={tokens} />
      <View style={styles.tierAction}>
        <PillButton
          variant={selected ? 'primary' : 'ghost'}
          loading={loading}
          disabled={disabled}
          accessibleName={t(recommended ? 'upgrade.plans.checkoutLabelRecommended' : 'upgrade.plans.checkoutLabel', { interval: tier.name })}
          onClick={() => onCheckout(tier.interval)}
        >
          {t('upgrade.plans.cta')}
        </PillButton>
      </View>
    </View>
  )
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
