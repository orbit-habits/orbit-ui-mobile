import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import { authLocales, authScreenStates, createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { resolveMotionPreset } from '@orbit/shared/theme'
import { LoginContent } from '@/app/(auth)/login/login-content'

const mocks = vi.hoisted(() => ({ flow: {} as Record<string, unknown>, action: vi.fn(), reduced: true }))
vi.mock('@/app/(auth)/login/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('motion/react-m', async () => {
  const actual = await import('motion/react')
  return actual.m
})
vi.mock('motion/react', async () => {
  const React = await import('react')
  return { useReducedMotion: () => mocks.reduced,
    domMin: {},
    LazyMotion: ({ children }: { children: React.ReactNode }) => React.createElement('section', { 'data-motion-provider': '' }, children),
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    m: { div: ({ children, animate, initial, exit, transition }: { children: React.ReactNode; animate?: unknown; initial?: unknown; exit?: unknown; transition?: unknown }) => React.createElement('div', { 'data-motion-animate': JSON.stringify(animate), 'data-motion-initial': JSON.stringify(initial), 'data-motion-exit': JSON.stringify(exit), 'data-motion-transition': JSON.stringify(transition) }, children) } }
})

function setFixture(state: Parameters<typeof createLoginScreenFixture>[0], locale: typeof authLocales[number]) {
  const fixture = createLoginScreenFixture(state, locale)
  mocks.flow = { ...fixture, t: createTranslator({ locale, messages: locale === 'en' ? en : ptBR }),
    setEmail: mocks.action, sendCode: mocks.action, verifyCode: mocks.action,
    resendCode: mocks.action, backToEmail: mocks.action, signInWithGoogle: mocks.action,
    onCodeChange: mocks.action, continueAccount: mocks.action }
  return fixture
}

describe.each(authLocales)('auth screen composition in %s', (locale) => {
  beforeEach(() => { vi.clearAllMocks(); mocks.reduced = true })
  it.each([false, true])('keeps step transitions and error shake inside the lazy provider, reduced=%s', reduced => {
    mocks.reduced = reduced
    setFixture('code wrong', locale)
    mocks.flow.authStepMotion = resolveMotionPreset('route-replace', reduced)
    const { container, rerender } = render(<LoginContent />)
    const shake = container.querySelector('[data-motion-transition]')!
    expect(JSON.parse(shake.getAttribute('data-motion-animate')!)).toEqual({ x: reduced ? 0 : [0, -4, 4, -4, 4, 0] })
    expect(JSON.parse(shake.getAttribute('data-motion-transition')!).duration).toBe(reduced ? 0 : 0.28)
    expect(shake.closest('[data-motion-provider]')).not.toBeNull()
    expect(JSON.parse(container.querySelector('[data-motion-initial]')!.getAttribute('data-motion-initial')!)).toEqual({ opacity: reduced ? 1 : 0, x: reduced ? 0 : 12 })
    setFixture('email', locale)
    mocks.flow.authStepMotion = resolveMotionPreset('route-replace', reduced)
    rerender(<LoginContent />)
    const stage = container.querySelector('[data-motion-exit]')!
    expect(JSON.parse(stage.getAttribute('data-motion-exit')!).x).toBe(reduced ? 0 : -12)
    expect(stage.closest('[data-motion-provider]')).not.toBeNull()
  })

  it('labels the email field and shows the drawn example address', () => {
    setFixture('email', locale)
    render(<LoginContent />)
    const placeholder = locale === 'en' ? 'name@example.com' : 'nome@exemplo.com'
    expect(screen.getByRole('textbox', { name: locale === 'en' ? 'What is your email?' : 'Qual é o seu e-mail?' })).toHaveAttribute('placeholder', placeholder)
  })
  it('renders the complete localized legal sentence with both destinations', () => {
    setFixture('email', locale)
    render(<LoginContent />)
    const links = screen.getAllByRole('link')
    const sentence = locale === 'en'
      ? 'By continuing, you agree to the Terms and the Privacy policy.'
      : 'Ao continuar, você concorda com os Termos e a Política de privacidade.'
    expect(links).toHaveLength(2)
    expect(links[0]?.closest('p')).toHaveTextContent(sentence)
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/about', '/about'])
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
    render(<LoginContent />)
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([privacyLabel, termsLabel])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/about', '/about'])
    expect(links[0]?.closest('p')).toHaveTextContent(`First ${privacyLabel}, then ${termsLabel}.`)
  })
  it.each(['resend ready', 'code expired'] as const)('puts the busy state on resend for %s', (state) => {
    const { t } = setFixture(state, locale)
    mocks.flow.isSubmitting = true
    mocks.flow.isResending = true
    render(<LoginContent />)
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
      const { container } = render(<LoginContent />)
      expect(container.querySelector('[data-asset="orbit-lockup"]')).toBeInTheDocument()
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
      if (state === 'account back') {
        expect(screen.getByRole('heading')).toHaveTextContent(t('auth.accountBack.title'))
        expect(screen.getAllByRole('button')).toHaveLength(1)
        fireEvent.click(screen.getByRole('button', { name: t('auth.accountBack.action') }))
        expect(mocks.action).toHaveBeenCalledTimes(1)
        return
      }
      if (fixture.errorMessage) expect(screen.getByRole('alert')).toHaveTextContent(fixture.errorMessage)
      if (fixture.step === 'email') { assertEmailState(state, fixture); return }
      const input = screen.getByRole('textbox', { name: t('auth.verificationCode') })
      expect(input).toHaveValue(fixture.codeDigits.join(''))
      expect(screen.getAllByRole('textbox')).toHaveLength(1)
      const blocked = ['locked out', 'code expired'].includes(state)
      if (blocked || state === 'verifying') expect(input).toBeDisabled()
      else expect(input).toBeEnabled()
      expect(screen.queryByRole('button', { name: t('auth.verify') }) !== null).toBe(!blocked)
      expect(screen.queryByRole('button', { name: t('auth.resendCode') }) !== null).toBe(['resend ready', 'code expired'].includes(state))
      expect(screen.getByRole('button', { name: t('auth.changeEmail') })).toBeInTheDocument()
      if (state === 'locked out') {
        expect(container.querySelector('[data-capacity-notice]')).toHaveTextContent(t('auth.errors.tooManyAttempts'))
        expect(container.textContent).not.toMatch(/\d+:\d{2}/)
      }
      if (state === 'code wrong' || state === 'code expired') expect(container.querySelectorAll('[data-otp-cell][data-error]')).toHaveLength(6)
    })
  })

  it('keeps offline neutral on the code step and explains disabled actions', () => {
    const { t } = setFixture('code wrong', locale)
    mocks.flow.isOnline = false
    mocks.flow.canResend = true
    render(<LoginContent />)
    expect(screen.getByText(t('auth.errors.offline'))).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('auth.verify') })).toBeDisabled()
    expect(screen.getByRole('button', { name: t('auth.resendCode') })).toBeDisabled()
  })

  it.each(['email', 'code'] as const)('keeps the exact quiet invitation receipt on %s and excludes account-back', (step) => {
    const expected = locale === 'en'
      ? 'You came through an invitation. It applies when a new account is created.'
      : 'Você veio por um convite. Ele vale ao criar uma conta nova.'
    setFixture(step, locale)
    mocks.flow.referralCode = 'REF123'
    const view = render(<LoginContent />)
    expect(screen.getAllByText(expected)).toHaveLength(1)
    expect(screen.getByText(expected).closest('[role="status"]')).toHaveAttribute('aria-live', 'polite')
    expect(expected).not.toMatch(/[0-9{}!]/)
    setFixture('account back', locale)
    mocks.flow.referralCode = 'REF123'
    view.rerender(<LoginContent />)
    expect(screen.queryByText(expected)).not.toBeInTheDocument()
  })

  it('uses the singular habit count and retains referral on the code step', () => {
    const { t } = setFixture('from onboarding', locale)
    mocks.flow.pendingHabitCount = 1
    const view = render(<LoginContent />)
    expect(screen.getByText(t('auth.onboarding.habitOne'))).toBeInTheDocument()
    setFixture('code', locale)
    mocks.flow.referralCode = 'REF123'
    view.rerender(<LoginContent />)
    expect(screen.getByText(t('referral.loginBanner'))).toBeInTheDocument()
  })

  it.each([1, 4])('formats %s waiting habits with the same copy as the fixture', (count) => {
    const { t } = setFixture('from onboarding', locale)
    mocks.flow.pendingHabitCount = count
    render(<LoginContent />)
    const expected = locale === 'en'
      ? `${count} ${count === 1 ? 'habit' : 'habits'} waiting on this device.`
      : `${count} ${count === 1 ? 'hábito' : 'hábitos'} esperando neste aparelho.`
    expect(screen.getByText(t('auth.onboarding.habits', { count }))).toHaveTextContent(expected)
    expect(screen.queryByText((locale === 'en' ? en : ptBR).auth.onboarding.habits)).not.toBeInTheDocument()
  })
})


it('lets a callback failure yield to the next email validation result', () => {
  const { t } = setFixture('email', 'en')
  const callback = { state: 'failed' as const, onContinue: mocks.action }
  const view = render(<LoginContent callback={callback} />)
  expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.googleError'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'incomplete' } })
  setFixture('email invalid', 'en')
  view.rerender(<LoginContent callback={callback} />)
  expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.invalidEmail'))
})

it('names a temporary email address at the email field and keeps the typed address', () => {
  const { t } = setFixture('send failed', 'en')
  Object.assign(mocks.flow, { email: 'new@mailinator.com', errorKey: 'auth.errors.disposableEmail', errorMessage: t('auth.errors.disposableEmail') })
  render(<LoginContent />)
  const field = screen.getByRole('textbox')
  expect(field).toHaveValue('new@mailinator.com')
  expect(field).toHaveAccessibleDescription("Temporary email addresses don't work here. Use your regular email.")
})

it('names a temporary email address that a provider returned where its failure shows', () => {
  const { t } = setFixture('email', 'en')
  render(<LoginContent callback={{ state: 'failed', provider: 'apple', errorKey: 'auth.errors.disposableEmail', onContinue: mocks.action }} />)
  expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.disposableEmail'))
  expect(screen.getByRole('textbox')).not.toHaveAccessibleDescription(t('auth.errors.disposableEmail'))
})

function assertEmailState(state: Parameters<typeof setFixture>[0], fixture: ReturnType<typeof setFixture>) {
  const { t } = fixture
        const googleButton = screen.getByRole('button', { name: t('auth.signInWithGoogle') })
        expect(googleButton).toHaveAccessibleName(t('auth.signInWithGoogle'))
        const mark = googleButton.querySelector('[data-asset="google-mark"]')
        if (fixture.isGoogleLoading) {
          expect(googleButton).toHaveAttribute('aria-busy', 'true')
          expect(mark).toBeInTheDocument()
          expect(googleButton.querySelector('[data-slot="skeleton-face"] .skeleton-pulse')).toBeInTheDocument()
        } else {
          expect(mark).toBeInTheDocument()
          expect(mark).toHaveAttribute('aria-hidden', 'true')
          expect(mark).toHaveAttribute('focusable', 'false')
          expect(mark).not.toHaveAccessibleName()
          expect(mark).toHaveAttribute('width', '20')
          expect(mark).toHaveAttribute('height', '20')
          expect(mark?.querySelectorAll('path')).toHaveLength(4)
          expect(googleButton.style).toMatchObject({ paddingInlineStart: '12px', paddingInlineEnd: '12px', gap: '10px' })
        }
        const submit = screen.getByRole('button', { name: t(fixture.fromOnboarding ? 'auth.onboarding.continue' : 'auth.sendCode') })
        if (['sending', 'google', 'offline', 'email'].includes(state)) expect(submit).toBeDisabled()
        expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/about', '/about'])
        if (fixture.fromOnboarding) expect(screen.getByText(t('auth.onboarding.habits', { count: 4 }))).toBeInTheDocument()
        if (state === 'referred') expect(screen.getByText(t('referral.loginBanner')).closest('[role="status"]')).toBeInTheDocument()
        if (state === 'offline') {
          expect(screen.getByText(t('auth.errors.offline'))).toBeInTheDocument()
          expect(screen.getByText(t('auth.googleOffline'))).toBeInTheDocument()
          expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        }
}
