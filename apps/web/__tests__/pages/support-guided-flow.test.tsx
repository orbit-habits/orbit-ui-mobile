import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { holdAccount } from '@/__tests__/support/account-change'
import SupportPage from '@/app/(app)/support/page'

const mocks = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), send: vi.fn(), online: true, completed: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => mocks.back }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { name: 'Ada', email: 'ada@example.com' } }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/lib/actions/support', () => ({ sendSupportMessage: (...args: unknown[]) => mocks.send(...args) }))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowCompleted: mocks.completed, captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

function stubMedia(reducedMotion: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reducedMotion && query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
}

function mount(locale: string, messages: typeof en) {
  return render(<NextIntlClientProvider locale={locale} messages={messages}><SupportPage /></NextIntlClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mocks.online = true
  mocks.send.mockResolvedValue(undefined)
  holdAccount('user-1')
})
afterEach(() => vi.unstubAllGlobals())

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const)('guided support request in $locale', ({ locale, messages }) => {
  describe.each([false, true])('reduced motion %s', (reducedMotion) => {
    it('says the sentence, takes the subject and the message on the desk, and closes with the page that the message arrived', async () => {
      stubMedia(reducedMotion)
      mount(locale, messages)
      expect(screen.getByText((content) => content.includes(messages.profile.help.lead))).toBeInTheDocument()
      expect(document.querySelector('[data-orbit-state]')).toBeNull()
      const options = [...document.querySelectorAll('[role="radio"]')].map((option) => option.textContent)
      expect(options).toEqual([messages.profile.support.subjects.problem.option, messages.profile.support.subjects.billing.option, messages.profile.support.subjects.account.option, messages.profile.support.subjects.other.option])
      fireEvent.click(screen.getByRole('radio', { name: messages.profile.support.subjects.billing.option }))

      const field = screen.getByRole('textbox', { name: messages.profile.support.message })
      expect(field).toHaveAttribute('name', 'message')
      fireEvent.click(screen.getByRole('button', { name: messages.profile.support.send }))
      expect(mocks.send).not.toHaveBeenCalled()
      expect(screen.getByText(messages.profile.support.messageRequired)).toBeInTheDocument()
      fireEvent.change(field, { target: { value: 'The walk went back to pending.' } })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.support.send })) })

      expect(mocks.send).toHaveBeenCalledOnce()
      expect(mocks.completed).toHaveBeenCalledWith('support_request', 2, false)
      expect(screen.getByRole('heading', { level: 1, name: messages.profile.support.success.replace('|', ' ') })).toBeInTheDocument()
      expect(screen.getByText(messages.profile.support.successHint.replace('{email}', 'ada@example.com'))).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: messages.common.done }))
      expect(mocks.push).not.toHaveBeenCalled()
      expect(mocks.back).toHaveBeenCalledWith('/profile')
    })
  })

  it('shows the failure page with the retry when sending fails, and sends the kept message again', async () => {
    stubMedia(false)
    mocks.send.mockRejectedValue(new Error('Failed'))
    mount(locale, messages)
    fireEvent.click(screen.getByRole('radio', { name: messages.profile.support.subjects.problem.option }))
    fireEvent.change(screen.getByRole('textbox', { name: messages.profile.support.message }), { target: { value: 'It broke.' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.support.send })) })
    expect(screen.getByRole('heading', { level: 1, name: messages.profile.help.failTitle.replace('|', ' ') })).toBeInTheDocument()
    expect(document.querySelector('[data-result-dialog]')).toBeNull()
    mocks.send.mockResolvedValue(undefined)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.support.retry })) })
    expect(mocks.send).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(mocks.send.mock.lastCall)).toContain('It broke.')
  })

  it('goes back to the kept message from the failure page, to change it before the next send', async () => {
    stubMedia(false)
    mocks.send.mockRejectedValue(new Error('Failed'))
    mount(locale, messages)
    fireEvent.click(screen.getByRole('radio', { name: messages.profile.support.subjects.problem.option }))
    fireEvent.change(screen.getByRole('textbox', { name: messages.profile.support.message }), { target: { value: 'It broke.' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.support.send })) })
    fireEvent.click(screen.getByRole('button', { name: messages.profile.support.editMessage }))
    expect(screen.getByRole('textbox', { name: messages.profile.support.message })).toHaveValue('It broke.')
    expect(screen.queryByRole('button', { name: messages.profile.support.retry })).not.toBeInTheDocument()
    expect(mocks.send).toHaveBeenCalledOnce()
  })

  it('keeps the words offline and states the reason', () => {
    stubMedia(false)
    mocks.online = false
    mount(locale, messages)
    fireEvent.click(screen.getByRole('radio', { name: messages.profile.support.subjects.other.option }))
    fireEvent.change(screen.getByRole('textbox', { name: messages.profile.support.message }), { target: { value: 'Later.' } })
    fireEvent.click(screen.getByRole('button', { name: messages.profile.support.send }))
    expect(screen.getByText(messages.profile.support.offlineReason)).toBeInTheDocument()
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('keeps the message when the subject changes', () => {
    stubMedia(false)
    mount(locale, messages)
    fireEvent.click(screen.getByRole('radio', { name: messages.profile.support.subjects.problem.option }))
    fireEvent.change(screen.getByRole('textbox', { name: messages.profile.support.message }), { target: { value: 'Kept.' } })
    fireEvent.click(screen.getByRole('radio', { name: messages.profile.support.subjects.account.option }))
    expect(screen.getByRole('radio', { name: messages.profile.support.subjects.account.option })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('textbox', { name: messages.profile.support.message })).toHaveValue('Kept.')
  })
})
