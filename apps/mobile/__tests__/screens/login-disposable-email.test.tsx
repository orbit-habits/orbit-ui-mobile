import React from 'react'
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { API } from '@orbit/shared/api'
import AuthCallbackScreen from '@/app/auth-callback'
import LoginScreen from '@/app/login'
import { i18n } from '@/lib/i18n'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { createAuthReturnUrlAttempt } from '@/lib/auth-flow'
import { AUTH_CALLBACK_URL, clearPendingGoogleAuthSession, markPendingGoogleAuthSession, setPendingGoogleAuthCallbackUrl } from '@/lib/google-auth-callback'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
vi.unmock('react-i18next')

const mocks = vi.hoisted(() => ({ rawUrl: null as string | null, signIn: vi.fn() }))
vi.mock('expo-router', () => ({
  useNavigation: () => ({ dispatch: vi.fn(), getState: () => ({ routes: [], index: 0 }) }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), setParams: vi.fn() }),
  useLocalSearchParams: () => ({}),
}))
vi.mock('expo-linking', () => ({ useLinkingURL: () => mocks.rawUrl }))
vi.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0' }))
vi.mock('react-native-webview', () => ({ WebView: () => null }))
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: vi.fn(), WebBrowserResultType: { DISMISS: 'dismiss', CANCEL: 'cancel' } }))
vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: () => Promise.resolve(new Uint8Array(32).fill(2)),
  digestStringAsync: () => Promise.resolve('digest'),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { HEX: 'hex', BASE64: 'base64' },
}))
vi.mock('expo-apple-authentication', () => ({ signInAsync: mocks.signIn, AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 } }))

type Node = ReactTestRenderer['root']
const disposable = { error: 'Orbit does not accept temporary email addresses. Use a permanent one.', errorCode: 'DISPOSABLE_EMAIL' }
const message = "Temporary email addresses don't work here. Use your regular email."
const mounted: ReactTestRenderer[] = []
let responses: Record<string, () => Response>

const textOf = (node: Node): string => node.findAll((child) => (child.type as unknown) === 'Text').map((child) => [child.props.children].flat().join('')).join('')
const alerts = (root: Node) => root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'alert').flatMap((node) => node.findAll((child) => (child.type as unknown) === 'Text').map(textOf))
const button = (root: Node, label: string) => root.findAll((node) => (node.type as unknown) === 'Pressable' && node.props.accessibilityRole === 'button').find((node) => textOf(node) === label)!
const emailField = (root: Node) => root.findAll((node) => (node.type as unknown) === 'TextInput')[0]!
const propsOf = (node: Node) => node.props as { onPress: () => void; onChangeText: (value: string) => void; accessibilityHint?: string; value?: string }

async function show(screen: React.ReactElement) {
  let tree!: ReactTestRenderer
  await act(async () => { tree = create(<I18nextProvider i18n={i18n}>{screen}</I18nextProvider>); await Promise.resolve() })
  mounted.push(tree)
  return tree.root
}

beforeEach(async () => {
  Platform.OS = 'android'
  __setOrbitWidgetModuleForTests({ saveToken: () => Promise.resolve(), clearToken: () => Promise.resolve(), syncTheme: () => Promise.resolve(), syncWidgetData: () => Promise.resolve() })
  mocks.rawUrl = null
  responses = {}
  vi.stubEnv('EXPO_PUBLIC_TURNSTILE_SITE_KEY', '')
  vi.stubEnv('EXPO_PUBLIC_APPLE_CLIENT_ID', 'services-id')
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    const route = Object.keys(responses).find((key) => url.endsWith(key))
    return route && (init?.method ?? 'GET') === 'POST' ? Promise.resolve(responses[route]!()) : Promise.reject(new Error(`Unexpected request: ${url}`))
  })
  mocks.signIn.mockImplementation((request: { state: string }) => Promise.resolve({
    user: 'apple-user', email: null, fullName: null, realUserStatus: 1, state: request.state, authorizationCode: 'single-use-code', identityToken: 'identity-token',
  }))
  await i18n.changeLanguage('en')
})
afterEach(async () => {
  await act(async () => { await Promise.resolve(); mounted.splice(0).forEach((tree) => tree.unmount()) })
  await clearPendingGoogleAuthSession()
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks()
})

describe('a temporary email address at mobile sign-in', () => {
  it('is named at the email field and the typed address stays', async () => {
    responses[API.auth.sendCode] = () => Response.json(disposable, { status: 400 })
    const root = await show(<LoginScreen />)
    await act(() => { propsOf(emailField(root)).onChangeText('new@mailinator.com') })
    await act(() => { propsOf(button(root, 'Continue')).onPress() })
    expect(propsOf(emailField(root)).accessibilityHint).toBe(message)
    expect(propsOf(emailField(root)).value).toBe('new@mailinator.com')
  })

  it('is named where the Apple failure shows on iPhone, and another Apple failure keeps the Apple text', async () => {
    Platform.OS = 'ios'
    responses[API.auth.appleNative] = () => Response.json(disposable, { status: 401 })
    const root = await show(<LoginScreen />)
    await act(() => { propsOf(button(root, 'Continue with Apple')).onPress() })
    expect(alerts(root)).toContain(message)

    mocks.signIn.mockRejectedValue(new Error('apple failed'))
    await act(() => { propsOf(button(root, 'Continue with Apple')).onPress() })
    expect(alerts(root)).toContain(i18n.t('auth.errors.appleError'))
  })

  it('is named where the Google failure shows', async () => {
    const attempt = createAuthReturnUrlAttempt()
    mocks.rawUrl = `${AUTH_CALLBACK_URL}?code=one-use&state=s`
    await markPendingGoogleAuthSession(attempt, 'verifier', 's')
    setPendingGoogleAuthCallbackUrl(mocks.rawUrl, attempt)
    responses[API.auth.googleCode] = () => Response.json(disposable, { status: 401 })
    const root = await show(<AuthCallbackScreen />)
    await vi.waitFor(() => expect(alerts(root)).toContain(message))
  })
})
