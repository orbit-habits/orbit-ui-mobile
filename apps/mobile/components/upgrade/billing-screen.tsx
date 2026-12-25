import type { ReactNode } from 'react'
import { SPACING } from '@orbit/shared/theme'
import { Platform, View } from 'react-native'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import type { BillingDetails, BillingInvoice } from '@orbit/shared/types/subscription'
import { AI_MESSAGE_COUNTER_THRESHOLD } from '@orbit/shared/chat'
import { createAstraAllowanceTranslator, formatLocaleDate, subscriptionSummary, type AstraAllowance, type SubscriptionScreenState } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { Caption, ErrorText, Lead, SectionHeading } from '@/components/kit/words'
import { Icon } from '@/components/ui/icon'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { formatPrice } from '@/hooks/use-subscription-plans'
import { HasList, Lane } from './pro-parts'
import { formatBillingDate, type UpgradeTextFn } from './types'

type Provider = 'stripe' | 'play' | 'app_store'
const OUTCOMES = ['astra', 'calendar', 'retrospective', 'noticing'] as const
const MANAGE_KEY = { stripe: 'upgrade.billing.actions.manage', play: 'upgrade.billing.actions.managePlay', app_store: 'upgrade.appStore.manage' } as const

function manageWay(provider: Provider): 'row' | 'iphone' | 'none' {
  if (Platform.OS === 'ios') return provider === 'app_store' ? 'row' : 'none'
  return provider === 'app_store' ? 'iphone' : 'row'
}

function planPrice(billing: BillingDetails, t: UpgradeTextFn): string | null {
  if (!billing.currency || (billing.interval !== 'monthly' && billing.interval !== 'yearly')) return null
  const price = formatPrice(billing.amountPerPeriod, billing.currency)
  if (billing.billedAmountPerPeriod != null && billing.billedAmountPerPeriod !== billing.amountPerPeriod) {
    const charge = formatPrice(billing.billedAmountPerPeriod, billing.currency)
    return `${t(billing.interval === 'yearly' ? 'upgrade.billing.plan.yearlyCharge' : 'upgrade.billing.plan.monthlyCharge', { price: charge })} · ${t('upgrade.billing.plan.planReference', { price })}`
  }
  return t(billing.interval === 'yearly' ? 'upgrade.billing.plan.yearlyPrice' : 'upgrade.billing.plan.monthlyPrice', { price })
}

function InvoiceRow({ invoice, locale, state, t }: Readonly<{ invoice: BillingInvoice; locale: string; state: SubscriptionScreenState; t: UpgradeTextFn }>) {
  const reasons: Record<string, string> = { subscription_create: 'reasonCreate', subscription_cycle: 'reasonCycle', subscription_update: 'reasonUpdate', manual: 'reasonManual' }
  const statuses: Record<string, string> = { paid: 'statusPaid', open: 'statusOpen', void: 'statusVoid' }
  const url = invoice.invoicePdf ?? invoice.hostedInvoiceUrl
  const reason = reasons[invoice.billingReason]
  const status = statuses[invoice.status]
  const row = {
    title: formatLocaleDate(invoice.date, locale, { day: '2-digit', month: 'short', year: 'numeric' }),
    description: [reason ? t(`upgrade.billing.invoices.${reason}`) : invoice.billingReason, status ? t(`upgrade.billing.invoices.${status}`) : invoice.status].join(' · '),
    value: formatPrice(invoice.amountPaid, invoice.currency),
    textMode: 'label' as const,
  }
  if (url && state !== 'offline') {
    return <ListRow {...row} chevron={false} action={{ icon: 'download', label: t('upgrade.billing.invoices.downloadDated', { date: formatBillingDate(invoice.date, locale) }), onPress: () => { void import('react-native').then(({ Linking }) => Linking.openURL(url)) } }} />
  }
  return <ListRow {...row} readOnly />
}

export interface BillingScreenProps {
  top: ReactNode
  provider: Provider
  state: SubscriptionScreenState
  status: (SubscriptionStatus & AstraAllowance) | null
  billing: BillingDetails | null
  locale: string
  usagePercent: number
  displayPrice?: string
  onManage: () => void
  onDone: () => void
  t: UpgradeTextFn
}

type ScreenPart = Readonly<BillingScreenProps & { status: SubscriptionStatus & AstraAllowance; summary: ReturnType<typeof subscriptionSummary>; body: string; usageLine: string; translate: ReturnType<typeof createAstraAllowanceTranslator> }>

function LifetimeMoment({ top, body, usageLine, onDone, t }: ScreenPart) {
  return <MomentScreen paper="moment" top={top} title={t('pro.life.title')} max={44} line={body} scene={{ act: 'system', options: { target: 'sky', size: 1.25 } }} ways={<PillButton onClick={onDone}>{t('common.done')}</PillButton>}><Caption>{usageLine}</Caption></MomentScreen>
}

function LateMoment(part: ScreenPart) {
  const { top, provider, state, body, usageLine, onManage, t } = part
  const blocked = state === 'portal-opening' || state === 'offline'
  return (
    <MomentScreen top={top} title={t('pro.late.title')} line={body} scene={{ act: 'tumble', options: { target: 'sky' } }}
      ways={manageWay(provider) === 'row' ? <PillButton disabled={blocked} loading={state === 'portal-opening'} leadingIcon={<Icon name="external-link" size={20} color="currentColor" />} onClick={onManage}>{t(MANAGE_KEY[provider])}</PillButton> : undefined}>
      <Caption>{usageLine}</Caption>
      <PaymentRows {...part} managed />
      <PlanDetails {...part} />
    </MomentScreen>
  )
}

function UsageNotes({ status, translate }: Pick<ScreenPart, 'status' | 'translate'>) {
  const remaining = status.aiMessagesLimit - status.aiMessagesUsed
  return (
    <>
      {remaining <= AI_MESSAGE_COUNTER_THRESHOLD ? <Caption>{translate(remaining <= 0 ? 'shell.composer.limit.exhausted' : 'upgrade.billing.usage.nearLimit')}</Caption> : null}
      {status.aiMessagesPeriod === 'week' ? <Caption>{translate('shell.composer.limit.renewal')}</Caption> : null}
    </>
  )
}

function manageHintKey(provider: Provider): string {
  if (provider === 'play') return 'upgrade.billing.actions.managePlayHint'
  return provider === 'app_store' ? 'upgrade.appStore.manageHint' : 'upgrade.billing.actions.manageHint'
}

function PaymentRows({ provider, billing, summary, locale, state, onManage, t, displayPrice, managed = false }: Pick<ScreenPart, 'provider' | 'billing' | 'summary' | 'locale' | 'state' | 'onManage' | 't' | 'displayPrice'> & Readonly<{ managed?: boolean }>) {
  const blocked = state === 'portal-opening' || state === 'offline'
  const failed = state === 'portal-failed'
  const way = manageWay(provider)
  const price = provider === 'stripe' && billing ? planPrice(billing, t) : displayPrice ?? null
  const method = provider === 'stripe' ? billing?.paymentMethod : null
  return (
    <View>
      {summary.renewal ? <ListRow title={t(summary.renewalKey, { date: formatBillingDate(summary.renewal, locale) })} value={price ?? undefined} wrapValue readOnly /> : null}
      {method ? <ListRow title={t('upgrade.billing.payment.title')} description={t('upgrade.billing.payment.expires', { month: String(method.expMonth).padStart(2, '0'), year: method.expYear })} value={t('upgrade.billing.payment.card', { brand: method.brand.charAt(0).toUpperCase() + method.brand.slice(1), last4: method.last4 })} onClick={onManage} disabled={blocked || failed} accessibilityLabel={`${t('upgrade.billing.payment.title')}: ${t('upgrade.billing.payment.change')}`} /> : null}
      {way === 'iphone' ? <Caption>{t('upgrade.appStore.manageOnIphone')}</Caption> : null}
      {way === 'row' && !managed ? <ListRow title={t(failed ? 'upgrade.billing.retry' : MANAGE_KEY[provider])} trailing={<Icon name={provider === 'play' ? 'brand-google-play' : 'external-link'} size={20} />} disabled={blocked} onClick={onManage} /> : null}
      {way === 'row' && (failed || !managed) ? <ManageNote provider={provider} failed={failed} t={t} /> : null}
      {state === 'offline' ? <Caption>{t('upgrade.billing.offline')}</Caption> : null}
    </View>
  )
}

function ManageNote({ provider, failed, t }: Readonly<{ provider: Provider; failed: boolean; t: UpgradeTextFn }>) {
  if (!failed) return <Caption>{t(manageHintKey(provider))}</Caption>
  return <><ErrorText>{t(provider === 'stripe' ? 'upgrade.billing.portalFailed' : 'upgrade.billing.storeFailed')}</ErrorText><Caption>{t('upgrade.billing.portalFix')}</Caption></>
}

function PlanDetails({ provider, billing, locale, state, t }: ScreenPart) {
  return (
    <>
      <SectionHeading>{t('upgrade.included')}</SectionHeading>
      <HasList label={t('upgrade.included')} items={OUTCOMES.map((key) => t(`upgrade.outcomes.${key}`))} />
      {!!billing?.recentInvoices?.length && provider === 'stripe' ? <>
        <SectionHeading>{t('upgrade.billing.invoices.title')}</SectionHeading>
        <View>{billing.recentInvoices.map((invoice) => <InvoiceRow key={invoice.id} invoice={invoice} locale={locale} state={state} t={t} />)}</View>
      </> : null}
      <View style={{ height: 16 }} />
      <Caption>{t('upgrade.billing.actions.providerNote')}</Caption>
    </>
  )
}

function PlanPage(part: ScreenPart) {
  const { top, provider, billing, locale, usagePercent, status, summary, translate, state, t } = part
  const name = t(summary.nameKey)
  const weekly = status.aiMessagesPeriod === 'week'
  return (
    <PageScreen top={top} title={splitTitle(name.startsWith('Orbit') ? name : `Orbit ${name}`)} scene={{ act: 'perch', options: { target: 'lane', x: Math.max(0.04, usagePercent / 100), size: 0.46 } }}>
      <View style={{ gap: SPACING.s24 }}>
        <View style={{ height: 12 }} />
        <Lane value={usagePercent / 100} label={translate('upgrade.billing.usage.aiMessages')} left={translate(weekly ? 'upgrade.billing.usage.aiMessagesWeekly' : 'upgrade.billing.usage.aiMessages')} right={t('upgrade.billing.usage.aiMessagesOf', { used: status.aiMessagesUsed, limit: status.aiMessagesLimit })} />
        <UsageNotes status={status} translate={translate} />
        <Lead>{summary.badgeKey ? `${t(summary.badgeKey)}. ${part.body}` : part.body}</Lead>
        <PaymentRows provider={provider} billing={billing} summary={summary} locale={locale} state={state} onManage={part.onManage} t={t} displayPrice={part.displayPrice} />
      </View>
      <PlanDetails {...part} />
    </PageScreen>
  )
}

/** The subscription: the plan, the use of AI messages, the payment, the invoices and the way to manage it. A late payment and a lifetime plan are moments. */
export function BillingScreen(props: Readonly<BillingScreenProps>) {
  const { status, billing, locale, t } = props
  if (!status) return null
  const summary = subscriptionSummary(status, billing)
  const translate = createAstraAllowanceTranslator(t, status, locale)
  const body = translate(summary.bodyKey, { limit: status.aiMessagesLimit })
  const weeklyKey = status.aiMessagesPeriod === 'week' ? 'upgrade.billing.usage.aiMessagesWeekly' : 'upgrade.billing.usage.aiMessages'
  const usageLine = `${translate(weeklyKey)}: ${t('upgrade.billing.usage.aiMessagesOf', { used: status.aiMessagesUsed, limit: status.aiMessagesLimit })}`
  const part = { ...props, status, summary, body, usageLine, translate }
  if (status.isLifetimePro) return <LifetimeMoment {...part} />
  if (summary.badgeKey === 'upgrade.billing.plan.pastDue') return <LateMoment {...part} />
  return <PlanPage {...part} />
}
