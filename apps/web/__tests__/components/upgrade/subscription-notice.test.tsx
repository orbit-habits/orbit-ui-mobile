import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { createTranslator, NextIntlClientProvider, useTranslations } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import { SubscriptionNotice } from '@/components/upgrade/subscription-notice'

const status: SubscriptionStatus = {
  plan: 'free', hasProAccess: false, isTrialActive: false, trialEndsAt: null,
  planExpiresAt: null, aiMessagesUsed: 2, aiMessagesLimit: 7, isLifetimePro: false,
  subscriptionInterval: null, source: null, lapseReason: 'payment_failed',
  subscriptionEndedAtUtc: '2026-08-01T00:00:00Z',
}
const tr = createTranslator({ locale: 'en', messages: en })

function Notice({ onResubscribe, onStayFree = vi.fn(), value }: Readonly<{ onResubscribe?: () => void; onStayFree?: () => void; value: SubscriptionStatus | null }>) {
  const t = useTranslations()
  return <SubscriptionNotice top={null} status={value} locale="en" onResubscribe={onResubscribe} onStayFree={onStayFree} t={t} />
}

function renderNotice(value: SubscriptionStatus | null = status, handlers: { onResubscribe?: () => void; onStayFree?: () => void } = {}) {
  const tree = (next: SubscriptionStatus | null) => <NextIntlClientProvider locale="en" messages={en}><Notice value={next} {...handlers} /></NextIntlClientProvider>
  const view = render(tree(value))
  return { ...view, show: (next: SubscriptionStatus | null) => view.rerender(tree(next)) }
}

describe('lapsed subscription notice', () => {
  it('lists each lost entitlement separately with the current message allowance', () => {
    renderNotice()
    const rows = within(screen.getByRole('list', { name: en.upgrade.included })).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent(tr('upgrade.billing.lapsed.lostMessages', { limit: 7 }))
    expect(rows[1]).toHaveTextContent(en.upgrade.billing.lapsed.lostCalendar)
    expect(rows[2]).toHaveTextContent(en.upgrade.billing.lapsed.lostRetrospective)
  })

  it.each([0, 4, 5])('omits usage and capacity notices at %i of 5 messages', (aiMessagesUsed) => {
    renderNotice({ ...status, aiMessagesUsed, aiMessagesLimit: 5 })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.billing.lapsed.title)
    expect(screen.getByText(tr('upgrade.billing.lapsed.lostMessages', { limit: 5 }))).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.queryByText(en.upgrade.billing.usage.title)).not.toBeInTheDocument()
    expect(screen.queryByText(en.upgrade.billing.usage.nearLimit)).not.toBeInTheDocument()
  })

  it('keeps the way to subscribe again and the way to stay free', () => {
    const onResubscribe = vi.fn()
    const onStayFree = vi.fn()
    renderNotice(status, { onResubscribe, onStayFree })
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.billing.lapsed.action }))
    expect(onResubscribe).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: en.trial.expired.continueFree }))
    expect(onStayFree).toHaveBeenCalledTimes(1)
  })

  it('offers only the stay free way when there is nothing to subscribe to', () => {
    renderNotice()
    expect(screen.queryByRole('button', { name: en.upgrade.billing.lapsed.action })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.trial.expired.continueFree })).toBeInTheDocument()
  })

  it('explains a payment lapse and recovery with or without a date, withholding nonactionable reasons', () => {
    const { show } = renderNotice()
    expect(document.querySelectorAll('.k-cap')).toHaveLength(2)
    expect(document.querySelector('.k-cap')).toHaveTextContent(/(Jul 31|Aug 1), 2026/)
    expect(screen.getByText(en.upgrade.billing.lapsed.paymentFix)).toBeInTheDocument()
    show({ ...status, subscriptionEndedAtUtc: null })
    expect(screen.getByText(en.upgrade.billing.lapsed.paymentFix)).toBeInTheDocument()
    expect(screen.getByText(en.upgrade.billing.paymentIssue.title)).toBeInTheDocument()
    for (const lapseReason of ['canceled', 'expired', null] as const) {
      show({ ...status, lapseReason })
      expect(document.querySelector('.k-cap')).toHaveTextContent(/(Jul 31|Aug 1), 2026/)
      expect(screen.queryByText(en.upgrade.billing.lapsed.paymentFix)).not.toBeInTheDocument()
      expect(within(document.body).queryByText(en.upgrade.billing.paymentIssue.title)).not.toBeInTheDocument()
    }
  })

  it('shows nothing when Pro is active or no lapse is recorded', () => {
    const { show, container } = renderNotice({ ...status, hasProAccess: true })
    expect(container).toBeEmptyDOMElement()
    show({ ...status, lapseReason: null, subscriptionEndedAtUtc: null })
    expect(container).toBeEmptyDOMElement()
  })
})
