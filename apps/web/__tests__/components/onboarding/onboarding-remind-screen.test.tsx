import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { OnboardingRemindScreen } from '@/components/onboarding/onboarding-moments'
import type { GuidedOnboardingProps } from '@/components/onboarding/guided-onboarding-flow'

const flow = en.onboarding.flow
const KEYS = {
  denied: ['deniedBody', 'deniedSignedOutBody'],
  refused: ['refusedBody', 'refusedSignedOutBody'],
  unsupported: ['unsupportedBody', 'unsupportedSignedOutBody'],
  failed: ['failedBody', 'failedSignedOutBody'],
} as const

function mount(state: string, { isLive = true, dueTime = '18:00', locale = 'en', uses24HourClock = false }: { isLive?: boolean; dueTime?: string; locale?: 'en' | 'pt-BR'; uses24HourClock?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ uses24HourClock }))
  const props = { reminderState: state, reminderDecision: 'idle', isLive, schedule: { dueTime }, onAllow: vi.fn(), onContinueWithout: vi.fn() } as unknown as GuidedOnboardingProps
  const t = (key: string, values?: Record<string, string>) => {
    const messages = (locale === 'en' ? en : ptBR) as unknown as Record<string, unknown>
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages) as string
    return values ? text.replace(/\{(\w+)\}/g, (_match, name: string) => values[name] ?? '') : text
  }
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC">
        <OnboardingRemindScreen props={props} top={null} t={t as never} onEdit={vi.fn()} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
}

afterEach(() => cleanup())

describe('the reminder step', () => {
  it.each([
    ['pt-BR', false, '5:45 PM', '17:45'],
    ['en', true, '17:45', '5:45 PM'],
  ] as const)('shows the reminder time with %s and the saved clock', (locale, uses24HourClock, expected, excluded) => {
    mount('ask', { locale, uses24HourClock })
    const title = screen.getByRole('heading', { level: 1 })
    expect(title).toHaveTextContent(expected)
    expect(title).not.toHaveTextContent(excluded)
  })

  it.each(Object.entries(KEYS))('never tells a signed-out run that the %s habit is saved to an account', (state, [liveBody, signedOutBody]) => {
    const text = flow.remind as Record<string, string>
    mount(state, { isLive: false })
    expect(screen.getByText(text[signedOutBody!]!)).toBeInTheDocument()
    expect(screen.queryByText(text[liveBody!]!)).toBeNull()
    cleanup()
    mount(state, { isLive: true })
    expect(screen.getByText(text[liveBody!]!)).toBeInTheDocument()
  })

  it('keeps one body for a schedule gap, which claims nothing about storage', () => {
    mount('no-day', { isLive: false, dueTime: '07:00' })
    expect(screen.getByText(flow.remind.noDayBody)).toBeInTheDocument()
    cleanup()
    mount('no-time', { isLive: false, dueTime: '' })
    expect(screen.getByText(flow.remind.noTimeBody)).toBeInTheDocument()
  })

  it('never promises a reminder to a habit with no day of its own', () => {
    mount('no-day', { dueTime: '07:00' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(flow.remind.noDayTitle)
    expect(screen.getByText(flow.remind.noDayBody)).toBeInTheDocument()
    expect(screen.queryByText(flow.remind.fine)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: flow.remind.setDays })).toBeInTheDocument()
  })
})
