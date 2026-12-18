import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { holdAccount } from '@/__tests__/support/account-change'

const mocks = vi.hoisted(() => ({ action: vi.fn(), createHabit: vi.fn(), recordCompletion: vi.fn(), finishOnboarding: vi.fn() }))

vi.mock('@/app/actions/onboarding', () => ({ requestAnonymousOnboarding: mocks.action }))
vi.mock('@/components/auth/turnstile-widget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string) => void }) => { React.useEffect(() => onToken('proof'), [onToken]); return null },
}))
vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-push-notification-preferences', () => ({
  usePushNotificationPreferences: () => ({ supported: true, permission: 'default', status: 'not-registered' }),
  subscribeToPushNotifications: vi.fn(),
  requestWebPushPermission: vi.fn(),
}))
vi.mock('@/lib/actions/profile', () => ({ updateTimezone: vi.fn() }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))

import { OnboardingActionsProvider, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const flow = en.onboarding.flow
const answer = (emoji: string) => ({ emoji, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })

function actions(): OnboardingActions {
  return {
    createHabit: mocks.createHabit, updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(), createGoal: vi.fn(),
    setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: mocks.recordCompletion, finishOnboarding: mocks.finishOnboarding,
  }
}

function holdTransport() {
  const held = new Map<string, (value: unknown) => void>()
  mocks.action.mockImplementation(async (operation: string, body: { title?: string }) => {
    const respond = (data: unknown) => ({ ok: true, data: { body: data, installId: 'rotated-install' } })
    if (operation === 'challenge') return respond({ challenge: 'server-challenge', expiresAtUtc: '2099-01-01T00:00:00Z' })
    if (operation === 'install') return respond({ installId: 'signed-install', expiresAtUtc: '2099-01-01T00:00:00Z' })
    return new Promise((resolve) => { held.set(String(body.title), (value) => resolve(respond(value))) })
  })
  return {
    opened: (title: string) => held.has(title),
    release: (title: string, value: unknown) => act(async () => { held.get(title)!(value) }),
  }
}

describe('a starter tapped while Orbit reads', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site-key')
    useOnboardingDraftStore.setState({ introSeen: true, onboardingLocallyDone: false, habits: [] })
    holdAccount('user-1')
  })
  afterEach(() => { cleanup(); vi.unstubAllEnvs() })

  it('gets its own proposal when the signed-out read of the first phrase is still open', async () => {
    const transport = holdTransport()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <OnboardingActionsProvider actions={actions()} isLive={false}><OnboardingFlow guided /></OnboardingActionsProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    )
    fireEvent.change(screen.getByLabelText(flow.guided.what.question, { selector: 'textarea' }), { target: { value: 'Walk' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: flow.continue })) })
    await waitFor(() => expect(transport.opened('Walk')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: flow.back }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: flow.what.starterLabels.water })) })
    await waitFor(() => expect(transport.opened(flow.what.starters.water)).toBe(true))
    await transport.release('Walk', answer('🚶'))
    await transport.release(flow.what.starters.water, answer('💧'))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(flow.guided.summary.question)
    const emoji = within(screen.getByRole('group', { name: flow.guided.summary.question })).getByRole('button', { name: en.habits.form.emojiOpenPicker })
    expect(emoji).toHaveTextContent('💧')
    expect(emoji.querySelector('[data-emoji-well]')).toHaveAttribute('data-proposed')
  })
})
