import React from 'react'
import { StyleSheet, Animated, Platform, View } from 'react-native'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setI18n } from 'react-i18next'
import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { authLocales, authScreenStates, createLoginScreenFixture, type AuthScreenState } from '@orbit/shared/__tests__/auth-screen-fixtures'
import { motionDurations, SIGN_IN_BUTTON_HEIGHT, SIGN_IN_TITLE_SIZE } from '@orbit/shared/theme'
import { measureSafeArea, type GeometryHost } from '@/__tests__/support/safe-area-geometry'
import { testI18n } from '@/__tests__/support/i18n'
import { LoginContent, type LoginCallback } from '@/components/auth/login-content'
import { GuidedSignInContext, GuidedSignInProvider } from '@/components/auth/guided-sign-in'
import { Input } from '@/components/ui/input'
import { applyPostHogGate } from '@/lib/posthog'
import { __setWindowDimensions } from '@/test-mocks/react-native'

const { act, create } = require('react-test-renderer')
type Locale = typeof authLocales[number]
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
const mocks = vi.hoisted(() => {
  // WHY: the analytics wrapper reads its project key once, when the module loads https://docs.expo.dev/guides/environment-variables/
  process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test'
  const done = () => Promise.resolve()
  const sdk = { capture: vi.fn((_event: string, _properties?: Record<string, unknown>) => done()), identify: vi.fn(), reset: vi.fn(), screen: vi.fn(done), optIn: vi.fn(done), optOut: vi.fn(done) }
  const flow: Record<string, unknown> = {}
  return { flow, language: 'en', reduced: false, sdk }
})
vi.mock('@/app/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('@/components/auth/turnstile-widget', () => ({ TurnstileWidget: () => React.createElement('TurnstileWidget') }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
// WHY: the PostHog SDK and the device storage are the analytics boundary; the real wrapper runs and the test reads what it sends https://posthog.com/docs/libraries/react-native
vi.mock('posthog-react-native', () => ({
  PostHog: class {
    capture = mocks.sdk.capture; identify = mocks.sdk.identify; reset = mocks.sdk.reset; screen = mocks.sdk.screen; optIn = mocks.sdk.optIn; optOut = mocks.sdk.optOut
  },
  PostHogProvider: ({ children }: { children: React.ReactNode }) => children,
}))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(() => Promise.resolve(null)), setItem: vi.fn(() => Promise.resolve()), removeItem: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()) } }))

const captured = (name: string) => mocks.sdk.capture.mock.calls.filter(([event]) => event === name).map(([, properties]) => properties)
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => mocks.reduced }))

interface Node {
  type: unknown
  props: Record<string, unknown>
  children: (Node | string)[]
  findAll: (predicate: (node: Node) => boolean) => Node[]
}
const handlers = {
  setEmail: vi.fn(), sendCode: vi.fn(), refuseEmptyEmail: vi.fn(), verifyCode: vi.fn(), resendCode: vi.fn(), backToEmail: vi.fn(),
  signInWithGoogle: vi.fn(), signInWithApple: vi.fn(), onCodeChange: vi.fn(), continueAccount: vi.fn(), openTerms: vi.fn(), openPrivacyPolicy: vi.fn(),
}
const HEIGHT = 780
let tree: { root: Node; unmount: () => void; toJSON: () => GeometryHost } | null = null

function textOf(node: Node): string {
  return node.findAll((child) => child.type === 'Text').flatMap((child) => [child.props.children].flat(Infinity)).filter((child) => typeof child === 'string').join('')
}
function renderedText(node: Node): string { return node.children.map((child) => typeof child === 'string' ? child : renderedText(child)).join('') }
function allText() { return textOf(tree!.root) }
function buttons() { return tree!.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button') }
function nameOf(node: Node) { return typeof node.props.accessibilityLabel === 'string' ? node.props.accessibilityLabel : textOf(node) }
function button(name: string) { return buttons().find((node) => nameOf(node) === name) }
function usableControls() { return buttons().filter((node) => !(node.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled).map(nameOf).sort((first, second) => first.localeCompare(second)) }
function inputs() { return tree!.root.findAll((node) => node.type === 'TextInput') }
function heading() { return tree!.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'header') }
function byTestID(testID: string) { return tree!.root.findAll((node) => node.props.testID === testID && typeof node.type === 'string') }
function press(name: string) { act(() => { (button(name)!.props.onPress as () => void)() }) }

function show(state: AuthScreenState, locale: Locale, options: { guided?: boolean; callback?: LoginCallback; overrides?: Record<string, unknown>; width?: number } = {}) {
  mocks.language = locale
  void testI18n.changeLanguage(locale)
  setI18n(testI18n)
  const fixture = createLoginScreenFixture(state, locale)
  mocks.flow = { ...fixture, ...handlers, ...options.overrides }
  const width = options.width ?? 360
  __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
  act(() => {
    tree = create(<View style={{ width, height: HEIGHT }}><GuidedSignInContext value={options.guided ?? true}><LoginContent callback={options.callback} /></GuidedSignInContext></View>)
  })
  return fixture.t
}
function close() { if (tree) act(() => tree!.unmount()); tree = null }

beforeAll(async () => { await applyPostHogGate(true) })

beforeEach(() => {
  mocks.reduced = false
  vi.stubEnv('EXPO_PUBLIC_APPLE_CLIENT_ID', 'org.useorbit.app')
  for (const handler of Object.values(handlers)) handler.mockClear()
  mocks.sdk.capture.mockClear()
})
afterEach(() => { close(); vi.unstubAllEnvs() })

describe.each(authLocales)('guided sign-in on Android in %s', (locale) => {
  it('asks the email question once: the heading and the accessible name of the field are one string', () => {
    const t = show('email', locale)
    const question = t('auth.email')
    expect(heading().map(textOf)).toEqual([question])
    expect(inputs().map((input) => input.props.accessibilityLabel)).toEqual([question])
    expect(allText()).not.toContain(t('auth.emailTitle'))
    expect(tree!.root.findAll((node) => node.props['data-asset' as never] === 'orbit-lockup')).toHaveLength(0)
  })

  it('draws the field, Continue, the or divider, Google and Apple in that order, and each provider runs its handler', () => {
    const t = show('email', locale)
    const providers = byTestID('login-providers')[0]!
    expect(textOf(providers)).toContain(t('auth.signInWithGoogle'))
    expect(textOf(providers)).toContain(t('auth.signInWithApple'))
    expect(textOf(byTestID('login-divider')[0]!)).toBe(t('auth.orContinueWith'))
    const parts = ['login-continue', 'login-divider', 'login-providers']
    const order = byTestID('login-column')[0]!.findAll((node) => node.type === 'TextInput' || (typeof node.type === 'string' && parts.includes(node.props.testID as string)))
      .map((node) => node.type === 'TextInput' ? 'field' : node.props.testID)
    expect(order).toEqual(['field', ...parts])
    expect(buttons().filter((node) => nameOf(node) === t('auth.sendCode')), 'the column holds the only Continue: the step pins no action').toHaveLength(1)
    expect(textOf(byTestID('login-continue')[0]!)).toBe(t('auth.sendCode'))
    press(t('auth.signInWithGoogle'))
    press(t('auth.signInWithApple'))
    expect(handlers.signInWithGoogle).toHaveBeenCalledOnce()
    expect(handlers.signInWithApple).toHaveBeenCalledOnce()
  })

  it.each([{ width: 412, cap: undefined, margin: undefined }, { width: 1440, cap: 360, margin: 'auto' }])('keeps the field, Continue and the providers in one column, at most 360 wide in the centre from 1024, and as wide as the block below it ($width px)', ({ width, cap, margin }) => {
    show('email', locale, { width })
    const style = StyleSheet.flatten(byTestID('login-column')[0]!.props.style as never) as { width?: string; maxWidth?: number; marginHorizontal?: string }
    expect(style.width).toBe('100%')
    expect(style.maxWidth).toBe(cap)
    expect(style.marginHorizontal).toBe(margin)
    for (const testID of ['login-continue', 'login-providers']) {
      expect(StyleSheet.flatten(byTestID(testID)[0]!.props.style as never), testID).toMatchObject(testID === 'login-providers' ? { width: '100%' } : { alignSelf: 'stretch' })
    }
  })

  it('gives the field, Continue, Google and Apple one resting height and the three buttons one title size', () => {
    const t = show('email', locale)
    const field = StyleSheet.flatten(inputs()[0]!.props.style as never) as { minHeight: number; paddingVertical: number; lineHeight: number }
    expect(field.minHeight + 2, 'the field and its resting border').toBe(SIGN_IN_BUTTON_HEIGHT)
    expect(field.paddingVertical * 2 + field.lineHeight).toBe(field.minHeight)
    const actions = [t('auth.sendCode'), t('auth.signInWithGoogle'), t('auth.signInWithApple')].map((name) => button(name)!)
    for (const action of actions) {
      const style: unknown = action.props.style
      const box = StyleSheet.flatten((typeof style === 'function' ? style({ pressed: false }) : style) as never) as { minHeight?: number }
      expect(box.minHeight, nameOf(action)).toBe(SIGN_IN_BUTTON_HEIGHT)
      const title = action.findAll((node) => node.type === 'Text' && typeof node.props.children === 'string')[0]!
      expect(StyleSheet.flatten(title.props.style as never), nameOf(action)).toMatchObject({ fontSize: SIGN_IN_TITLE_SIZE, fontFamily: 'Geist_500Medium' })
    }
  })

  it('keeps the continue action enabled: an empty submit asks for the hint and a typed address sends the code', () => {
    const t = show('email', locale)
    expect((button(t('auth.sendCode'))!.props.accessibilityState as { disabled?: boolean }).disabled).toBeFalsy()
    press(t('auth.sendCode'))
    expect(handlers.refuseEmptyEmail).toHaveBeenCalledOnce()
    expect(handlers.sendCode).not.toHaveBeenCalled()
    close()
    show('send failed', locale)
    press(t('auth.sendCode'))
    expect(handlers.sendCode).toHaveBeenCalledOnce()
    expect(allText()).toContain(t('auth.errors.sendFailed'))
  })

  it('shows the address hint beside the field', () => {
    const t = show('email invalid', locale)
    expect(String(inputs()[0]!.props.accessibilityHint)).toContain(t('auth.errors.invalidEmail'))
    expect(allText()).toContain(t('auth.errors.invalidEmail'))
  })

  it('keeps the offline refusal with its visible reason on both steps', () => {
    const t = show('offline', locale)
    expect(textOf(byTestID('offline-notice')[0]!)).toBe(t('auth.errors.offline'))
    expect(button(t('auth.sendCode'))!.props.accessibilityHint).toBe(t('auth.errors.offline'))
    expect((button(t('auth.signInWithGoogle'))!.props.accessibilityState as { disabled?: boolean }).disabled).toBe(true)
    expect(allText()).toContain(t('auth.googleOffline'))
    close()
    show('code', locale, { overrides: { isOnline: false } })
    expect(textOf(byTestID('offline-notice')[0]!)).toBe(t('auth.errors.offline'))
    expect(button(t('auth.verify'))!.props.accessibilityHint).toBe(t('auth.errors.offline'))
  })

  it('keeps the step with the human check in its place, and Continue loads only while a press waits for the check', () => {
    const turnstile = { turnstileSiteKey: 'site-key', turnstileToken: null, turnstileResetKey: 0, onTurnstileToken: vi.fn() }
    const t = show('email', locale, { overrides: turnstile })
    expect(heading().map(textOf)).toEqual([t('auth.email')])
    const busy = (name = t('auth.sendCode')) => (button(name)!.props.accessibilityState as { busy?: boolean } | undefined)?.busy ?? false
    expect({ busy: busy(), hint: button(t('auth.sendCode'))!.props.accessibilityHint }).toEqual({ busy: false, hint: undefined })
    expect(tree!.root.findAll((node) => node.type === 'TurnstileWidget')).toHaveLength(1)
    close()
    show('email', locale, { overrides: { ...turnstile, awaitsCheck: true } })
    expect(busy()).toBe(true)
    for (const guided of [true, false]) {
      close()
      show('code', locale, { guided, overrides: { ...turnstile, awaitsCheck: true } })
      expect(tree!.root.findAll((node) => node.type === 'TurnstileWidget')).toHaveLength(1)
      expect(busy(t('auth.verify')), `guided ${guided}`).toBe(true)
    }
  })

  it('asks the code question, and the Orbit line states where the code went', () => {
    const t = show('code', locale)
    expect(heading().map(textOf)).toEqual([t('auth.verificationCode')])
    expect(heading()[0]!.props.accessibilityHint).toBe(t('auth.line.codeSent', { email: 'person@example.com' }))
    expect(inputs().map((input) => input.props.accessibilityLabel)).toEqual([t('auth.verificationCode')])
    press(t('auth.changeEmail'))
    expect(handlers.backToEmail).toHaveBeenCalledOnce()
  })

  it('keeps the code step with the server message after a wrong code', () => {
    const t = show('code wrong', locale)
    expect(heading().map(textOf)).toEqual([t('auth.verificationCode')])
    expect(allText()).toContain(t('auth.errors.invalidCode'))
    expect(inputs()[0]!.props.editable).not.toBe(false)
    press(t('auth.verify'))
    expect(handlers.verifyCode).toHaveBeenCalledOnce()
  })

  it('names the expired code in the Orbit line and offers the resend action, not a retype', () => {
    const t = show('code expired', locale)
    expect(heading()[0]!.props.accessibilityHint).toBe(t('auth.line.codeExpired'))
    expect(button(t('auth.verify'))).toBeUndefined()
    expect(inputs()[0]!.props.editable).toBe(false)
    expect(allText()).not.toContain(t('auth.errors.codeExpired'))
    press(t('auth.resendCode'))
    expect(handlers.resendCode).toHaveBeenCalledOnce()
  })

  it('names the lock with its countdown and offers no action the server refuses', () => {
    const t = show('locked out', locale)
    expect(heading()[0]!.props.accessibilityHint).toBe(t('auth.line.codeLocked', { time: '15:00' }))
    expect(textOf(byTestID('capacity-notice')[0]!)).toBe(t('auth.errors.tooManyAttempts'))
    expect(button(t('auth.verify'))).toBeUndefined()
    expect(button(t('auth.resendCode'))).toBeUndefined()
    expect(button(t('auth.changeEmail'))).toBeDefined()
  })

  it('shows the resend countdown, then the resend action', () => {
    const t = show('code', locale)
    expect(allText()).toContain(t('auth.resendIn', { time: '0:42' }))
    expect(button(t('auth.resendCode'))).toBeUndefined()
    close()
    show('resend ready', locale)
    expect(button(t('auth.resendCode'))).toBeDefined()
  })

  it.each(['resend ready', 'code expired'] as const)('puts the busy state on resend for %s', (state) => {
    const t = show(state, locale, { overrides: { isSubmitting: true, isResending: true } })
    expect(button(t('auth.resendCode'))!.props.accessibilityState).toMatchObject({ busy: true })
    if (state === 'code expired') expect(button(t('auth.verify'))).toBeUndefined()
    else expect(button(t('auth.verify'))!.props.accessibilityState).toMatchObject({ busy: false })
    expect(inputs()[0]!.props.editable).toBe(false)
  })

  it('blocks verify and resend until the human check passes, and keeps code entry open', () => {
    const turnstile = { turnstileSiteKey: 'test-site-key', turnstileResetKey: 0, onTurnstileToken: vi.fn(), codeDigits: ['1', '2', '3', '4', '5', '6'] }
    const t = show('resend ready', locale, { overrides: { ...turnstile, turnstileToken: null } })
    expect(button(t('auth.verify'))!.props.accessibilityHint).toBe(t('auth.turnstileLabel'))
    expect(button(t('auth.resendCode'))!.props.accessibilityState).toMatchObject({ disabled: true })
    expect(inputs()[0]!.props.editable).toBe(true)
    close()
    show('resend ready', locale, { overrides: { ...turnstile, turnstileToken: 'fresh-token' } })
    expect(button(t('auth.verify'))!.props.accessibilityHint).toBeUndefined()
    expect(button(t('auth.resendCode'))!.props.accessibilityState).toMatchObject({ disabled: false })
    expect(inputs()[0]!.props.editable).toBe(true)
  })

  it('keeps both legal links working when the locale reverses their order', async () => {
    const privacyLabel = locale === 'en' ? 'Privacy policy' : 'Política de privacidade'
    const termsLabel = locale === 'en' ? 'Terms' : 'Termos'
    const reordered = createInstance()
    await reordered.use(ICU).init({
      resources: { [locale]: { translation: { ...(locale === 'en' ? en : ptBR), auth: { ...(locale === 'en' ? en.auth : ptBR.auth), legalConsent: `First <privacy>${privacyLabel}</privacy>, then <terms>${termsLabel}</terms>.` } } } },
      lng: locale, fallbackLng: locale, initAsync: false,
    })
    show('email', locale)
    close()
    mocks.language = locale
    setI18n(reordered)
    mocks.flow = { ...createLoginScreenFixture('email', locale), ...handlers }
    act(() => { tree = create(<View style={{ width: 360, height: HEIGHT }}><LoginContent /></View>) })
    const links = tree!.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'link')
    expect(links.map(textOf)).toEqual([privacyLabel, termsLabel])
    expect(renderedText(tree!.root)).toContain(`First ${privacyLabel}, then ${termsLabel}.`)
    act(() => { (links[0]!.props.onPress as () => void)() })
    expect(handlers.openPrivacyPolicy).toHaveBeenCalledOnce()
    expect(handlers.openTerms).not.toHaveBeenCalled()
    act(() => { (links[1]!.props.onPress as () => void)() })
    expect(handlers.openTerms).toHaveBeenCalledOnce()
    setI18n(testI18n)
  })

  it.each([[1], [4]])('states the plan that waits with %i habits when the person comes from onboarding', (count) => {
    const t = show('from onboarding', locale, { overrides: { plannedHabitCount: count } })
    const line = t('auth.line.plan', { count })
    expect(line).toContain(String(count))
    expect(heading()[0]!.props.accessibilityHint).toBe(line)
    expect(button(t('auth.onboarding.continue'))).toBeDefined()
  })

  it('keeps the referral banner and the legal line with both links', () => {
    const t = show('referred', locale)
    expect(allText()).toContain(t('referral.loginBanner'))
    const links = tree!.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'link')
    expect(links).toHaveLength(2)
    act(() => { (links[0]!.props.onPress as () => void)(); (links[1]!.props.onPress as () => void)() })
    expect(handlers.openTerms).toHaveBeenCalledOnce()
    expect(handlers.openPrivacyPolicy).toHaveBeenCalledOnce()
  })

  it('shows the account that came back as one centred block with its one action', () => {
    const t = show('account back', locale)
    expect(heading().map(textOf)).toEqual([t('auth.accountBack.title')])
    expect(byTestID('orbit-mascot')[0]!.props['data-orbit-state' as never]).toBe('parado')
    expect(buttons()).toHaveLength(1)
    press(t('auth.accountBack.action'))
    expect(handlers.continueAccount).toHaveBeenCalledOnce()
  })

  it.each(['google', 'apple'] as const)('shows a failed %s callback as a full-surface state with Orbit in Parado, the message and the way back to sign-in', (provider) => {
    const t = show('email', locale, { callback: { state: 'failed', provider, onContinue: vi.fn() } })
    const message = t(provider === 'apple' ? 'auth.errors.appleError' : 'auth.errors.googleError')
    const state = byTestID('guided-callback-failure')[0]!
    expect(textOf(state)).toContain(message)
    const mascot = state.findAll((node) => node.props.testID === 'orbit-mascot' && typeof node.type === 'string')[0]!
    expect(mascot.props['data-orbit-state' as never]).toBe('parado')
    expect(mascot.props['data-orbit-face' as never]).toBe('rig')
    expect(byTestID('question-flow')).toHaveLength(0)
    expect(inputs()).toHaveLength(0)
    expect(buttons().map(nameOf)).toEqual([t('common.retry')])
    press(t('common.retry'))
    expect(byTestID('guided-callback-failure')).toHaveLength(0)
    expect(heading().map(textOf)).toEqual([t('auth.email')])
    expect(allText()).not.toContain(message)
    press(t('auth.signInWithGoogle'))
    expect(handlers.signInWithGoogle).toHaveBeenCalledOnce()
  })

  it.each(['google', 'apple'] as const)('returns to the email step with Orbit in Parado and no error text after the person cancels %s', (provider) => {
    const t = show('email', locale, { callback: { state: 'cancelled', provider, onContinue: vi.fn() } })
    expect(heading().map(textOf)).toEqual([t('auth.email')])
    expect(byTestID('orbit-mascot')[0]!.props['data-orbit-state' as never]).toBe('parado')
    expect(byTestID('guided-callback-failure')).toHaveLength(0)
    expect(allText()).not.toContain(t(provider === 'apple' ? 'auth.errors.appleError' : 'auth.errors.googleError'))
    expect(tree!.root.findAll((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0)
    expect(usableControls()).toEqual(expect.arrayContaining([t('auth.signInWithGoogle'), t('auth.sendCode')]))
  })

  it.each(['failed', 'cancelled'] as const)('keeps the provider line of the current surface with the flag off after a %s callback', (state) => {
    const t = show('email', locale, { guided: false, callback: { state, provider: 'google', onContinue: vi.fn() } })
    expect(byTestID('guided-callback-failure')).toHaveLength(0)
    expect(allText()).toContain(t('auth.errors.googleError'))
  })

  it('keeps the provider action busy while the callback waits', () => {
    const t = show('email', locale, { callback: { state: 'pending', provider: 'google', onContinue: vi.fn() } })
    expect((button(t('auth.signInWithGoogle'))!.props.accessibilityState as { busy?: boolean }).busy).toBe(true)
    expect(inputs()[0]!.props.editable).toBe(false)
  })

  it.each(authScreenStates)('keeps every control of the current surface in %s, with Orbit never resting and no old name', (state) => {
    show(state, locale, { guided: false })
    const currentControls = usableControls()
    const currentFields = inputs().length
    close()
    show(state, locale)
    const guidedControls = usableControls()
    for (const control of currentControls) expect(guidedControls, `${state}: ${control}`).toContain(control)
    expect(inputs()).toHaveLength(currentFields)
    const states = byTestID('orbit-mascot').map((node) => node.props['data-orbit-state' as never])
    expect(states).toEqual(['parado'])
    expect(allText()).not.toMatch(/astra/i)
    expect(tree!.root.findAll((node) => node.type === 'ActivityIndicator')).toHaveLength(0)
  })
})

describe('guided sign-in field contract on Android and iPhone', () => {
  it.each([true, false])('keeps the name, the autocomplete value and the order of every field, guided %s', (guided) => {
    show('email', 'en', { guided })
    const emailFields = tree!.root.findAll((node) => node.type === Input)
    expect(emailFields.map((field) => [field.props.name, field.props.autoComplete, field.props.kind])).toEqual([['email', 'email', 'email']])
    expect(inputs().map((input) => [input.props.autoComplete, input.props.keyboardType, input.props.textContentType])).toEqual([['email', 'email-address', undefined]])
    close()
    show('code', 'en', { guided })
    expect(inputs().map((input) => [input.props.autoComplete, input.props.textContentType])).toEqual([['email-otp', undefined]])
  })

  it.each([true, false])('keeps the one-time-code content type of the code field on iPhone, guided %s', (guided) => {
    const previous = Platform.OS
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' })
    try {
      show('code', 'en', { guided })
      expect(inputs().map((input) => [input.props.autoComplete, input.props.textContentType])).toEqual([[undefined, 'oneTimeCode']])
    } finally {
      close()
      Object.defineProperty(Platform, 'OS', { configurable: true, value: previous })
    }
  })
})

describe('guided sign-in motion, events and provider on Android', () => {
  it.each([false, true])('shakes a wrong code only with motion on, reduced %s', (reduced) => {
    mocks.reduced = reduced
    const timing = vi.spyOn(Animated, 'timing')
    show('code wrong', 'pt-BR')
    const shakes = timing.mock.calls.filter(([, config]) => config.duration === motionDurations.slow / 5)
    expect(shakes.length > 0).toBe(!reduced)
    timing.mockRestore()
  })

  it('reports the flow as sign_in with two steps and sends no typed text', () => {
    show('code', 'en')
    expect(captured('guided_flow_step_viewed')).toContainEqual({ flow: 'sign_in', step: 'code', step_count: 2 })
    expect(JSON.stringify(mocks.sdk.capture.mock.calls)).not.toContain('person@example.com')
  })

  it('reports the run as completed when the account came back, and never on a step or outside the provider', () => {
    mocks.sdk.capture.mockClear()
    show('email', 'en')
    close()
    show('code wrong', 'en')
    close()
    expect(captured('guided_flow_completed')).toEqual([])
    show('account back', 'en')
    expect(captured('guided_flow_completed')).toEqual([{ flow: 'sign_in', step_count: 2, used_ai_read: false }])
    close()
    mocks.sdk.capture.mockClear()
    show('account back', 'en', { guided: false })
    expect(captured('guided_flow_completed')).toEqual([])
  })

  it('renders the one-question sign-in inside the provider with no config', () => {
    mocks.language = 'en'
    void testI18n.changeLanguage('en')
    setI18n(testI18n)
    const fixture = createLoginScreenFixture('email', 'en')
    mocks.flow = { ...fixture, ...handlers }
    act(() => {
      tree = create(<View style={{ width: 360, height: HEIGHT }}><GuidedSignInProvider><LoginContent /></GuidedSignInProvider></View>)
    })
    expect(byTestID('question-flow')).toHaveLength(1)
    expect(heading().map(textOf)).toEqual([fixture.t('auth.email')])
  })

  it('renders the current surface outside the provider', () => {
    const t = show('email', 'en', { guided: false })
    expect(byTestID('question-flow')).toHaveLength(0)
    expect(heading().map(textOf)).toEqual([t('auth.emailTitle')])
    expect((button(t('auth.sendCode'))!.props.accessibilityState as { disabled?: boolean }).disabled).toBe(true)
  })
})

describe.each([320, 360, 384, 412])('guided sign-in block at %i px', (width) => {
  it.each(authLocales.flatMap((locale) => (['email', 'code', 'code expired', 'locked out'] as const).map((state) => ({ locale, state }))))('centres the $state block between the header and the primary action in $locale', ({ locale, state }) => {
    show(state, locale, { width })
    const step = state === 'email' ? 'email' : 'code'
    const boxes = measureSafeArea(tree!.toJSON(), (host) => host.type === 'ScrollView' ? 'free-area' : host.props.testID === `question-flow-step-${step}` ? 'block' : undefined, { width, height: HEIGHT })
    const free = boxes.get('free-area')!
    const block = boxes.get('block')!
    expect(free.bottom - free.top).toBeGreaterThan(block.bottom - block.top)
    expect(Math.abs((block.top + block.bottom) / 2 - (free.top + free.bottom) / 2)).toBeLessThanOrEqual(1)
  })

  it.each(authLocales.flatMap((locale) => (['google', 'apple'] as const).map((provider) => ({ locale, provider }))))('centres the failed $provider callback state in the screen in $locale', ({ locale, provider }) => {
    show('email', locale, { width, callback: { state: 'failed', provider, onContinue: vi.fn() } })
    const boxes = measureSafeArea(tree!.toJSON(), (host) => host.props.testID === 'guided-callback-failure' ? 'free-area' : host.props.testID === 'error-state' ? 'block' : undefined, { width, height: HEIGHT })
    const free = boxes.get('free-area')!
    const block = boxes.get('block')!
    expect(free.bottom - free.top).toBeGreaterThan(block.bottom - block.top)
    expect(Math.abs((block.top + block.bottom) / 2 - (free.top + free.bottom) / 2)).toBeLessThanOrEqual(1)
  })

  it.each(authLocales)('centres the account that came back in the screen in %s', (locale) => {
    show('account back', locale, { width })
    const boxes = measureSafeArea(tree!.toJSON(), (host) => host.props.testID === 'guided-account-back' ? 'free-area' : host.props.testID === 'guided-account-back-block' ? 'block' : undefined, { width, height: HEIGHT })
    const free = boxes.get('free-area')!
    const block = boxes.get('block')!
    expect(Math.abs((block.top + block.bottom) / 2 - (free.top + free.bottom) / 2)).toBeLessThanOrEqual(1)
  })
})
