import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { createTranslator, NextIntlClientProvider } from 'next-intl'
import { authLocales, authScreenStates, createLoginScreenFixture, type AuthScreenState } from '@orbit/shared/__tests__/auth-screen-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { motionDurations } from '@orbit/shared/theme'
import { LoginContent, type LoginCallback } from '@/app/(auth)/login/login-content'
import { AuthPageFrame } from '@/components/auth/auth-page-frame'
import { applyPostHogGate } from '@/lib/posthog'

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<object>(),
  useRouter: () => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}))

type Locale = typeof authLocales[number]
const mocks = vi.hoisted(() => {
  // WHY: the analytics wrapper reads its project key once, when the module loads https://nextjs.org/docs/app/guides/environment-variables#bundling-environment-variables-for-the-browser
  process.env.NEXT_PUBLIC_POSTHOG_KEY = 'project-key'
  const sdk = { init: vi.fn((_key: string, options: { loaded?: () => void }) => options.loaded?.()), capture: vi.fn(), identify: vi.fn(), reset: vi.fn(),
    get_distinct_id: vi.fn(() => 'anonymous'), opt_in_capturing: vi.fn(), opt_out_capturing: vi.fn() }
  return { flow: {} as Record<string, unknown>, sdk, reduced: false }
})
vi.mock('motion/react', async (importOriginal) => ({ ...await importOriginal<typeof import('motion/react')>(), useReducedMotion: () => mocks.reduced }))
vi.mock('@/app/(auth)/login/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('@/components/auth/turnstile-widget', () => ({ TurnstileWidget: () => <div data-turnstile="" /> }))
// WHY: the PostHog SDK is the analytics boundary; the real wrapper runs and the test reads what it sends https://posthog.com/docs/libraries/js
vi.mock('posthog-js', () => ({ default: mocks.sdk }))

const captured = (name: string) => mocks.sdk.capture.mock.calls.filter(([event]) => event === name).map(([, properties]) => properties)

const handlers = {
  setEmail: vi.fn(), sendCode: vi.fn(), refuseEmptyEmail: vi.fn(), verifyCode: vi.fn(), resendCode: vi.fn(), backToEmail: vi.fn(),
  signInWithGoogle: vi.fn(), signInWithApple: vi.fn(), onCodeChange: vi.fn(), continueAccount: vi.fn(),
}

function stubMedia(matching: readonly string[]) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matching.some((feature) => query.includes(feature)), media: query,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
  }))
}

function setFixture(state: AuthScreenState, locale: Locale, overrides: Record<string, unknown> = {}) {
  const fixture = createLoginScreenFixture(state, locale)
  mocks.flow = { ...fixture, t: createTranslator({ locale, messages: locale === 'en' ? en : ptBR }), ...handlers, ...overrides }
  return fixture
}

function show(state: AuthScreenState, locale: Locale, options: { guided?: boolean; callback?: LoginCallback; overrides?: Record<string, unknown> } = {}) {
  const fixture = setFixture(state, locale, options.overrides)
  const view = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}><AuthPageFrame><LoginContent callback={options.callback} /></AuthPageFrame></NextIntlClientProvider>)
  return { ...view, t: fixture.t }
}

function reachableControls(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('button:not(:disabled), a')].map((control) => control.getAttribute('aria-label') ?? control.textContent).sort((first, second) => first.localeCompare(second))
}

beforeAll(async () => { await applyPostHogGate(true) })

beforeEach(() => {
  stubMedia([])
  mocks.reduced = false
  vi.stubEnv('NEXT_PUBLIC_APPLE_CLIENT_ID', 'org.useorbit.web')
  for (const handler of Object.values(handlers)) handler.mockClear()
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe.each(authLocales)('guided sign-in in %s', (locale) => {
  it('asks the email question once: the heading, the label and the accessible name are one string', () => {
    const { t, container } = show('email', locale)
    const question = t('auth.email')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(question)
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: question })
    expect([...field.labels!].map((label) => label.textContent)).toEqual([question])
    expect(container).not.toHaveTextContent(t('auth.signIn'))
    expect(container.querySelector('[data-asset="orbit-lockup"]')).toBeNull()
  })

  it('draws the field, Continue, Google and Apple in that order, with no option group, and each provider runs its handler', () => {
    const { t, container } = show('email', locale)
    expect(container.querySelector('[data-option-group]')).toBeNull()
    const field = screen.getByRole('textbox')
    const action = screen.getByRole('button', { name: t('auth.sendCode') })
    const google = screen.getByRole('button', { name: t('auth.signInWithGoogle') })
    const apple = screen.getByRole('button', { name: t('auth.signInWithApple') })
    const drawn = [field, action, google, apple]
    for (let index = 1; index < drawn.length; index += 1) {
      expect(drawn[index - 1]!.compareDocumentPosition(drawn[index]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    fireEvent.click(google)
    fireEvent.click(apple)
    expect(handlers.signInWithGoogle).toHaveBeenCalledOnce()
    expect(handlers.signInWithApple).toHaveBeenCalledOnce()
  })

  it('keeps the continue action enabled: an empty submit asks for the hint and a typed address sends the code', () => {
    const { t, unmount } = show('email', locale)
    const action = screen.getByRole('button', { name: t('auth.sendCode') })
    expect(action).toBeEnabled()
    fireEvent.click(action)
    expect(handlers.refuseEmptyEmail).toHaveBeenCalledOnce()
    expect(handlers.sendCode).not.toHaveBeenCalled()
    unmount()
    show('send failed', locale)
    fireEvent.click(screen.getByRole('button', { name: t('auth.sendCode') }))
    expect(handlers.sendCode).toHaveBeenCalledOnce()
    expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.sendFailed'))
  })

  it('shows the empty or malformed address hint beside the field', () => {
    const { t } = show('email invalid', locale)
    const field = screen.getByRole('textbox', { name: t('auth.email') })
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription(t('auth.errors.invalidEmail'))
  })

  it('keeps the offline refusal with its visible reason on both steps', () => {
    const { t, container, unmount } = show('offline', locale)
    expect(container.querySelector('[data-offline-notice]')).toHaveTextContent(t('auth.errors.offline'))
    expect(screen.getByRole('button', { name: t('auth.sendCode') })).toHaveAccessibleDescription(t('auth.errors.offline'))
    expect(screen.getByRole('button', { name: t('auth.signInWithGoogle') })).toBeDisabled()
    expect(container).toHaveTextContent(t('auth.googleOffline'))
    unmount()
    const code = show('code', locale, { overrides: { isOnline: false } })
    expect(code.container.querySelector('[data-offline-notice]')).toHaveTextContent(t('auth.errors.offline'))
    expect(screen.getByRole('button', { name: t('auth.verify') })).toHaveAccessibleDescription(t('auth.errors.offline'))
  })

  it('keeps the email step with the human check in its place, and Continue loads only while a press waits for the check', () => {
    const turnstile = { email: 'person@example.com', turnstileSiteKey: 'site-key', turnstileToken: null, turnstileResetKey: 0, onTurnstileToken: vi.fn() }
    const { t, container, unmount } = show('email', locale, { overrides: turnstile })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('auth.email'))
    expect(screen.getByRole('button', { name: t('auth.sendCode') })).not.toHaveAttribute('aria-busy', 'true')
    expect(container.querySelector('form [data-turnstile]')).not.toBeNull()
    unmount()
    const waiting = show('email', locale, { overrides: { ...turnstile, awaitsCheck: true } })
    expect(screen.getByRole('button', { name: t('auth.sendCode') })).toHaveAttribute('aria-busy', 'true')
    waiting.unmount()
    for (const guided of [true, false]) {
      const code = show('code', locale, { guided, overrides: { ...turnstile, awaitsCheck: true } })
      expect(code.container.querySelector('form [data-turnstile]')).not.toBeNull()
      expect(screen.getByRole('button', { name: t('auth.verify') }), `guided ${guided}`).toHaveAttribute('aria-busy', 'true')
      code.unmount()
    }
  })

  it('asks the code question, and the Orbit line states where the code went', () => {
    const { t, container } = show('code', locale)
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading).toHaveTextContent(t('auth.verificationCode'))
    expect(screen.getByRole('textbox', { name: t('auth.verificationCode') })).toBeInTheDocument()
    expect(screen.getByText(t('auth.line.codeSent', { email: 'person@example.com' }))).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t('auth.changeEmail') }))
    expect(handlers.backToEmail).toHaveBeenCalledOnce()
  })

  it('keeps the code step with the server message after a wrong code', () => {
    const { t } = show('code wrong', locale)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('auth.verificationCode'))
    expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.invalidCode'))
    expect(screen.getByRole('textbox')).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: t('auth.verify') }))
    expect(handlers.verifyCode).toHaveBeenCalledOnce()
  })

  it('names the expired code in the Orbit line and offers the resend action, not a retype', () => {
    const { t } = show('code expired', locale)
    expect(screen.getByText(t('auth.line.codeExpired'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('auth.verify') })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox')).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent(t('auth.line.codeExpired'))
    fireEvent.click(screen.getByRole('button', { name: t('auth.resendCode') }))
    expect(handlers.resendCode).toHaveBeenCalledOnce()
  })

  it('names the lock with its countdown and offers no action the server refuses', () => {
    const { t, container } = show('locked out', locale)
    expect(screen.getByText(t('auth.line.codeLocked', { time: '15:00' }))).toBeInTheDocument()
    expect(container.querySelector('[data-capacity-notice]')).toHaveTextContent(t('auth.errors.tooManyAttempts'))
    expect(screen.queryByRole('button', { name: t('auth.verify') })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('auth.resendCode') })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('auth.changeEmail') })).toBeEnabled()
  })

  it('keeps the countdown for another code under the error of a wrong code', () => {
    const { t, container } = show('code wrong', locale)
    const countdown = t('auth.resendIn', { time: '0:42' })
    expect(screen.getByRole('alert')).toHaveTextContent(t('auth.errors.invalidCode'))
    expect(screen.getByText(countdown)).toHaveClass('k-cap')
    expect(container).not.toHaveTextContent(t('auth.codeHint'))
  })

  it('shows the resend countdown, then the resend action', () => {
    const { t, container, unmount } = show('code', locale)
    expect(container).toHaveTextContent(t('auth.resendIn', { time: '0:42' }))
    expect(screen.queryByRole('button', { name: t('auth.resendCode') })).not.toBeInTheDocument()
    unmount()
    show('resend ready', locale)
    expect(screen.getByRole('button', { name: t('auth.resendCode') })).toBeEnabled()
  })

  it.each([[1], [4]])('states the plan that waits with %i habits when the person comes from onboarding', (count) => {
    const { t } = show('from onboarding', locale, { overrides: { pendingHabitCount: count } })
    const line = t('auth.line.plan', { count })
    expect(line).toContain(String(count))
    expect(screen.getByText(line)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('auth.onboarding.continue') })).toBeEnabled()
  })

  it('keeps the referral banner and the legal line with both links', () => {
    const { t, container } = show('referred', locale)
    expect(container).toHaveTextContent(t('referral.loginBanner'))
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/terms', '/privacy'])
  })

  it('shows the account that came back as one centred block with its one action', () => {
    const { t, container } = show('account back', locale)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('auth.accountBack.title'))
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: t('auth.accountBack.action') }))
    expect(handlers.continueAccount).toHaveBeenCalledOnce()
  })

  it.each(['google', 'apple'] as const)('shows a failed %s callback as a full-surface state with Orbit in Parado, the message and the way back to sign-in', (provider) => {
    const { t, container } = show('email', locale, { callback: { state: 'failed', provider, onContinue: vi.fn() } })
    const state = container.querySelector<HTMLElement>('[data-error-state]')!
    expect(state).toHaveTextContent(t(provider === 'apple' ? 'auth.errors.appleError' : 'auth.errors.googleError'))
    expect(state.querySelector('[data-asset="orbit-mascot"]')).toHaveAttribute('data-orbit-state', 'parado')
    expect(state.querySelector('[data-asset="orbit-mascot"]')).toHaveAttribute('data-orbit-face', 'rig')
    expect(screen.getByRole('main')).toContainElement(state)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }))
    expect(container.querySelector('[data-error-state]')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('auth.email'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    for (const name of [t('auth.signInWithGoogle'), t('auth.signInWithApple'), t('auth.sendCode')]) expect(screen.getByRole('button', { name })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: t('auth.signInWithGoogle') }))
    expect(handlers.signInWithGoogle).toHaveBeenCalledOnce()
  })

  it.each(['google', 'apple'] as const)('returns to the email step with Orbit in Parado and no error text after the person cancels %s', (provider) => {
    const { t, container } = show('email', locale, { callback: { state: 'cancelled', provider, onContinue: vi.fn() } })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('auth.email'))
    expect(container.querySelector('[data-error-state]')).toBeNull()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(container).not.toHaveTextContent(t(provider === 'apple' ? 'auth.errors.appleError' : 'auth.errors.googleError'))
    for (const name of [t('auth.signInWithGoogle'), t('auth.signInWithApple'), t('auth.sendCode')]) expect(screen.getByRole('button', { name })).toBeEnabled()
  })

  it('shows the wait of the provider while the callback is pending', () => {
    const { t } = show('email', locale, { callback: { state: 'pending', provider: 'google', onContinue: vi.fn() } })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('auth.signingIn').replace('|', ' '))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

})

describe('guided sign-in field contract', () => {
  it('keeps the name, the autocomplete value and the order of every field', () => {
    const email = show('email', 'en')
    const emailFields = [...email.container.querySelectorAll('form input')]
    expect(emailFields.map((field) => [field.getAttribute('name'), field.getAttribute('autocomplete'), field.getAttribute('type')])).toEqual([['email', 'email', 'email']])
    expect(email.container.querySelector('form')!.querySelector('input, button, select, textarea')).toBe(emailFields[0])
    email.unmount()
    const code = show('code', 'en')
    const codeFields = [...code.container.querySelectorAll('form input')]
    expect(codeFields.map((field) => [field.getAttribute('name'), field.getAttribute('autocomplete'), field.getAttribute('inputmode')])).toEqual([['verificationCode', 'one-time-code', 'numeric']])
    expect(code.container.querySelector('form')!.querySelector('input, button, select, textarea')).toBe(codeFields[0])
  })
})

describe('guided sign-in motion and flag', () => {
  it('reports the flow as sign_in with two steps and sends no typed text', () => {
    mocks.sdk.capture.mockClear()
    show('code', 'en')
    expect(captured('guided_flow_step_viewed')).toContainEqual({ flow: 'sign_in', step: 'code', step_count: 2 })
    expect(JSON.stringify(mocks.sdk.capture.mock.calls)).not.toContain('person@example.com')
  })

  it('reports the run as completed when the account came back or the session exists, and never on a step', () => {
    mocks.sdk.capture.mockClear()
    const email = show('email', 'en')
    const code = show('code wrong', 'en')
    expect(captured('guided_flow_completed')).toEqual([])
    email.unmount()
    code.unmount()
    const account = show('account back', 'en')
    expect(captured('guided_flow_completed')).toEqual([{ flow: 'sign_in', step_count: 2, used_ai_read: false }])
    account.unmount()
    mocks.sdk.capture.mockClear()
    show('code', 'en', { overrides: { signedIn: true } })
    expect(captured('guided_flow_completed')).toEqual([{ flow: 'sign_in', step_count: 2, used_ai_read: false }])
  })
})
