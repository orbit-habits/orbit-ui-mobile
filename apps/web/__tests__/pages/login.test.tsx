import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, queryAllByRole, render, screen, waitFor, within } from '@testing-library/react'
import { createContext, useContext, useMemo, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Page, Route } from '@playwright/test'
import type { NamespaceKeys, NestedKeyOf } from 'next-intl'

const { smokeLocale } = vi.hoisted(() => ({ smokeLocale: { value: null as 'en' | 'pt-BR' | null } }))

const { mockResolveMotionPreset, mockUseReducedMotion } = vi.hoisted(() => ({
  mockUseReducedMotion: vi.fn(() => true),
  mockResolveMotionPreset: vi.fn(
    (scenario: string, reducedMotionEnabled = false) => ({
      scenario,
      enterDuration: 120,
      exitDuration: 90,
      enterEasing: [0, 0, 1, 1] as const,
      exitEasing: [0, 0, 1, 1] as const,
      shift: reducedMotionEnabled ? 0 : 12,
      scaleFrom: 1,
      scaleTo: 1,
      spring: 'soft' as const,
      reducedMotionEnabled,
    }),
  ),
}))

vi.mock('next-intl', async (importActual) => {
  const actual = await importActual<typeof import('next-intl')>()
  return {
    ...actual,
    useTranslations: (namespace?: NamespaceKeys<typeof en, NestedKeyOf<typeof en>>) => smokeLocale.value
      ? actual.createTranslator({ locale: smokeLocale.value, messages: smokeLocale.value === 'en' ? en : ptBR, namespace })
      : Object.assign(
      (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
      { rich: actual.createTranslator({ locale: 'en', messages: en }).rich },
    ),
    useLocale: () => smokeLocale.value ?? 'en',
  }
})

vi.mock('motion/react-m', async () => {
  const actual = await import('motion/react')
  return actual.m
})
vi.mock('motion/react', () => {
  const React = require('react')
  const motion = {
      div: function MockMotionComponent({
        children,
        ref,
        ...rest
      }: Record<string, unknown> & {
        children?: React.ReactNode
        ref?: React.Ref<unknown>
      }) {
        return React.createElement('div', { ...rest, ref }, children)
      },
      p: function MockMotionParagraph({
        children,
        ref,
        ...rest
      }: Record<string, unknown> & {
        children?: React.ReactNode
        ref?: React.Ref<unknown>
      }) {
        return React.createElement('p', { ...rest, ref }, children)
      },
  }

  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    motion,
    m: motion,
    domMin: {},
    LazyMotion: ({ children }: { children: React.ReactNode }) => children,
    useReducedMotion: mockUseReducedMotion,
  }
})

vi.mock('@orbit/shared/theme', async (importActual) => ({
  ...(await importActual<typeof import('@orbit/shared/theme')>()),
  resolveMotionPreset: mockResolveMotionPreset,
}))

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}))

vi.mock('@/components/auth/turnstile-widget', async (importActual) => {
  const actual = await importActual<typeof import('@/components/auth/turnstile-widget')>()
  return {
    TurnstileWidget: (props: Parameters<typeof actual.TurnstileWidget>[0]) => smokeLocale.value
      ? <actual.TurnstileWidget {...props} />
      : <button type="button" onClick={() => props.onToken('widget-token')}>Solve security check</button>,
  }
})

const mockPush = vi.fn()
const NavigationContext = createContext<{ path: string; navigate: (destination: string) => void }>({ path: '/login', navigate: mockPush })
let searchParamValues: Record<string, string | null> = {
  email: 'person@example.com',
  code: '123456',
  returnUrl: '/',
}
const mockSearchParams = () => new URLSearchParams(Object.entries(searchParamValues).flatMap(([key, value]) => value === null ? [] : [[key, value]]))
vi.mock('next/navigation', () => ({
  useRouter: () => {
    const { navigate } = useContext(NavigationContext)
    return { push: navigate, replace: navigate }
  },
  usePathname: () => new URL(useContext(NavigationContext).path, 'https://example.test').pathname,
  useSearchParams: () => {
    const { navigate, path } = useContext(NavigationContext)
    return navigate === mockPush ? mockSearchParams() : new URL(path, 'https://example.test').searchParams
  },
}))

vi.mock('@/stores/auth-store', async (importActual) => {
  const actual = await importActual<typeof import('@/stores/auth-store')>()
  return {
    ...actual,
    useAuthStore: Object.assign((selector?: (state: { isAuthenticated: boolean; sessionInactive: boolean }) => unknown) => selector
      ? selector({ isAuthenticated: false, sessionInactive: false }) : { setAuth: vi.fn() }, {
      getState: actual.useAuthStore.getState,
      subscribe: actual.useAuthStore.subscribe,
    }),
  }
})

vi.mock('@/lib/providers', () => ({ Providers: ({ children }: { children: React.ReactNode }) => children }))

const mockShowError = vi.fn()
vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showError: mockShowError }),
}))

const { mockIsOnline } = vi.hoisted(() => ({ mockIsOnline: { value: true } }))
vi.mock('@/hooks/use-offline', () => ({
  useOffline: () => ({ isOnline: mockIsOnline.value }),
}))

import LoginPage from '@/app/(auth)/login/page'
import AuthLayout from '@/app/(auth)/layout'
import { GuidedSignInProvider } from '@/components/auth/guided-sign-in-provider'
import OnboardingLayout from '@/app/(onboarding)/layout'
import OnboardingPage from '@/app/(onboarding)/onboarding/page'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

function SmokeRoutes({ visits }: { visits: string[] }) {
  const [path, setPath] = useState('/login')
  const navigation = useMemo(() => ({ path, navigate: (destination: string) => {
    visits.push(destination)
    setPath(destination)
  } }), [path, visits])
  const [queryClient] = useState(() => new QueryClient())
  return <QueryClientProvider client={queryClient}><NavigationContext.Provider value={navigation}>
    <output aria-label="Current URL">{path}</output>
    {path.startsWith('/onboarding')
      ? <OnboardingLayout><OnboardingPage /></OnboardingLayout>
      : <AuthLayout><LoginPage /></AuthLayout>}
  </NavigationContext.Provider></QueryClientProvider>
}

function renderGuidedLogin() {
  return render(<GuidedSignInProvider><LoginPage /></GuidedSignInProvider>)
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    mockPush.mockClear()
    mockShowError.mockClear()
    mockResolveMotionPreset.mockClear()
    mockUseReducedMotion.mockReset()
    mockUseReducedMotion.mockReturnValue(true)
    mockIsOnline.value = true
    searchParamValues = {
      email: 'person@example.com',
      code: '123456',
      returnUrl: '/',
    }
  })

  it('hides Apple sign-in without public client configuration', () => {
    vi.stubEnv('NEXT_PUBLIC_APPLE_CLIENT_ID', '')
    searchParamValues = { email: null, code: null, returnUrl: '/' }
    renderGuidedLogin()
    expect(screen.queryByRole('button', { name: 'auth.signInWithApple' })).not.toBeInTheDocument()
  })

  it('renders the one-question sign-in through the auth layout with no config', async () => {
    searchParamValues = { email: null, code: null, returnUrl: '/' }
    useOnboardingDraftStore.setState({ onboardingLocallyDone: true })
    render(<AuthLayout><LoginPage /></AuthLayout>)

    expect(await screen.findByRole('heading', { name: 'auth.email' })).toBeInTheDocument()
    expect(screen.queryByTestId('login-email-step-stack')).not.toBeInTheDocument()
  })

  it('renders one verification code input and exposes one-time-code autocomplete', async () => {
    renderGuidedLogin()

    const input = await screen.findByRole('textbox', { name: 'auth.verificationCode' })
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    expect(input).toHaveAttribute('autocomplete', 'one-time-code')
    expect(input).toHaveAttribute('name', 'verificationCode')
  })

  it('resolves auth motion presets with the reduced-motion preference', () => {
    renderGuidedLogin()

    expect(mockResolveMotionPreset).toHaveBeenCalledWith('route-replace', true)
  })
})


const { authRequests } = vi.hoisted(() => ({ authRequests: vi.fn() }))
vi.mock('@/app/(auth)/login/login-form-helpers', async (importActual) => ({
  ...(await importActual<typeof import('@/app/(auth)/login/login-form-helpers')>()),
  fetchAuthEndpoint: authRequests,
}))

vi.mock('@playwright/test', () => ({
  expect: (locator: SmokeDomLocator) => ({ toBeVisible: () => locator.assertVisible() }),
}))

import { authenticate } from '@/e2e/support/auth'

class SmokeDomLocator {
  constructor(readonly selector: string, readonly root: () => ParentNode = () => document,
    readonly matches = () => Array.from(root().querySelectorAll<HTMLElement>(selector))) {}

  element(): HTMLElement {
    const elements = this.matches()
    if (elements.length !== 1) throw new Error(`Actual rendered DOM has ${elements.length} matches for ${this.selector}`)
    return elements[0] as HTMLElement
  }

  locator(selector: string) {
    return new SmokeDomLocator(selector, () => this.element())
  }

  or(other: SmokeDomLocator) {
    return new SmokeDomLocator(`${this.selector} or ${other.selector}`, () => document,
      () => [...new Set([...this.matches(), ...other.matches()])])
  }

  async isVisible() {
    return this.matches().some((element) => !element.closest('[hidden]')
      && getComputedStyle(element).display !== 'none' && getComputedStyle(element).visibility !== 'hidden')
  }

  async fill(value: string) {
    const element = this.element()
    if (!(element instanceof HTMLInputElement)) throw new Error('fill requires an actual input')
    expect(element).toBeEnabled()
    if (element.name === 'verificationCode') {
      expect(value).toBe('123456')
      expect(element.value).toBe('')
    }
    await act(async () => { fireEvent.input(element, { target: { value } }) })
  }

  async click() {
    const element = this.element()
    await waitFor(() => expect(element).toBeEnabled())
    await act(async () => { fireEvent.click(element) })
  }

  async assertVisible() {
    await waitFor(() => {
      const element = this.element()
      expect(element).toBeInTheDocument()
      expect(element.closest('[hidden]')).toBeNull()
      expect(getComputedStyle(element).display).not.toBe('none')
      expect(getComputedStyle(element).visibility).not.toBe('hidden')
    })
  }
}

const verificationRequestBoundary = new Error('Real verification request started; session response remains pending')

class SmokeDomPage {
  readonly visits: string[] = []
  private view?: ReturnType<typeof render>

  constructor(readonly withRouteGate = false) {}

  async route(pattern: string, handler: (route: Pick<Route, 'fulfill'>) => Promise<void>) {
    expect(pattern).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js*')
    await handler({ fulfill: async ({ body } = {}) => {
      if (typeof body !== 'string') throw new Error('Widget script response must have a string body')
      window.eval(body)
    } })
  }

  async goto(path: string) {
    expect(path).toBe('/login')
    await act(async () => {
      this.view?.unmount()
      this.view = render(this.withRouteGate ? <SmokeRoutes visits={this.visits} />
        : <><form aria-label="Unrelated form"><button type="submit">Unrelated submit</button></form><GuidedSignInProvider><LoginPage /></GuidedSignInProvider></>)
    })
  }

  locator(selector: string) { return new SmokeDomLocator(selector) }

  getByRole(role: 'button', options: { name: string; exact: boolean }) {
    return new SmokeDomLocator(`${role} named ${options.name}`, () => document,
      () => queryAllByRole(document.body, role, options))
  }

  async waitForURL(predicate: (url: URL) => boolean, options?: { timeout: number }) {
    if (!options) {
      await waitFor(() => expect(predicate(new URL(screen.getByLabelText('Current URL').textContent!, 'https://example.test'))).toBe(true))
      return
    }
    expect(predicate(new URL('https://example.test/login'))).toBe(false)
    expect(predicate(new URL('https://example.test/'))).toBe(true)
    expect(options).toEqual({ timeout: 30_000 })
    await waitFor(() => expect(authRequests).toHaveBeenCalledTimes(2))
    throw verificationRequestBoundary
  }
}

describe('production smoke helper against LoginPage', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '')
    vi.stubEnv('SMOKE_TEST_EMAIL', 'smoke@example.test')
    vi.stubEnv('SMOKE_TEST_CODE', '123456')
    mockIsOnline.value = true
    mockPush.mockClear()
    searchParamValues = { email: null, code: null, returnUrl: '/' }
    authRequests.mockReset()
    authRequests.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/api/auth/send-code') return
      if (endpoint === '/api/auth/verify-code') return new Promise(() => {})
      throw new Error(`Unexpected auth endpoint ${endpoint}`)
    })
    localStorage.clear()
    useOnboardingDraftStore.setState(useOnboardingDraftStore.getInitialState())
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    smokeLocale.value = null
    delete (window as Window & { turnstile?: unknown }).turnstile
  })

  it('stops at the existing configuration boundary when the email secret is missing', async () => {
    vi.stubEnv('SMOKE_TEST_EMAIL', '')

    await expect(authenticate(new SmokeDomPage() as unknown as Page)).rejects.toThrow('SMOKE_TEST_EMAIL is required')

    expect(authRequests).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
  })
})
