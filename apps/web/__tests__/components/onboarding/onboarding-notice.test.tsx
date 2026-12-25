import { act, cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { OnboardingActionsProvider, useBufferOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }))

function Visit() {
  return <OnboardingActionsProvider actions={useBufferOnboardingActions()} isLive={false}><OnboardingFlow /></OnboardingActionsProvider>
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ error: 'An unexpected error occurred.' }, { status: 500 })))
  useOnboardingDraftStore.setState({ introSeen: true, onboardingLocallyDone: false, habits: [] })
  useAppToastStore.setState({ currentToast: null, queue: [] })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('floats a message over the first page, so the page gives it no room', async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC"><Visit /></NextIntlClientProvider></QueryClientProvider>)
  await act(async () => { await vi.dynamicImportSettled() })
  expect(screen.queryByText(/unexpected error/i)).toBeNull()

  act(() => { useAppToastStore.getState().showError(ptBR.toast.errors.server) })
  const message = await screen.findByText(ptBR.toast.errors.server)
  expect(message.closest('[data-toast-page-host]')).toHaveClass('fixed')
})
