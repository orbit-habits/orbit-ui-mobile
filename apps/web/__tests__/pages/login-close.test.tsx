import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createTranslator, NextIntlClientProvider } from 'next-intl'
import { createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import en from '@orbit/shared/i18n/en.json'
import { LoginContent } from '@/app/(auth)/login/login-content'

const mocks = vi.hoisted(() => ({ flow: {} as Record<string, unknown>, back: vi.fn(), replace: vi.fn(), push: vi.fn() }))
vi.mock('@/app/(auth)/login/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<object>(),
  useRouter: () => ({ back: mocks.back, replace: mocks.replace, push: mocks.push, prefetch: vi.fn() }),
}))

function setHistory(length: number) {
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(length)
}

describe('the close of the sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.flow = { ...createLoginScreenFixture('email', 'en'), t: createTranslator({ locale: 'en', messages: en }) }
  })
  afterEach(() => vi.restoreAllMocks())

  it('goes back to the page that opened it, such as the first habit question', () => {
    setHistory(3)
    render(<NextIntlClientProvider locale="en" messages={en}><LoginContent /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(mocks.back).toHaveBeenCalledTimes(1)
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  it('goes to the start page when the page has no history', () => {
    setHistory(1)
    render(<NextIntlClientProvider locale="en" messages={en}><LoginContent /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(mocks.replace).toHaveBeenCalledWith('/')
    expect(mocks.back).not.toHaveBeenCalled()
  })

  it('shows the close on the code step too', () => {
    mocks.flow = { ...createLoginScreenFixture('code', 'en'), t: createTranslator({ locale: 'en', messages: en }) }
    setHistory(1)
    render(<NextIntlClientProvider locale="en" messages={en}><LoginContent /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(mocks.replace).toHaveBeenCalledWith('/')
  })
})
