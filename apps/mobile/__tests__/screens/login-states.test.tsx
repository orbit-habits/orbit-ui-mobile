import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import { setI18n } from 'react-i18next'
import { authLocales, authScreenStates, createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { loginRefusalHint } from '@orbit/shared/utils'
import { LoginContent } from '@/components/auth/login-content'
import { measureSafeArea, type GeometryHost } from '@/__tests__/support/safe-area-geometry'
import { __emitKeyboardEvent, __setWindowDimensions } from '../../test-mocks/react-native'
import { GOOGLE_SIGN_IN_BUTTON, resolveMotionPreset, type MotionScenario } from '@orbit/shared/theme'
import { pressableStyle } from '@/__tests__/support/press-feedback'

vi.mock('react-i18next', async (importActual) => ({
  ...(await importActual<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

const testI18n = createInstance()
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
void testI18n.use(ICU).init({
  resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } },
  lng: 'en', fallbackLng: 'en', initAsync: false,
})
setI18n(testI18n)

const { act, create } = require('react-test-renderer')
const mocks = vi.hoisted((): { flow: Record<string, unknown>; action: () => void; revealInput: (input: unknown) => void; theme: string } => ({
  flow: {}, action: vi.fn(), revealInput: vi.fn(), theme: 'dark',
}))
vi.mock('@/app/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('@/components/auth/turnstile-widget', () => ({
  TurnstileWidget: () => React.createElement('TurnstileWidget'),
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: mocks.theme }) }))
vi.mock('@/lib/motion', () => ({ usePrefersReducedMotion: () => true, toAnimatedEasing: (value: unknown) => value, useResolvedMotionPreset: (scenario: MotionScenario) => resolveMotionPreset(scenario, true) }))
vi.mock('@/components/ui/keyboard-aware-scroll-view', async (importOriginal) => {
  const { View } = await import('react-native')
  return { ...await importOriginal<typeof import('@/components/ui/keyboard-aware-scroll-view')>(), useKeyboardAwareInputReveal: () => ({ revealInput: mocks.revealInput }), KeyboardAwareScrollView: ({ children, contentContainerStyle }: {
    children: React.ReactNode; contentContainerStyle: unknown
  }) => <View testID="login-scroll-content" style={contentContainerStyle as React.ComponentProps<typeof View>['style']}>{children}</View> }
})

interface Node {
  type: unknown
  props: Record<string, unknown>
  children: (Node | string)[]
  findAll: (predicate: (node: Node) => boolean) => Node[]
}
function renderedText(node: Node): string {
  return node.children.map((child) => typeof child === 'string' ? child : renderedText(child)).join('')
}
function textOf(node: Node): string {
  return node.findAll((child) => child.type === 'Text')
    .flatMap((child) => [child.props.children].flat(Infinity)).filter((child) => typeof child === 'string').join('')
}
function buttons(root: Node): Node[] { return root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button') }
function button(root: Node, label: string) { return buttons(root).find((node) => textOf(node) === label || node.props.accessibilityLabel === label) }
const plain = (text: string) => text.replace(/[\s|]/g, '')
const spoken = (text: string) => text.replaceAll('|', ' ')
const said = (root: Node) => plain(textOf(root))
function jsonText(node: unknown): string {
  if (typeof node === 'string') return node
  const children = (node as { children?: unknown[] | null } | null)?.children
  return Array.isArray(children) ? children.map(jsonText).join('') : ''
}
function host(root: Node, type: string) { return root.findAll((node) => node.type === type) }
function setFixture(state: Parameters<typeof createLoginScreenFixture>[0], locale: typeof authLocales[number]) {
  const fixture = createLoginScreenFixture(state, locale)
  mocks.flow = { ...fixture, setEmail: mocks.action, sendCode: mocks.action, verifyCode: mocks.action,
    resendCode: mocks.action, backToEmail: mocks.action, signInWithGoogle: mocks.action,
    onCodeChange: mocks.action, continueAccount: mocks.action, openTerms: mocks.action, openPrivacyPolicy: mocks.action }
  return fixture
}
function render() {
  let tree: { root: Node; unmount: () => void; update: (element: React.ReactElement) => void; toJSON: () => GeometryHost }
  act(() => { tree = create(<LoginContent />) })
  return tree!
}

describe.each(authLocales)('mobile auth composition in %s', (locale) => {
  afterEach(() => vi.unstubAllEnvs())
  it('hides Apple sign-in without public client configuration', () => {
    vi.stubEnv('EXPO_PUBLIC_APPLE_CLIENT_ID', '')
    setFixture('email', locale)
    const tree = render()
    expect(textOf(tree.root)).not.toContain('auth.signInWithApple')
    expect(tree.root.findAll((node) => node.props.onClick === mocks.flow.signInWithApple && Boolean(node.props.onClick))).toHaveLength(0)
    act(() => tree.unmount())
  })

  beforeEach(() => {
    vi.clearAllMocks()
    void testI18n.changeLanguage(locale)
    setI18n(testI18n)
  })
  it.each([320, 1280].flatMap(width => [false, true].flatMap(apple =>
    (['email', 'google', 'offline'] as const).map(state => ({ width, apple, state })),
  )))('stacks the providers under the continue word at $width, Apple $apple, $state', ({ width, apple, state }) => {
    vi.stubEnv('EXPO_PUBLIC_APPLE_CLIENT_ID', apple ? 'test-client' : '')
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    const { t } = setFixture(state, locale)
    const tree = render()
    try {
      const bounds = measureSafeArea(tree.toJSON(), host =>
        host.props.accessibilityRole === 'button' ? jsonText(host) || (host.props.accessibilityLabel) : undefined,
      { width, height: 915 })
      const primary = bounds.get(t('auth.sendCode'))
      const providers = [t('auth.signInWithGoogle'), ...(apple ? ['auth.signInWithApple'] : [])].map((label) => bounds.get(label))
      expect(primary!.width).toBeGreaterThan(0)
      expect(providers.every(Boolean)).toBe(true)
      let previousBottom = primary!.bottom
      for (const provider of providers) {
        expect(provider!.left, 'the providers share one left edge').toBeCloseTo(providers[0]!.left, 1)
        if (width < 1024) expect(provider!.top).toBeGreaterThan(previousBottom)
        else {
          expect(provider!.left).toBeGreaterThan(primary!.left + primary!.width)
          if (provider !== providers[0]) expect(provider!.top).toBeGreaterThan(previousBottom)
        }
        expect(provider!.left + provider!.width).toBeLessThanOrEqual(width)
        previousBottom = provider!.bottom
      }
    } finally {
      act(() => tree.unmount())
      __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
    }
  })
  it.each(['email', 'code'] as const)('draws the %s step again as it rests once the keyboard has come and gone, and keeps its field and Continue while it is open', (step) => {
    const { t } = setFixture(step, locale)
    const tree = render()
    const drawn = () => JSON.stringify(tree.toJSON()).replaceAll(/,"__nativeTag":\d+/g, '')
    const resting = drawn()
    act(() => __emitKeyboardEvent('keyboardDidShow'))
    const typing = JSON.stringify(tree.toJSON())
    expect(resting.includes(t('auth.signInWithGoogle')), 'the email step rests with the providers').toBe(step === 'email')
    expect(typing.includes(t('auth.signInWithGoogle')), 'the providers step away while the keyboard covers the screen').toBe(false)
    expect(typing).toContain(t(step === 'email' ? 'auth.sendCode' : 'auth.verify'))
    expect(typing).toContain('TextInput')
    act(() => __emitKeyboardEvent('keyboardDidHide'))
    expect(drawn(), 'the same screen, whatever the native tags of the parts that came back').toEqual(resting)
    act(() => tree.unmount())
  })
  it('registers the focused code field so the scroll view can reveal it above the keyboard', () => {
    setFixture('code', locale)
    const tree = render()
    act(() => (host(tree.root, 'TextInput')[0]!.props.onFocus as () => void)())
    expect(mocks.revealInput).toHaveBeenCalledWith(expect.objectContaining({ measureInWindow: expect.any(Function) }), undefined)
    act(() => tree.unmount())
  })
  it('labels the email field and shows the drawn example address', () => {
    const { t } = setFixture('email', locale)
    const tree = render()
    const placeholder = locale === 'en' ? 'name@example.com' : 'nome@exemplo.com'
    const input = host(tree.root, 'TextInput')[0]
    const question = locale === 'en' ? 'What is your email?' : 'Qual é o seu e-mail?'
    expect(input?.props.accessibilityLabel).toBe(spoken(t('auth.email')))
    expect(question).toBe(spoken(t('auth.email')))
    expect(input?.props.placeholder).toBe(placeholder)
    expect(said(tree.root)).toContain(plain(t('auth.email')))
    act(() => tree.unmount())
  })
  it('blocks code requests while keeping code entry available until a mobile token exists', () => {
    const { t } = setFixture('resend ready', locale)
    mocks.flow.turnstileSiteKey = 'test-site-key'
    mocks.flow.turnstileToken = null
    mocks.flow.codeDigits = ['1', '2', '3', '4', '5', '6']
    const tree = render()
    expect(button(tree.root, t('auth.verify'))?.props.accessibilityHint, 'verify says why it will not send').toBe(loginRefusalHint(t, true, false))
    expect(button(tree.root, t('auth.resendCode'))?.props.disabled).toBe(true)
    expect(host(tree.root, 'TextInput')[0]?.props.editable).toBe(true)
    mocks.flow.turnstileToken = 'fresh-token'
    act(() => tree.update(<LoginContent />))
    expect(button(tree.root, t('auth.verify'))?.props.accessibilityHint).toBeUndefined()
    expect(button(tree.root, t('auth.resendCode'))?.props.disabled).toBe(false)
    expect(host(tree.root, 'TextInput')[0]?.props.editable).toBe(true)
    act(() => tree.unmount())
  })
  it('renders the complete localized legal sentence with both actions', () => {
    setFixture('email', locale)
    const tree = render()
    const sentence = locale === 'en'
      ? 'By continuing, you agree to the Terms and the Privacy policy'
      : 'Ao continuar, você concorda com os Termos e a Política de privacidade'
    expect(host(tree.root, 'Text').map(renderedText)).toContain(sentence)
    expect(host(tree.root, 'Text').filter((node) => node.props.accessibilityRole === 'link')).toHaveLength(2)
    act(() => tree.unmount())
  })
  it('keeps both legal actions when the locale reverses their order', () => {
    setFixture('email', locale)
    const privacyLabel = locale === 'en' ? 'Privacy policy' : 'Política de privacidade'
    const termsLabel = locale === 'en' ? 'Terms' : 'Termos'
    const termsAction = vi.fn()
    const privacyAction = vi.fn()
    mocks.flow.openTerms = termsAction
    mocks.flow.openPrivacyPolicy = privacyAction
    const reorderedI18n = createInstance()
    void reorderedI18n.use(ICU).init({
      resources: { [locale]: { translation: {
        ...(locale === 'en' ? en : ptBR),
        auth: { ...(locale === 'en' ? en.auth : ptBR.auth),
          legalConsent: `First <privacy>${privacyLabel}</privacy>, then <terms>${termsLabel}</terms>.` },
      } } },
      lng: locale, fallbackLng: locale, initAsync: false,
    })
    setI18n(reorderedI18n)
    const tree = render()
    const links = host(tree.root, 'Text').filter((node) => node.props.accessibilityRole === 'link')
    expect(links.map(textOf)).toEqual([privacyLabel, termsLabel])
    expect(renderedText(tree.root)).toContain(`First ${privacyLabel}, then ${termsLabel}.`)
    act(() => (links[0]!.props.onPress as () => void)())
    act(() => (links[1]!.props.onPress as () => void)())
    expect(privacyAction).toHaveBeenCalledTimes(1)
    expect(termsAction).toHaveBeenCalledTimes(1)
    act(() => tree.unmount())
  })
  it.each(['resend ready', 'code expired'] as const)('puts the busy state on resend for %s', (state) => {
    const { t } = setFixture(state, locale)
    mocks.flow.isSubmitting = true
    mocks.flow.isResending = true
    const tree = render()
    expect(button(tree.root, t('auth.resendCode'))?.props.accessibilityState).toMatchObject({ busy: true })
    if (state === 'code expired') expect(button(tree.root, t('auth.verify'))).toBeUndefined()
    else expect(button(tree.root, t('auth.verify'))?.props.accessibilityState).toMatchObject({ busy: false })
    expect(host(tree.root, 'TextInput')[0]!.props.editable).toBe(false)
    act(() => tree.unmount())
  })

  describe.each(['dark', 'light'])('%s theme', (theme) => {
    it.each(authScreenStates)('renders %s with its available recovery actions', (state) => {
      mocks.theme = theme
      const fixture = setFixture(state, locale)
      const { t } = fixture
      const tree = render()
      const { root } = tree
      expect(root.findAll((node) => node.props.testID === 'guided-login' || node.props.testID === 'guided-account-back').length).toBeGreaterThan(0)
      if (state === 'account back') {
        expect(said(root)).toContain(plain(t('auth.accountBack.title')))
        expect(buttons(root)).toHaveLength(1)
        act(() => (button(root, t('auth.accountBack.action'))!.props.onPress as () => void)())
        expect(mocks.action).toHaveBeenCalledTimes(1)
      } else if (fixture.step === 'email') {
        assertEmailState(root, state, fixture)
      } else {
        const inputs = host(root, 'TextInput')
        expect(inputs).toHaveLength(1)
        expect(inputs[0]!.props.value).toBe(fixture.codeDigits.join(''))
        const blocked = ['locked out', 'code expired'].includes(state)
        expect(inputs[0]!.props.editable).toBe(!['locked out', 'code expired', 'verifying'].includes(state))
        expect(Boolean(button(root, t('auth.verify')))).toBe(!blocked)
        expect(Boolean(button(root, t('auth.resendCode')))).toBe(['resend ready', 'code expired'].includes(state))
        if (state !== 'verifying') expect(button(root, t('auth.changeEmail'))).toBeDefined()
        if (state === 'locked out') {
          expect(root.findAll((node) => node.props.testID === 'capacity-notice').length).toBeGreaterThan(0)
          expect(textOf(root)).toContain(t('auth.errors.tooManyAttempts'))
          expect(textOf(root)).toMatch(/\d+:\d{2}/)
        }
      }
      if (state === 'code expired') {
        expect(said(root)).toContain(plain(t('auth.line.codeExpired')))
      } else if (fixture.errorMessage) {
        expect(host(root, 'Text').some((node) => node.props.accessibilityRole === 'alert' && node.props.children === fixture.errorMessage)).toBe(true)
      }
      act(() => tree.unmount())
    })
  })
  it('keeps offline neutral on the code step and explains disabled actions', () => {
    const { t } = setFixture('code wrong', locale)
    mocks.flow.isOnline = false
    mocks.flow.canResend = true
    const tree = render()
    expect(textOf(tree.root)).toContain(t('auth.errors.offline'))
    expect(button(tree.root, t('auth.verify'))?.props.accessibilityHint).toBe(loginRefusalHint(t, false, true))
    expect(button(tree.root, t('auth.resendCode'))?.props.disabled).toBe(true)
    expect(host(tree.root, 'Text').filter((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0)
    act(() => tree.unmount())
  })
  it('shows the invitation as its own screen before the email, and never over account-back', () => {
    const { t } = setFixture('email', locale)
    mocks.flow.showReferralBanner = true
    const tree = render()
    expect(said(tree.root)).toContain(plain(t('referral.loginTitle')))
    expect(said(tree.root)).toContain(plain(t('referral.loginBanner')))
    expect(host(tree.root, 'TextInput')).toHaveLength(0)
    act(() => (button(tree.root, t('onboarding.flow.continue'))!.props.onPress as () => void)())
    expect(host(tree.root, 'TextInput')).toHaveLength(1)
    expect(said(tree.root)).not.toContain(plain(t('referral.loginBanner')))
    setFixture('account back', locale)
    mocks.flow.showReferralBanner = true
    act(() => tree.update(<LoginContent />))
    expect(said(tree.root)).not.toContain(plain(t('referral.loginBanner')))
    act(() => tree.unmount())
  })

  it('uses the singular habit count on the email step', () => {
    const { t } = setFixture('from onboarding', locale)
    mocks.flow.plannedHabitCount = 1
    const tree = render()
    expect(textOf(tree.root)).toContain(t('auth.line.plan', { count: 1 }))
    act(() => tree.unmount())
  })
})


it('lets a callback failure yield to the next email validation result', () => {
  const { t } = setFixture('email', 'en')
  const callback = { state: 'failed' as const, onContinue: mocks.action }
  let tree: ReturnType<typeof render>
  act(() => { tree = create(<LoginContent callback={callback} />) })
  expect(textOf(tree!.root)).toContain(t('auth.errors.googleError'))
  expect(host(tree!.root, 'TextInput')).toHaveLength(0)
  act(() => (button(tree!.root, t('common.retry'))!.props.onPress as () => void)())
  setFixture('email invalid', 'en')
  act(() => tree!.update(<LoginContent callback={callback} />))
  expect(textOf(tree!.root)).toContain(t('auth.errors.invalidEmail'))
  expect(textOf(tree!.root)).not.toContain(t('auth.errors.googleError'))
  act(() => tree!.unmount())
})

function assertEmailState(root: Node, state: Parameters<typeof setFixture>[0], fixture: ReturnType<typeof setFixture>) {
  const { t } = fixture
        if (state === 'referred') {
          expect(said(root)).toContain(plain(t('referral.loginTitle')))
          expect(said(root)).toContain(plain(t('referral.loginBanner')))
          expect(button(root, t('onboarding.flow.continue'))).toBeDefined()
          return
        }
        const googleButton = button(root, t('auth.signInWithGoogle'))!
        expect(googleButton).toBeDefined()
        const marks = googleButton.findAll((node) => node.type === 'Svg' && node.props.testID === 'google-mark')
        if (fixture.isGoogleLoading) {
          expect(googleButton.props.accessibilityState).toMatchObject({ busy: true })
          expect(marks).toHaveLength(1)
          expect(googleButton.findAll((node) => node.type === 'View' && node.props.testID === 'skeleton-face')).toHaveLength(1)
          expect(googleButton.findAll((node) => node.type === 'ActivityIndicator')).toHaveLength(0)
        } else {
          expect(marks).toHaveLength(1)
          expect(marks[0]!.props).toMatchObject({ accessible: false, importantForAccessibility: 'no-hide-descendants', width: 20, height: 20 })
          expect(marks[0]!.props.accessibilityLabel).toBeUndefined()
          expect(marks[0]!.props.accessibilityRole).toBeUndefined()
          expect(host(marks[0]!, 'Path')).toHaveLength(4)
          expect(pressableStyle(googleButton, false)).toMatchObject({ minHeight: 44, gap: GOOGLE_SIGN_IN_BUTTON.gap })
        }
        const submit = button(root, t(fixture.fromOnboarding ? 'auth.onboarding.continue' : 'auth.sendCode'))!
        if (state === 'sending') expect(submit.props.accessibilityState).toMatchObject({ busy: true })
        if (state === 'offline') expect(submit.props.accessibilityHint).toBe(t('auth.errors.offline'))
        expect(host(root, 'Text').filter((node) => node.props.accessibilityRole === 'link')).toHaveLength(2)
        if (fixture.fromOnboarding) expect(textOf(root)).toContain(t('auth.line.plan', { count: 4 }))
        if (state === 'offline') {
          expect(textOf(root)).toContain(t('auth.errors.offline'))
          expect(textOf(root)).toContain(t('auth.googleOffline'))
          expect(host(root, 'Text').filter((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0)
        }
}
