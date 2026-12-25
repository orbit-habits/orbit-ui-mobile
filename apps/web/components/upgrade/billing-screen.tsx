'use client'

import type { ReactNode } from 'react'
import type { useTranslations } from 'next-intl'
import type { BillingDetails, BillingInvoice, BillingPaymentMethod } from '@orbit/shared/types/subscription'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import { AI_MESSAGE_COUNTER_THRESHOLD } from '@orbit/shared/chat'
import { createAstraAllowanceTranslator, formatLocaleDate, subscriptionSummary, type AstraAllowance, type SubscriptionScreenState } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { Caption, ErrorText, Lead, SectionHeading } from '@/components/kit/words'
import { Icon } from '@/components/ui/icon'
import { PillButton } from '@/components/ui/pill-button'
import { ListRow } from '@/components/ui/list-row'
import { formatPrice } from '@/hooks/use-subscription-plans'
import { HasList } from './has-list'
import { formatBillingDate } from './styles'

type Translate = ReturnType<typeof useTranslations>
type Provider = 'stripe' | 'play' | 'app_store'
const OUTCOMES = ['astra', 'calendar', 'retrospective', 'noticing'] as const
const MANAGE_KEY = { stripe: 'upgrade.billing.actions.manage', play: 'upgrade.billing.actions.managePlay', app_store: 'upgrade.appStore.manage' } as const

function planPrice(billing: BillingDetails, t: Translate): string | null {
  if (!billing.currency || (billing.interval !== 'monthly' && billing.interval !== 'yearly')) return null
  const price = formatPrice(billing.amountPerPeriod, billing.currency)
  if (billing.billedAmountPerPeriod != null && billing.billedAmountPerPeriod !== billing.amountPerPeriod) {
    const charge = formatPrice(billing.billedAmountPerPeriod, billing.currency)
    return `${t(billing.interval === 'yearly' ? 'upgrade.billing.plan.yearlyCharge' : 'upgrade.billing.plan.monthlyCharge', { price: charge })} · ${t('upgrade.billing.plan.planReference', { price })}`
  }
  return t(billing.interval === 'yearly' ? 'upgrade.billing.plan.yearlyPrice' : 'upgrade.billing.plan.monthlyPrice', { price })
}

function invoiceRow(invoice: BillingInvoice, locale: string, state: SubscriptionScreenState, t: Translate) {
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
    return <ListRow key={invoice.id} {...row} chevron={false} action={{ icon: 'download', label: t('upgrade.billing.invoices.downloadDated', { date: formatBillingDate(invoice.date, locale) }), onPress: () => globalThis.open(url, '_blank', 'noopener,noreferrer') }} />
  }
  return <ListRow key={invoice.id} {...row} readOnly />
}

function Usage({ status, percent, t, locale }: Readonly<{ status: SubscriptionStatus & AstraAllowance; percent: number; t: Translate; locale: string }>) {
  const translate = createAstraAllowanceTranslator(t, status, locale)
  const remaining = status.aiMessagesLimit - status.aiMessagesUsed
  const near = remaining <= AI_MESSAGE_COUNTER_THRESHOLD
  const weekly = status.aiMessagesPeriod === 'week'
  return (
    <fieldset className="min-w-0 k-goal" aria-label={translate('upgrade.billing.usage.aiMessages')}>
      <span className="k-lane k-plain" data-scene="lane" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={translate('upgrade.billing.usage.aiMessages')}><i style={{ '--go': percent / 100 } as React.CSSProperties} /></span>
      <small>{translate(weekly ? 'upgrade.billing.usage.aiMessagesWeekly' : 'upgrade.billing.usage.aiMessages')}<span>{t('upgrade.billing.usage.aiMessagesOf', { used: status.aiMessagesUsed, limit: status.aiMessagesLimit })}</span></small>
      {near ? <Caption>{translate(remaining <= 0 ? 'shell.composer.limit.exhausted' : 'upgrade.billing.usage.nearLimit')}</Caption> : null}
      {weekly ? <Caption>{translate('shell.composer.limit.renewal')}</Caption> : null}
    </fieldset>
  )
}

function Manage({ provider, state, onManage, t }: Readonly<{ provider: Provider; state: SubscriptionScreenState; onManage: () => void; t: Translate }>) {
  if (provider === 'app_store') return <Caption>{t('upgrade.appStore.manageOnIphone')}</Caption>
  const failed = state === 'portal-failed'
  const blocked = ['portal-opening', 'offline'].includes(state)
  return (
    <>
      <ListRow title={t(failed ? 'upgrade.billing.retry' : MANAGE_KEY[provider])} trailing={<Icon name={provider === 'play' ? 'brand-google-play' : 'external-link'} size={20} />} disabled={blocked} onClick={onManage} />
      {failed ? null : <Caption>{t(provider === 'play' ? 'upgrade.billing.actions.managePlayHint' : 'upgrade.billing.actions.manageHint')}</Caption>}
      <ManageState provider={provider} state={state} t={t} />
    </>
  )
}

function ManageState({ provider, state, t }: Readonly<{ provider: Provider; state: SubscriptionScreenState; t: Translate }>) {
  return (
    <>
      <div role="alert">{state === 'portal-failed' ? <><ErrorText>{t(provider === 'stripe' ? 'upgrade.billing.portalFailed' : 'upgrade.billing.storeFailed')}</ErrorText><Caption>{t('upgrade.billing.portalFix')}</Caption></> : null}</div>
      {state === 'offline' ? <Caption>{t('upgrade.billing.offline')}</Caption> : null}
    </>
  )
}

export interface BillingScreenProps {
  top: ReactNode
  provider: Provider
  state: SubscriptionScreenState
  status: (SubscriptionStatus & AstraAllowance) | null
  billing: BillingDetails | null
  locale: string
  usagePercent: number
  onManage: () => void
  onDone: () => void
  t: Translate
}

interface BillingRestProps {
  managed?: boolean
  summary: ReturnType<typeof subscriptionSummary>
  price: string | null
  method: BillingPaymentMethod | null | undefined
  billing: BillingScreenProps['billing']
  provider: Provider
  state: SubscriptionScreenState
  locale: string
  onManage: () => void
  t: Translate
}

function BillingRest({ managed = false, summary, price, method, billing, provider, state, locale, onManage, t }: Readonly<BillingRestProps>) {
  return (
    <>
      <div className="k-s28" />
      <div className="k-group">
        {summary.renewal ? <ListRow title={t(summary.renewalKey, { date: formatBillingDate(summary.renewal, locale) })} value={price ?? undefined} wrapValue readOnly /> : null}
        {method ? <ListRow title={method.brand.charAt(0).toUpperCase() + method.brand.slice(1)} value={`•••• ${method.last4}`} description={t('upgrade.billing.payment.expires', { month: String(method.expMonth).padStart(2, '0'), year: method.expYear })} onClick={onManage} disabled={['portal-failed', 'portal-opening', 'offline'].includes(state)} accessibilityLabel={`${t('upgrade.billing.payment.title')}: ${t('upgrade.billing.payment.change')}`} /> : null}
        {managed ? null : <Manage provider={provider} state={state} onManage={onManage} t={t} />}
      </div>
      <SectionHeading>{t('upgrade.included')}</SectionHeading>
      <HasList label={t('upgrade.included')} items={OUTCOMES.map((key) => t(`upgrade.outcomes.${key}`))} />
      {billing?.recentInvoices?.length ? <><SectionHeading>{t('upgrade.billing.invoices.title')}</SectionHeading><div className="k-group">{billing.recentInvoices.map((invoice) => invoiceRow(invoice, locale, state, t))}</div></> : null}
      <div className="k-s16" />
      <Caption>{t('upgrade.billing.actions.providerNote')}</Caption>
    </>
  )
}

/** The subscription: the plan, the use of AI messages, the payment, the invoices and the way to manage it. A late payment and a lifetime plan are moments. */
export function BillingScreen({ top, provider, state, status, billing, locale, usagePercent, onManage, onDone, t }: Readonly<BillingScreenProps>) {
  const wide = useIsWideDesktop()
  if (!status) return null
  const summary = subscriptionSummary(status, billing)
  const translate = createAstraAllowanceTranslator(t, status, locale)
  const body = translate(summary.bodyKey, { limit: status.aiMessagesLimit })
  const usageLine = `${translate(status.aiMessagesPeriod === 'week' ? 'upgrade.billing.usage.aiMessagesWeekly' : 'upgrade.billing.usage.aiMessages')}: ${t('upgrade.billing.usage.aiMessagesOf', { used: status.aiMessagesUsed, limit: status.aiMessagesLimit })}`
  const manage = <PillButton disabled={['portal-opening', 'offline'].includes(state)} loading={state === 'portal-opening'} onClick={onManage}>{t(MANAGE_KEY[provider])}</PillButton>
  if (status.isLifetimePro) {
    return <MomentScreen paper="moment" top={top} title={t('pro.life.title')} max={44} line={body} scene={{ act: 'system', options: { target: 'sky', size: 1.25 } }} ways={<PillButton onClick={onDone}>{t('common.done')}</PillButton>}><Caption>{usageLine}</Caption></MomentScreen>
  }
  const price = provider === 'stripe' && billing ? planPrice(billing, t) : null
  const method: BillingPaymentMethod | null | undefined = provider === 'stripe' ? billing?.paymentMethod : null
  const late = summary.badgeKey === 'upgrade.billing.plan.pastDue'
  const rest = <BillingRest managed={late} summary={summary} price={price} method={method} billing={billing} provider={provider} state={state} locale={locale} onManage={onManage} t={t} />
  if (late) {
    return (
      <MomentScreen top={top} title={t('pro.late.title')} line={body} scene={{ act: 'tumble', options: { target: 'sky' } }} ways={provider === 'app_store' ? <Caption>{t('upgrade.appStore.manageOnIphone')}</Caption> : manage}>
        <Caption>{usageLine}</Caption>
        {provider === 'app_store' ? null : <ManageState provider={provider} state={state} t={t} />}
        {rest}
      </MomentScreen>
    )
  }
  const name = t(summary.nameKey)
  return (
    <PageScreen top={top} side={wide ? rest : undefined} title={splitTitle(name.startsWith('Orbit') ? name : `Orbit ${name}`)} scene={{ act: 'perch', options: { target: 'lane', x: Math.max(0.04, usagePercent / 100), size: 0.46 } }}>
      <div className="k-s16" />
      <Usage status={status} percent={usagePercent} t={t} locale={locale} />
      <div className="k-s28" />
      <Lead>{summary.badgeKey ? `${t(summary.badgeKey)}. ${body}` : body}</Lead>
      {wide ? null : rest}
    </PageScreen>
  )
}
