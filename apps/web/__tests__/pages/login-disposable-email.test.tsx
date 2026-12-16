import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { API } from '@orbit/shared/api'
import { AuthCallbackContent } from '@/app/(auth)/auth-callback/auth-callback-content'
import { LoginContent } from '@/app/(auth)/login/login-content'
import { useAuthStore } from '@/stores/auth-store'
import { installWebLocks } from '../helpers/web-locks'

const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => window.location.pathname,
}))

const fetchMock = vi.fn<typeof fetch>()
const disposable = { error: 'Orbit does not accept temporary email addresses. Use a permanent one.', errorCode: 'DISPOSABLE_EMAIL' }
const message = en.auth.errors.disposableEmail

function mount(children: React.ReactNode) {
  return render(<NextIntlClientProvider locale="en" messages={en}>{children}</NextIntlClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  installWebLocks()
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '')
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
  useAuthStore.setState(useAuthStore.getInitialState())
  sessionStorage.clear()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('a temporary email address at web sign-in', () => {
  it('is named at the email field and the typed address stays', async () => {
    fetchMock.mockResolvedValue(Response.json(disposable, { status: 400 }))
    mount(<LoginContent />)
    const field = screen.getByRole('textbox', { name: en.auth.email })
    fireEvent.change(field, { target: { value: 'new@mailinator.com' } })
    fireEvent.click(screen.getByRole('button', { name: en.auth.sendCode }))
    await waitFor(() => expect(field).toHaveAccessibleDescription(message))
    expect(message).toBe("Temporary email addresses don't work here. Use your regular email.")
    expect(field).toHaveValue('new@mailinator.com')
  })

  it('is named where the Google failure shows, and another Google failure keeps the Google text', async () => {
    window.history.replaceState(null, '', '/auth-callback?code=new&state=oauth-state')
    fetchMock.mockResolvedValue(Response.json(disposable, { status: 401 }))
    mount(<AuthCallbackContent pendingWebStates={{ apple: null, google: null }} />)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(message))
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/google/code', expect.objectContaining({ method: 'POST' }))
    cleanup()

    fetchMock.mockResolvedValue(Response.json({ error: 'Unauthorized' }, { status: 401 }))
    mount(<AuthCallbackContent pendingWebStates={{ apple: null, google: null }} />)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(en.auth.errors.googleError))
    expect(screen.getByRole('alert')).not.toHaveTextContent(message)
  })

  it('is named where the Apple failure shows', async () => {
    window.history.replaceState(null, '', '/auth-callback?provider=apple&handoff=handoff-code&state=apple-state')
    fetchMock.mockResolvedValue(Response.json(disposable, { status: 401 }))
    mount(<AuthCallbackContent pendingWebStates={{ apple: 'apple-state', google: null }} />)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(message))
    expect(fetchMock).toHaveBeenCalledWith(API.auth.appleHandoff, expect.objectContaining({ method: 'POST' }))
  })
})
