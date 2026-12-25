import type { ReactNode } from 'react'
import { Platform, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { createAstraAllowanceTranslator, plural, type AstraAllowance } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { getStoreName } from '@orbit/shared/utils/store-name'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'
import type { StoreOffer } from '@/hooks/use-play-billing'
import { MomentScreen } from '@/components/kit/screens'
import { Caption, ErrorText } from '@/components/kit/words'
import { Fact, Facts } from '@/components/kit/facts'
import { PillButton } from '@/components/ui/pill-button'
import { RetryWay } from '@/components/kit/ways'
import { buildTiers } from './plan-tiers'
import { Deal, Deals, HasList, PlanLink } from './pro-parts'
import type { SubscriptionInterval, UpgradeTextFn } from './types'

const OUTCOMES = ['astra', 'calendar', 'retrospective', 'noticing'] as const

export interface PlansScreenProps {
  top: ReactNode
  profile: ({ isTrialActive?: boolean; aiMessagesUsed?: number; aiMessagesLimit?: number } & AstraAllowance) | null
  dateHint?: string
  plans: SubscriptionPlans | null
  isLoadingPlans: boolean
  isPlansError: boolean
  isLoadingProducts?: boolean
  isProductsError?: boolean
  isOnline: boolean
  monthlyOffer: StoreOffer | null
  yearlyOffer: StoreOffer | null
  trialDaysLeft: number | null
  selectedInterval: SubscriptionInterval
  onSelectInterval: (interval: SubscriptionInterval) => void
  checkoutLoading: SubscriptionInterval | null
  checkoutDisabled: boolean
  checkoutError: string
  isRestoring: boolean
  onCheckout: (interval: SubscriptionInterval) => void
  onRestore: () => void
  onStayFree: () => void
  onRetryPlans: () => void
  t: UpgradeTextFn
}

function planTitle(trial: boolean, trialDaysLeft: number | null, t: UpgradeTextFn): string {
  if (!trial) return splitTitle(t('upgrade.convert.freeHeading').replace(/\.$/, ''))
  if (trialDaysLeft !== null && trialDaysLeft > 1) return splitTitle(plural(t('upgrade.convert.trialDaysLeft', { days: trialDaysLeft }), trialDaysLeft))
  return splitTitle(t('upgrade.convert.trialHeading'))
}

function PlansWays({ failed, ready, isOnline, pending, checkoutDisabled, selectedInterval, onCheckout, onStayFree, onRetryPlans, t }: Readonly<{ failed: boolean; ready: boolean; isOnline: boolean; pending: boolean; checkoutDisabled: boolean; selectedInterval: SubscriptionInterval; onCheckout: (interval: SubscriptionInterval) => void; onStayFree: () => void; onRetryPlans: () => void; t: UpgradeTextFn }>) {
  const interval = t(`upgrade.plans.${selectedInterval}.name`)
  const stayFree = <PillButton variant="ghost" disabled={pending} onClick={onStayFree}>{t('upgrade.convert.stayFree')}</PillButton>
  if (failed) return <><RetryWay label={t('upgrade.plans.retry')} onRetry={onRetryPlans} />{stayFree}</>
  return (
    <>
      <PillButton loading={pending} disabled={!ready || !isOnline || checkoutDisabled} accessibleName={t(selectedInterval === 'yearly' ? 'upgrade.plans.checkoutLabelRecommended' : 'upgrade.plans.checkoutLabel', { interval })} onClick={() => onCheckout(selectedInterval)}>{t('upgrade.plans.checkoutLabel', { interval: interval.toLowerCase() })}</PillButton>
      {stayFree}
    </>
  )
}

function AllowanceFacts({ profile, t }: Readonly<{ profile: PlansScreenProps['profile']; t: UpgradeTextFn }>) {
  const { i18n } = useTranslation()
  const allowanceText = createAstraAllowanceTranslator(t, profile, i18n.language)
  return (
    <View accessibilityLabel={t('upgrade.convert.allowanceLabel')} style={{ gap: 12 }}>
      <Facts>
        <Fact value={t('upgrade.convert.freeAllowance')} label={`${t('upgrade.free')} · ${t('upgrade.convert.perDay')}`} />
        <Fact value={t('upgrade.convert.proAllowance')} label={`Pro · ${t('upgrade.convert.perWeek')}`} />
      </Facts>
      {profile?.aiMessagesUsed !== undefined && profile.aiMessagesLimit ? <Caption>{t('upgrade.orbitLine.usage', { used: profile.aiMessagesUsed, limit: profile.aiMessagesLimit })}</Caption> : null}
      {profile?.aiMessagesPeriod === 'week' ? <Caption>{allowanceText('shell.composer.limit.renewal')}</Caption> : null}
    </View>
  )
}

function PlansDeals({ tiers, selectedInterval, pending, onSelectInterval, t }: Readonly<{ tiers: ReturnType<typeof buildTiers>; selectedInterval: SubscriptionInterval; pending: boolean; onSelectInterval: (interval: SubscriptionInterval) => void; t: UpgradeTextFn }>) {
  return (
    <View style={{ gap: 16 }}>
      <View style={{ height: 80 }} />
      <Deals>
        <Deal name={tiers.annualTier.name} big={tiers.annualTier.price} note={tiers.annualTier.secondLine ?? tiers.annualTier.period.trim()} on={selectedInterval === 'yearly'} disabled={pending} onPress={() => onSelectInterval('yearly')} />
        <Deal name={tiers.monthlyTier.name} big={tiers.monthlyTier.price} note={tiers.monthlyTier.period.trim()} on={selectedInterval === 'monthly'} disabled={pending} onPress={() => onSelectInterval('monthly')} />
      </Deals>
      {tiers.annualTier.couponLine ? <Caption>{tiers.annualTier.couponLine}</Caption> : null}
      <HasList label={t('upgrade.outcomes.label')} items={OUTCOMES.map((key) => t(`upgrade.outcomes.${key}`))} />
    </View>
  )
}

function PlansNotes({ showStore, isApple, dateHint, isRestoring, restoreOff, onRestore, t }: Readonly<{ showStore: boolean; isApple: boolean; dateHint?: string; isRestoring: boolean; restoreOff: boolean; onRestore: () => void; t: UpgradeTextFn }>) {
  const router = useRouter()
  const store = getStoreName(Platform.OS)
  return (
    <View style={{ gap: 4, marginTop: 12 }}>
      <Caption>{`${t('upgrade.convert.trustLine')} ${t('upgrade.convert.cancelAnytime')}`}</Caption>
      {showStore ? <Caption>{t(isApple ? 'upgrade.appStore.autoRenewal' : 'upgrade.plans.renewalNote', { store })}</Caption> : null}
      {showStore ? <Caption>{t(isApple ? 'upgrade.appStore.paymentNote' : 'upgrade.convert.handOff', { store })}</Caption> : null}
      {dateHint ? <Caption>{dateHint}</Caption> : null}
      {isApple ? <PlanLink label={t('terms.title')} onPress={() => router.push('/terms')} /> : null}
      {isApple ? <PlanLink label={t('privacy.title')} onPress={() => router.push('/privacy')} /> : null}
      <View style={{ alignSelf: 'flex-start' }}>
        <PillButton variant="ghost" size="sm" loading={isRestoring} disabled={restoreOff} onClick={onRestore}>{t('upgrade.restorePurchase')}</PillButton>
      </View>
    </View>
  )
}

function planLine(trial: boolean, trialDaysLeft: number | null) {
  if (!trial) return 'upgrade.convert.allowanceNote'
  return trialDaysLeft !== null && trialDaysLeft <= 1 ? 'upgrade.convert.trialLastDay' : 'upgrade.convert.trialEyebrow'
}

/** The orange wait of the plans page, while the account or the prices load. */
export function PlansWait({ top, ways, t }: Readonly<{ top: ReactNode; ways?: ReactNode; t: PlansScreenProps['t'] }>) {
  return <MomentScreen paper="moment" top={top} title={splitTitle(t('upgrade.plans.loading'))} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} ways={ways} />
}

/** The plans: orange paper, two prices as text, what Pro holds, one way to subscribe, the restore and the way to stay free. Every price is the store one or the API one. */
export function PlansScreen(props: Readonly<PlansScreenProps>) {
  const { top, profile, dateHint, plans, isLoadingPlans, isPlansError, isLoadingProducts = false, isProductsError = false, isOnline, monthlyOffer, yearlyOffer, trialDaysLeft, selectedInterval, onSelectInterval, checkoutLoading, checkoutDisabled, checkoutError, isRestoring, onCheckout, onRestore, onStayFree, onRetryPlans, t } = props
  const isApple = Platform.OS === 'ios'
  const trial = Boolean(profile?.isTrialActive)
  if ((!isApple && isLoadingPlans) || isLoadingProducts) {
    return <PlansWait top={top} ways={<PillButton variant="ghost" onClick={onStayFree}>{t('upgrade.convert.stayFree')}</PillButton>} t={t} />
  }
  const shown = isProductsError ? null : plans
  const ready = isApple ? Boolean(monthlyOffer && yearlyOffer) : Boolean(shown)
  const failed = !ready && isOnline && ((!isApple && isPlansError) || isProductsError || isApple)
  const tiers = ready ? buildTiers({ plans: shown ?? null, monthlyOffer, yearlyOffer, monthlyPrice: monthlyOffer?.displayPrice, yearlyPrice: yearlyOffer?.displayPrice, isApple }, t) : null
  const pending = checkoutLoading !== null
  return (
    <MomentScreen
      announce={failed ? 'alert' : undefined}
      paper="moment"
      top={top}
      title={planTitle(trial, trialDaysLeft, t)}
      max={38}
      line={t(failed ? 'upgrade.plans.error' : planLine(trial, trialDaysLeft))}
      scene={ready ? { act: 'perch', options: { target: 'deal', x: 0.28, size: 0.72, dy: -0.12 } } : { act: 'tumble', options: { target: 'sky' } }}
      ways={<PlansWays failed={failed} ready={ready} isOnline={isOnline} pending={pending} checkoutDisabled={checkoutDisabled} selectedInterval={selectedInterval} onCheckout={onCheckout} onStayFree={onStayFree} onRetryPlans={onRetryPlans} t={t} />}
    >
      {tiers ? <PlansDeals tiers={tiers} selectedInterval={selectedInterval} pending={pending} onSelectInterval={onSelectInterval} t={t} /> : null}
      <View style={{ marginTop: 12 }}><AllowanceFacts profile={profile} t={t} /></View>
      <PlansNotes showStore={ready || isApple} isApple={isApple} dateHint={dateHint} isRestoring={isRestoring} restoreOff={isRestoring || !isOnline || pending} onRestore={onRestore} t={t} />
      {checkoutError ? <ErrorText>{checkoutError}</ErrorText> : null}
      {isOnline ? null : <Caption>{t('upgrade.billing.offline')}</Caption>}
    </MomentScreen>
  )
}
