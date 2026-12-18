import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { API } from '@orbit/shared/api'
import { holdAccount } from '@/__tests__/support/account-change'
import { OnboardingActionsProvider, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }))
vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

const flow = en.onboarding.flow
const water = flow.what.starters.water
const answer = (emoji: string) => ({ emoji, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })

function actions(): OnboardingActions {
  return {
    createHabit: vi.fn(), updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(), createGoal: vi.fn(),
    setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: vi.fn(), finishOnboarding: vi.fn(),
  }
}

function holdTransport() {
  const held: { title: string; release: (value: unknown) => void }[] = []
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname
    if (path === API.onboarding.challenge) return Promise.resolve(Response.json({ challenge: 'server-challenge', expiresAtUtc: '2099-01-01T00:00:00Z' }))
    if (path === API.onboarding.install) return Promise.resolve(Response.json({ installId: 'signed-install', expiresAtUtc: '2099-01-01T00:00:00Z' }))
    if (path !== API.onboarding.suggestSetup) return Promise.reject(new Error(`Unexpected request: ${path}`))
    const { title } = JSON.parse(init?.body as string) as { title: string }
    return new Promise<Response>((resolve) => { held.push({ title, release: (value) => resolve(Response.json(value)) }) })
  })
  const requests = (title: string) => held.filter((request) => request.title === title)
  return {
    count: (title: string) => requests(title).length,
    release: (title: string, value: unknown) => act(async () => { requests(title)[0]!.release(value) }),
  }
}

function renderFlow() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <OnboardingActionsProvider actions={actions()} isLive={false}><OnboardingFlow guided /></OnboardingActionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
}

const goBack = () => fireEvent.click(screen.getByRole('button', { name: flow.back }))
const tapWater = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: flow.what.starterLabels.water })) })

async function expectSummaryEmoji(value: string) {
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(flow.guided.summary.question)
    const emoji = within(screen.getByRole('group', { name: flow.guided.summary.question })).getByRole('button', { name: en.habits.form.emojiOpenPicker })
    expect(emoji).toHaveTextContent(value)
    expect(emoji.querySelector('[data-emoji-well]')).toHaveAttribute('data-proposed')
  })
}

describe('a starter tapped while Orbit reads', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site-key')
    vi.stubGlobal('turnstile', {
      render: (_container: HTMLElement, options: { callback: (token: string) => void }) => { options.callback('proof'); return 'widget' },
      reset: vi.fn(),
      remove: vi.fn(),
    })
    useOnboardingDraftStore.setState({ introSeen: true, onboardingLocallyDone: false, habits: [] })
    holdAccount('user-1')
  })
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('gets its own proposal when the signed-out read of the first phrase is still open', async () => {
    const transport = holdTransport()
    renderFlow()
    fireEvent.change(screen.getByLabelText(flow.guided.what.question, { selector: 'textarea' }), { target: { value: 'Walk' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: flow.continue })) })
    await waitFor(() => expect(transport.count('Walk')).toBe(1))
    goBack()
    await tapWater()
    await waitFor(() => expect(transport.count(water)).toBe(1))
    await transport.release('Walk', answer('🚶'))
    await transport.release(water, answer('💧'))
    await expectSummaryEmoji('💧')
  })

  it('keeps the open read when the same starter is tapped again', async () => {
    const transport = holdTransport()
    renderFlow()
    await tapWater()
    await waitFor(() => expect(transport.count(water)).toBe(1))
    goBack()
    await tapWater()
    await transport.release(water, answer('💧'))
    await expectSummaryEmoji('💧')
    expect(transport.count(water)).toBe(1)
  })
})
