import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { holdAccount } from '@/__tests__/support/account-change'
import { OnboardingActionsProvider, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }))
vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

const flow = en.onboarding.flow
const question = flow.guided.what.question.replace('|', ' ')

function actions(): OnboardingActions {
  return {
    createHabit: vi.fn(), updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(), createGoal: vi.fn(),
    setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: vi.fn(), finishOnboarding: vi.fn(),
  }
}

function mount(isLive: boolean) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <OnboardingActionsProvider actions={actions()} isLive={isLive}><OnboardingFlow /></OnboardingActionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
  useOnboardingDraftStore.setState({ introSeen: true, onboardingLocallyDone: false, habits: [] })
  holdAccount('user-1')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('the first question of the first habit', () => {
  it('holds the phrase in one limited field', () => {
    mount(false)
    expect(screen.getByLabelText(question, { selector: 'textarea' })).toHaveAttribute('maxlength', '100')
  })

  it('fills the phrase from a starter and shows it in the sentence', async () => {
    mount(false)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: flow.what.starterLabels.water })) })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(flow.what.starters.water.toLowerCase())
  })

  it('offers the account action to a signed-out person and keeps it out of a signed-in flow', () => {
    mount(false)
    expect(screen.getByRole('button', { name: flow.what.haveAccount })).toBeInTheDocument()
    cleanup()
    mount(true)
    expect(screen.queryByRole('button', { name: flow.what.haveAccount })).not.toBeInTheDocument()
  })

  it('exposes the parsed words through the marks label', () => {
    mount(false)
    fireEvent.change(screen.getByLabelText(question, { selector: 'textarea' }), { target: { value: 'Walk every day' } })
    expect(within(screen.getByRole('list', { name: flow.what.marksLabel })).getByText(/every/)).toBeInTheDocument()
  })
})
