import { Component, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import GlobalError from '@/app/global-error'
import { DesktopWindowBar } from '@/components/desktop-window-bar'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { ApiClientError } from '@orbit/shared/utils'

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))
vi.mock('@/app/fonts', () => ({
  spaceGrotesk: { variable: 'font-display' },
  geistMono: { variable: 'font-mono' },
  geist: { variable: 'font-geist' },
}))

const roots: Root[] = []

function mountAsDocumentRoot(element: ReactNode) {
  const root = createRoot(document)
  roots.push(root)
  act(() => { root.render(element) })
  return { rerender: (next: ReactNode) => act(() => { root.render(next) }) }
}

afterEach(() => {
  act(() => { for (const root of roots.splice(0)) root.unmount() })
  vi.restoreAllMocks()
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-desktop-window-bar')
  document.cookie = 'orbit_theme_mode=;max-age=0;path=/'
  document.cookie = 'i18n_locale=;max-age=0;path=/'
})

describe('standalone global error screen', () => {
  it.each(['en', 'pt-BR'])('retains account replacement guidance in %s', locale => {
    document.cookie = `i18n_locale=${locale};path=/`
    const messages = locale === 'en' ? en : pt
    mountAsDocumentRoot(<GlobalError error={new ApiClientError(409, '', { code: 'ACCOUNT_CHANGED' })} retry={vi.fn()} />)
    expect(screen.getByText(messages.errors.api.accountChanged)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: messages.errorScreen.reload })).toBeEnabled()
  })

  it.each(['en', 'pt-BR'])('says in words that there is no connection in %s', locale => {
    document.cookie = `i18n_locale=${locale};path=/`
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const messages = locale === 'en' ? en : pt
    mountAsDocumentRoot(<GlobalError error={new Error('chunk')} retry={vi.fn()} />)
    expect(screen.getByRole('heading')).toHaveTextContent(messages.offline.title.replace('|', ' '))
    expect(screen.getByText(messages.todayAi.offline)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: messages.common.retry })).toBeEnabled()
  })

  it.each(['en', 'pt-BR'])('retains the throttle countdown and retry deadline in %s', async locale => {
    vi.useFakeTimers()
    document.cookie = `i18n_locale=${locale};path=/`
    const messages = locale === 'en' ? en : pt
    const retry = vi.fn()
    const retryAt = Date.now() + 42000
    const error = new ApiClientError(429, '', { data: { retryAfterUtc: new Date(retryAt).toISOString() } })
    mountAsDocumentRoot(<GlobalError error={error} retry={retry} />)
    expect(screen.getByRole('heading', { name: messages.pro.slow.title.replace('|', ' ') })).toBeInTheDocument()
    expect(screen.getByText(messages.errorScreen.throttleBody)).toBeInTheDocument()
    expect(screen.getByRole('timer')).toHaveTextContent('0:42')
    expect(screen.getByRole('button', { name: messages.errorScreen.retry })).toBeDisabled()
    await act(async () => { await vi.advanceTimersByTimeAsync(42000) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.errorScreen.retry })) })
    expect(retry).toHaveBeenCalledOnce()
  })

  it.each([
    ['en', 'light'], ['en', 'dark'], ['pt-BR', 'light'], ['pt-BR', 'dark'],
  ] as const)('renders and retries without app providers in %s with %s tokens', async (locale, themeMode) => {
    document.cookie = `i18n_locale=${locale};path=/`
    document.cookie = `orbit_theme_mode=${themeMode};path=/`
    const retry = vi.fn()
    const messages = locale === 'en' ? en : pt

    mountAsDocumentRoot(<GlobalError error={new Error('private startup failure')} retry={retry} />)

    const heading = screen.getByRole('heading', { name: messages.errorScreen.title })
    expect(screen.getByText(messages.errorScreen.body)).toBeInTheDocument()
    expect(screen.queryByText('private startup failure')).not.toBeInTheDocument()
    expect(heading.closest('html')?.style.getPropertyValue('--bg')).toBe(resolveWebThemeVariables('orange', themeMode)['--bg'])
    fireEvent.click(screen.getByRole('button', { name: messages.errorScreen.retry }))
    await waitFor(() => expect(retry).toHaveBeenCalledOnce())
  })

  it.each([
    { language: 'en-US', messages: en }, { language: 'pt-BR', messages: pt },
  ])('tells a first visitor with $language and no connection what happened, and tries again', async ({ language, messages }) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(language)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const retry = vi.fn()
    mountAsDocumentRoot(<GlobalError error={new TypeError('Failed to fetch')} retry={retry} />)

    expect(screen.getByRole('heading', { name: messages.offline.title })).toBeInTheDocument()
    expect(screen.getByText(messages.todayAi.offline)).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.common.retry })) })
    expect(retry).toHaveBeenCalledOnce()
  })

  it.each(['light', 'dark'] as const)('uses system %s tokens when no cookie exists', (mode) => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: mode === 'light', addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList)
    mountAsDocumentRoot(<GlobalError error={new Error('startup failure')} retry={vi.fn()} />)
    const root = screen.getByRole('heading', { name: en.errorScreen.title }).closest('html')!
    expect(root.style.getPropertyValue('--bg')).toBe(resolveWebThemeVariables('orange', mode)['--bg'])
    expect(root.style.colorScheme).toBe(mode)
    expect(document.cookie).not.toContain('orbit_theme_mode')
  })

  it.each([
    ['%', true], ['%6cight', false],
  ] as const)('handles theme cookie %s with the same decoding rule as the app', (value, systemLight) => {
    document.cookie = `orbit_theme_mode=${value};path=/`
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: systemLight, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList)
    mountAsDocumentRoot(<GlobalError error={new Error('startup failure')} retry={vi.fn()} />)
    const root = screen.getByRole('heading', { name: en.errorScreen.title }).closest('html')!
    expect(root.style.colorScheme).toBe('light')
    expect(root.style.getPropertyValue('--bg')).toBe(resolveWebThemeVariables('orange', 'light')['--bg'])
    expect(document.cookie).toContain(`orbit_theme_mode=${value}`)
  })

  it('renders with default tokens when theme preferences are missing', () => {
    mountAsDocumentRoot(<GlobalError error={new Error('private startup failure')} retry={vi.fn()} />)

    const heading = screen.getByRole('heading', { name: en.errorScreen.title })
    expect(heading.closest('html')?.style.getPropertyValue('--bg')).toBe(resolveWebThemeVariables('orange', 'dark')['--bg'])
    expect(screen.getByRole('button', { name: en.errorScreen.retry })).toBeEnabled()
  })

  it('lets the desktop shell restore its native window frame when it replaces the root layout and its Orbit bar', () => {
    document.documentElement.setAttribute('data-desktop-window-bar', 'windows')
    const invoke = vi.fn<(command: string, payload: { action: string; drawn?: boolean }) => Promise<boolean>>(async () => false)
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const root = (crash: boolean) => <RootBoundary><NextIntlClientProvider locale="en" messages={en}><DesktopWindowBar /><RootCrash crash={crash} /></NextIntlClientProvider></RootBoundary>
    const view = mountAsDocumentRoot(root(false))
    expect(screen.getByRole('group', { name: en.desktopWindow.controls })).toBeInTheDocument()
    view.rerender(root(true))
    expect(screen.getByRole('heading', { name: en.errorScreen.title })).toBeInTheDocument()
    expect(document.documentElement).not.toHaveAttribute('data-desktop-window-bar')
    expect(screen.queryByRole('group', { name: en.desktopWindow.controls })).toBeNull()
    expect(invoke.mock.calls.filter(([, payload]) => payload.action === 'bar').map(([, payload]) => payload.drawn)).toEqual([true, false])
  })
})

class RootBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    return this.state.error ? <GlobalError error={this.state.error} retry={vi.fn()} /> : this.props.children
  }
}

function RootCrash({ crash }: Readonly<{ crash: boolean }>) {
  if (crash) throw new Error('root layout failure')
  return null
}
