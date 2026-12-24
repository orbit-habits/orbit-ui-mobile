import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Profile } from '@orbit/shared/types/profile'
import { motionPresets } from '@orbit/shared/theme'
import { holdAccount } from '@/__tests__/support/account-change'
import { useOnboardingHold } from '@/stores/onboarding-hold'

const mocks = vi.hoisted(() => ({
  push: vi.fn(), refresh: vi.fn(), resetAccount: vi.fn(), requestDeletion: vi.fn(), online: true,
  completed: vi.fn(), event: vi.fn(), resetQueries: vi.fn(async () => {}),
}))
vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }))
vi.mock('@tanstack/react-query', async (importOriginal) => ({ ...await importOriginal<typeof import('@tanstack/react-query')>(), useQueryClient: () => ({}) }))
vi.mock('@orbit/shared/query', async (importOriginal) => ({ ...await importOriginal<typeof import('@orbit/shared/query')>(), resetAccountQueries: mocks.resetQueries }))
vi.mock('@/lib/actions/profile', () => ({ resetAccount: (...args: unknown[]) => mocks.resetAccount(...args) }))
vi.mock('@/lib/actions/auth', () => ({ requestDeletion: (...args: unknown[]) => mocks.requestDeletion(...args) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowCompleted: mocks.completed, captureGuidedFlowEvent: mocks.event }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

import { DeleteAccountModal } from '@/app/(app)/profile/_components/delete-account-modal'
import { FreshStartModal } from '@/app/(app)/profile/_components/fresh-start-modal'

const plain = (text: string) => text.replace('|', ' ')
const locales = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const
const reducedMotionCases = [false, true] as const

function stubMedia(reducedMotion: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reducedMotion && query.includes('prefers-reduced-motion'),
    media: query, addEventListener: () => {}, removeEventListener: () => {},
  }))
}

function withIntl(locale: string, messages: typeof en, node: React.ReactNode) {
  return <NextIntlClientProvider locale={locale} messages={messages}>{node}</NextIntlClientProvider>
}

const proProfile = { hasProAccess: true, planExpiresAt: '2999-01-01T00:00:00Z', billingProvider: 'app_store', subscriptionSource: null, email: 'ada@example.com' } as unknown as Profile

beforeEach(() => {
  vi.clearAllMocks()
  mocks.online = true
  mocks.resetAccount.mockResolvedValue(undefined)
  mocks.requestDeletion.mockResolvedValue(undefined)
  holdAccount('user-1')
})
afterEach(() => vi.unstubAllGlobals())

describe.each(locales)('fresh start flow in $locale', ({ locale, messages }) => {
  describe.each(reducedMotionCases)('reduced motion %s', (reducedMotion) => {
    beforeEach(() => stubMedia(reducedMotion))

    it('asks what goes and what stays, then takes the typed confirmation and closes with the Parado result dialog', async () => {
      const onOpenChange = vi.fn()
      render(withIntl(locale, messages, <FreshStartModal open onOpenChange={onOpenChange} />))
      expect(screen.getByRole('heading', { level: 1, name: plain(messages.profile.freshStart.question) })).toBeInTheDocument()
      expect(screen.getByText(messages.profile.freshStart.deleteHabits)).toBeInTheDocument()
      expect(screen.getByText(messages.profile.freshStart.preserveAccount)).toBeInTheDocument()
      expect(document.querySelector('[data-orbit-state]')).toBeNull()
      expect(document.querySelector('[data-flow-screen-motion]')?.getAttribute('data-enter-duration')).toBe(String(reducedMotion ? motionPresets['route-push'].reducedMotion.enterDuration : motionPresets['route-push'].enterDuration))
      fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))

      expect(screen.getByRole('heading', { level: 1, name: plain(messages.profile.freshStart.confirmHeading) })).toBeInTheDocument()
      const field = screen.getByLabelText(messages.profile.freshStart.confirmInstruction)
      fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.deleteData }))
      expect(mocks.resetAccount).not.toHaveBeenCalled()
      fireEvent.change(field, { target: { value: 'orbit' } })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.deleteData })) })

      expect(mocks.resetAccount).toHaveBeenCalledOnce()
      expect(mocks.completed).toHaveBeenCalledWith('fresh_start', 2, false)
      expect(screen.getByRole('heading', { level: 1, name: plain(messages.profile.fresh.doneTitle) })).toBeInTheDocument()
      expect(screen.getByText(messages.result.account.freshStart)).toBeInTheDocument()
      expect(useOnboardingHold.getState().held, 'the API turned the first start back on, and it stays closed behind the clean page').toBe(true)
      fireEvent.click(screen.getByRole('button', { name: messages.result.account.openToday }))
      expect(useOnboardingHold.getState().held, 'the first start opens when the person leaves the clean page').toBe(false)
      expect(mocks.push).toHaveBeenCalledWith('/')
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })

  it('keeps the confirmation step open with the failure text when the reset fails', async () => {
    stubMedia(false)
    mocks.resetAccount.mockRejectedValue(new Error('Failed'))
    render(withIntl(locale, messages, <FreshStartModal open onOpenChange={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))
    fireEvent.change(screen.getByLabelText(messages.profile.freshStart.confirmInstruction), { target: { value: 'ORBIT' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.deleteData })) })
    expect(screen.getByRole('alert')).toHaveTextContent(messages.profile.freshStart.errorGeneric)
    expect(document.querySelector('[data-result-dialog]')).toBeNull()
  })

  it('blocks the reset offline with the reason', () => {
    stubMedia(false)
    mocks.online = false
    render(withIntl(locale, messages, <FreshStartModal open onOpenChange={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))
    fireEvent.change(screen.getByLabelText(messages.profile.freshStart.confirmInstruction), { target: { value: 'ORBIT' } })
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.deleteData }))
    expect(screen.getByText(messages.profile.freshStart.offlineReason)).toBeInTheDocument()
    expect(mocks.resetAccount).not.toHaveBeenCalled()
  })

  it('closes on Escape while the reset runs, and never steps back to the lists in the middle of the deletion', async () => {
    stubMedia(false)
    let finishReset!: () => void
    mocks.resetAccount.mockReturnValue(new Promise<void>((resolve) => { finishReset = resolve }))
    const onOpenChange = vi.fn()
    function Harness() {
      const [open, setOpen] = useState(true)
      return <FreshStartModal open={open} onOpenChange={(next) => { onOpenChange(next); setOpen(next) }} />
    }
    render(withIntl(locale, messages, <Harness />))
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))
    fireEvent.change(screen.getByLabelText(messages.profile.freshStart.confirmInstruction), { target: { value: 'ORBIT' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.deleteData })) })
    expect(mocks.resetAccount).toHaveBeenCalledOnce()

    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }) })

    expect(screen.queryByRole('heading', { level: 1, name: plain(messages.profile.freshStart.question) })).not.toBeInTheDocument()
    expect(onOpenChange).toHaveBeenCalledWith(false)
    await act(async () => { finishReset() })
  })

  it('opens on the lists again, with no result, when the reset lands after a close during the request', async () => {
    stubMedia(false)
    let finishReset!: () => void
    mocks.resetAccount.mockReturnValue(new Promise<void>((resolve) => { finishReset = resolve }))
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>reopen</button>
          <FreshStartModal open={open} onOpenChange={setOpen} />
        </>
      )
    }
    render(withIntl(locale, messages, <Harness />))
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))
    fireEvent.change(screen.getByLabelText(messages.profile.freshStart.confirmInstruction), { target: { value: 'ORBIT' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.deleteData })) })
    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }) })
    await act(async () => { finishReset() })

    fireEvent.click(screen.getByRole('button', { name: 'reopen' }))

    expect(document.querySelector('[data-result-dialog]')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: plain(messages.profile.freshStart.question) })).toBeInTheDocument()
  })

  it('steps back to the lists on Escape from the confirmation while no reset runs', async () => {
    stubMedia(false)
    const onOpenChange = vi.fn()
    render(withIntl(locale, messages, <FreshStartModal open onOpenChange={onOpenChange} />))
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))
    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }) })
    expect(screen.getByRole('heading', { level: 1, name: plain(messages.profile.freshStart.question) })).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('goes back to the lists from the confirmation and keeps the typed text', () => {
    stubMedia(false)
    render(withIntl(locale, messages, <FreshStartModal open onOpenChange={vi.fn()} />))
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))
    fireEvent.change(screen.getByLabelText(messages.profile.freshStart.confirmInstruction), { target: { value: 'ORB' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.back }))
    expect(screen.getByRole('heading', { level: 1, name: plain(messages.profile.freshStart.question) })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: messages.profile.freshStart.reviewDeletion }))
    expect(screen.getByLabelText(messages.profile.freshStart.confirmInstruction)).toHaveValue('ORB')
  })
})

describe.each(locales)('delete account flow in $locale', ({ locale, messages }) => {
  beforeEach(() => stubMedia(false))

  it('states the warning for the plan on one page, then sends the code and opens the code entry', async () => {
    render(withIntl(locale, messages, <DeleteAccountModal open profile={proProfile} onOpenChange={vi.fn()} />))
    expect(screen.getByRole('heading', { level: 1, name: plain(messages.profile.deleteAccount.headingAreYouSure) })).toBeInTheDocument()
    expect(screen.getByText((text) => text.includes(messages.profile.deleteAccount.warningPro) && text.includes(messages.profile.deleteAccount.warningAppStore) && text.includes(messages.profile.deleteAccount.warningDetail))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: messages.common.cancel })).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.deleteAccount.sendCode })) })
    expect(mocks.requestDeletion).toHaveBeenCalledOnce()
    expect(mocks.push).toHaveBeenCalledWith('/step-up?operation=delete')
  })

  it('hands the flow to the code question without reporting it as left', async () => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return <DeleteAccountModal open={open} profile={proProfile} onOpenChange={setOpen} />
    }
    render(withIntl(locale, messages, <Harness />))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.deleteAccount.sendCode })) })
    expect(mocks.push).toHaveBeenCalledWith('/step-up?operation=delete')
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    const events = mocks.event.mock.calls.map(([event]) => (event as { name: string }).name)
    expect(events).toContain('guided_flow_step_viewed')
    expect(events).not.toContain('guided_flow_abandoned')
  })

  it('states the free warning for a free plan', () => {
    render(withIntl(locale, messages, <DeleteAccountModal open profile={{ ...proProfile, hasProAccess: false, billingProvider: null } as Profile} onOpenChange={vi.fn()} />))
    expect(screen.getByText((text) => text.includes(messages.profile.deleteAccount.warningFree))).toBeInTheDocument()
  })

  it('keeps the code request step with the failure text when the request fails', async () => {
    mocks.requestDeletion.mockRejectedValue(new Error('Failed'))
    render(withIntl(locale, messages, <DeleteAccountModal open profile={proProfile} onOpenChange={vi.fn()} />))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.deleteAccount.sendCode })) })
    expect(screen.getByRole('alert')).toHaveTextContent(messages.profile.deleteAccount.errorGeneric)
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('blocks the flow offline with the reason and no action', () => {
    mocks.online = false
    render(withIntl(locale, messages, <DeleteAccountModal open profile={proProfile} onOpenChange={vi.fn()} />))
    expect(screen.getByText(messages.profile.deleteAccount.offlineDescription)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: messages.profile.deleteAccount.sendCode })).toBeDisabled()
  })
})
