import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createTranslator, NextIntlClientProvider } from 'next-intl'
import { authLocales, authScreenStates, createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LoginContent } from '@/app/(auth)/login/login-content'

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<object>(),
  useRouter: () => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}))

const mocks = vi.hoisted(() => ({ flow: {} as Record<string, unknown>, action: vi.fn() }))
vi.mock('@/app/(auth)/login/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
const wrap = (locale: typeof authLocales[number]) => <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}><LoginContent /></NextIntlClientProvider>

function setFixture(state: Parameters<typeof createLoginScreenFixture>[0], locale: typeof authLocales[number]) {
  const fixture = createLoginScreenFixture(state, locale)
  mocks.flow = { ...fixture, t: createTranslator({ locale, messages: locale === 'en' ? en : ptBR }),
    setEmail: mocks.action, sendCode: mocks.action, verifyCode: mocks.action,
    resendCode: mocks.action, backToEmail: mocks.action, signInWithGoogle: mocks.action,
    onCodeChange: mocks.action, continueAccount: mocks.action }
  return fixture
}

const refuses = (button: HTMLElement) => button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true' || button.getAttribute('aria-busy') === 'true'

describe.each(authLocales)('auth screen composition in %s', (locale) => {
  beforeEach(() => { vi.clearAllMocks() })
  it('labels the email field and shows the drawn example address', () => {
    setFixture('email', locale)
    render(wrap(locale))
    const placeholder = locale === 'en' ? 'name@example.com' : 'nome@exemplo.com'
    expect(screen.getByRole('textbox', { name: locale === 'en' ? 'What is your email?' : 'Qual é o seu e-mail?' })).toHaveAttribute('placeholder', placeholder)
  })
  it('renders the complete localized legal sentence with both destinations', () => {
    setFixture('email', locale)
    render(wrap(locale))
    const links = screen.getAllByRole('link')
    const sentence = locale === 'en'
      ? 'By continuing, you agree to the Terms and the Privacy policy'
      : 'Ao continuar, você concorda com os Termos e a Política de privacidade'
    expect(links).toHaveLength(2)
    expect(links[0]?.closest('p')?.textContent).toBe(sentence)
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/terms', '/privacy'])
  })
  it('keeps both legal links when the locale reverses their order', () => {
    setFixture('email', locale)
    const catalog = locale === 'en' ? en : ptBR
    const privacyLabel = locale === 'en' ? 'Privacy policy' : 'Política de privacidade'
    const termsLabel = locale === 'en' ? 'Terms' : 'Termos'
    mocks.flow.t = createTranslator({ locale, messages: {
      ...catalog,
      auth: { ...catalog.auth, legalConsent: `First <privacy>${privacyLabel}</privacy>, then <terms>${termsLabel}</terms>.` },
    } })
    render(wrap(locale))
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([privacyLabel, termsLabel])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/privacy', '/terms'])
    expect(links[0]?.closest('p')).toHaveTextContent(`First ${privacyLabel}, then ${termsLabel}.`)
  })
  it.each(['resend ready', 'code expired'] as const)('puts the busy state on resend for %s', (state) => {
    const { t } = setFixture(state, locale)
    mocks.flow.isSubmitting = true
    mocks.flow.isResending = true
    render(wrap(locale))
    expect(screen.getByRole('button', { name: t('auth.resendCode') })).toHaveAttribute('aria-busy', 'true')
    if (state === 'code expired') expect(screen.queryByRole('button', { name: t('auth.verify') })).not.toBeInTheDocument()
    else expect(screen.getByRole('button', { name: t('auth.verify') })).not.toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('textbox')).toBeDisabled()
  })

  describe.each(['dark', 'light'])('%s theme', (theme) => {
    it.each(authScreenStates)('renders %s with its available recovery actions', (state) => {
      document.documentElement.className = theme
      const fixture = setFixture(state, locale)
      const { t } = fixture
      const { container } = render(wrap(locale))
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
      if (state === 'account back') {
        expect(screen.getByRole('heading')).toHaveTextContent(t('auth.accountBack.title'))
        expect(screen.getAllByRole('button')).toHaveLength(1)
        fireEvent.click(screen.getByRole('button', { name: t('auth.accountBack.action') }))
        expect(mocks.action).toHaveBeenCalledTimes(1)
        return
      }
      const said = state === 'code expired' ? t('auth.line.codeExpired') : fixture.errorMessage
      if (said) expect(screen.getByRole('alert')).toHaveTextContent(said)
      if (fixture.step === 'email') { assertEmailState(state, fixture); return }
      const input = screen.getByRole('textbox', { name: t('auth.verificationCode') })
      expect(input).toHaveValue(fixture.codeDigits.join(''))
      expect(screen.getAllByRole('textbox')).toHaveLength(1)
      const blocked = ['locked out', 'code expired'].includes(state)
      if (blocked || state === 'verifying') expect(input).toBeDisabled()
      else expect(input).toBeEnabled()
      expect(screen.queryByRole('button', { name: t('auth.verify') }) !== null).toBe(!blocked)
      expect(screen.queryByRole('button', { name: t('auth.resendCode') }) !== null).toBe(['resend ready', 'code expired'].includes(state))
      expect(screen.queryByRole('button', { name: t('auth.changeEmail') }) !== null).toBe(state !== 'verifying')
      if (state === 'locked out') {
        expect(container.querySelector('[data-capacity-notice]')).toHaveTextContent(t('auth.errors.tooManyAttempts'))
        expect(container.querySelector('[role="alert"], [aria-live]')?.textContent ?? '').not.toMatch(/\d+:\d{2}/)
      }
      if (state === 'code wrong') expect(container.querySelectorAll('[data-otp-cell][data-error]')).toHaveLength(6)
    })
  })

  it('keeps offline neutral on the code step and explains disabled actions', () => {
    const { t } = setFixture('code wrong', locale)
    mocks.flow.isOnline = false
    mocks.flow.canResend = true
    render(wrap(locale))
    expect(screen.getAllByText(t('auth.errors.offline')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('auth.verify') })).toHaveAccessibleDescription(t('auth.errors.offline'))
    expect(screen.getByRole('button', { name: t('auth.resendCode') })).toBeDisabled()
  })

  it('keeps the quiet invitation receipt on email and excludes account-back', () => {
    const expected = locale === 'en'
      ? 'The invitation counts when you create a new account.'
      : (ptBR as { referral: { loginBanner: string } }).referral.loginBanner
    setFixture('email', locale)
    mocks.flow.referralCode = 'REF123'
    const view = render(wrap(locale))
    expect(screen.getAllByText(expected)).toHaveLength(1)
    expect(expected).not.toMatch(/[0-9{}!]/)
    setFixture('account back', locale)
    mocks.flow.referralCode = 'REF123'
    view.rerender(wrap(locale))
    expect(screen.queryByText(expected)).not.toBeInTheDocument()
  })

  it.each([1, 4])('says the plan on this device with %s habits in the sentence of the screen', (count) => {
    const { t } = setFixture('from onboarding', locale)
    mocks.flow.pendingHabitCount = count
    render(wrap(locale))
    const noun = locale === 'en' ? (count === 1 ? 'habit' : 'habits') : (count === 1 ? 'hábito' : 'hábitos')
    expect(screen.getByText(t('auth.line.plan', { count }))).toHaveTextContent(new RegExp(`${count} ${noun}\\b`))
  })
})

it('lets a callback failure yield to the next email validation result', () => {
  const { t } = setFixture('email', 'en')
  const callback = { state: 'failed' as const, onContinue: mocks.action }
  const view = render(<NextIntlClientProvider locale="en" messages={en}><LoginContent callback={callback} /></NextIntlClientProvider>)
  expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.googleError'))
  fireEvent.click(screen.getByRole('button', { name: t('common.retry') }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'incomplete' } })
  setFixture('email invalid', 'en')
  view.rerender(<NextIntlClientProvider locale="en" messages={en}><LoginContent callback={callback} /></NextIntlClientProvider>)
  expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.invalidEmail'))
})

function assertEmailState(state: Parameters<typeof setFixture>[0], fixture: ReturnType<typeof setFixture>) {
  const { t } = fixture
        const googleButton = screen.getByRole('button', { name: t('auth.signInWithGoogle') })
        expect(googleButton).toHaveAccessibleName(t('auth.signInWithGoogle'))
        const mark = googleButton.querySelector('[data-asset="google-mark"]')
        if (fixture.isGoogleLoading) expect(googleButton).toHaveAttribute('aria-busy', 'true')
        else {
          expect(mark).toBeInTheDocument()
          expect(mark).toHaveAttribute('aria-hidden', 'true')
          expect(mark).toHaveAttribute('focusable', 'false')
          expect(mark).not.toHaveAccessibleName()
          expect(mark).toHaveAttribute('width', '20')
          expect(mark).toHaveAttribute('height', '20')
          expect(mark?.querySelectorAll('path')).toHaveLength(4)
        }
        const submit = screen.getByRole('button', { name: t(fixture.fromOnboarding ? 'auth.onboarding.continue' : 'auth.sendCode') })
        if (state === 'sending') expect(refuses(submit)).toBe(true)
        if (state === 'offline') expect(submit).toHaveAccessibleDescription(t('auth.errors.offline'))
        expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/terms', '/privacy'])
        if (fixture.fromOnboarding) expect(screen.getByText(t('auth.line.plan', { count: 4 }))).toBeInTheDocument()
        if (state === 'referred') expect(screen.getByText(t('referral.loginBanner'))).toBeInTheDocument()
        if (state === 'offline') {
          expect(screen.getAllByText(t('auth.errors.offline')).length).toBeGreaterThan(0)
          expect(screen.getByText(t('auth.googleOffline'))).toBeInTheDocument()
          expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        }
}
