import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { focusedPeriodMetricsFixture, focusedPeriodTotalFixture } from '@orbit/shared/test-support/chat-fixtures'
import { MetricsCard } from '@/components/chat/metrics-card'
import { PeriodTotalCard } from '@/components/chat/period-total-card'

function mount(card: Parameters<typeof PeriodTotalCard>[0]['card'], locale: 'en' | 'pt-BR') {
  return render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC"><PeriodTotalCard card={card} /></NextIntlClientProvider>)
}

describe('a period total', () => {
  it.each(['en', 'pt-BR'] as const)('names the one habit that it counts in %s', (locale) => {
    mount({ ...focusedPeriodTotalFixture, habitId: '00000000-0000-4000-8000-000000000001', habitTitle: 'Water' }, locale)
    expect(screen.getByText('Water')).toBeVisible()
  })


  it.each(['en', 'pt-BR'] as const)('keeps the habit when a refresh draws the total as progress in %s', (locale) => {
    const messages = locale === 'en' ? en : ptBR
    render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><MetricsCard metricsCard={{ period: 'week', periodMetrics: focusedPeriodMetricsFixture,
      completionRate: 80, totalCompletions: 12, totalScheduled: 10, activeDays: 9, currentStreak: 2, bestStreak: 4, hasData: true,
      surfaceId: 'progress', habitId: null, habitTitle: 'Water' }} /></NextIntlClientProvider>)
    expect(screen.getByRole('heading', { name: messages.chat.metrics.habitTitle.replace('{name}', 'Water') })).toBeVisible()
  })
})
