import { RequestCookies } from 'next/dist/server/web/spec-extension/cookies'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import type { Profile, ThemeMode } from '@orbit/shared/types/profile'
import { useColorScheme } from '@/hooks/use-color-scheme'
import { useProfile } from '@/hooks/use-profile'
import { updateThemePreference } from '@/lib/actions/profile'
import { applyThemeTokensToDOM, canvasColor } from '@/lib/theme-dom'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
const toast = vi.hoisted(() => ({ showError: vi.fn(), showPersistentError: vi.fn() }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => toast }))
vi.mock('@/stores/auth-store', () => ({
  getHeldAccountId: () => 'account-a',
  useHeldAccountId: () => 'account-a',
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: true }),
}))
vi.mock('@/lib/actions/profile', () => ({ updateThemePreference: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/api-fetch', () => ({ fetchJson: vi.fn() }))

function setup(previous: ThemeMode) {
  applyThemeTokensToDOM('orange', previous)
  document.cookie = `orbit_theme_mode=${previous}; path=/`
  const profile = createMockProfile({ themePreference: previous })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  const wrapper = ({ children }: { children: ReactNode }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const chooser = renderHook(() => useColorScheme(), { wrapper })
  return { client, wrapper, chooser, profile }
}

function expectTheme(client: QueryClient, theme: ThemeMode) {
  expect(client.getQueryData<Profile>(profileKeys.detail())?.themePreference).toBe(theme)
  expect(document.cookie).toContain(`orbit_theme_mode=${theme}`)
  expect(document.documentElement.style.getPropertyValue('color-scheme')).toBe(theme)
  expect(document.documentElement.style.getPropertyValue('--bg')).toBe(canvasColor('orange', theme))
}

afterEach(() => vi.clearAllMocks())

describe('theme choice across profile consumers', () => {
  it('does not persist the system mode when a theme consumer mounts', () => {
    document.cookie = 'orbit_theme_mode=;max-age=0;path=/'
    document.documentElement.style.colorScheme = 'light'
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const chooser = renderHook(() => useColorScheme(), { wrapper })
    expect(chooser.result.current.currentTheme).toBe('light')
    expect(document.cookie).not.toContain('orbit_theme_mode')
  })

  it('does not turn system detection into a theme cookie', () => {
    document.cookie = 'orbit_theme_mode=;max-age=0;path=/'
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const chooser = renderHook(() => useColorScheme(), { wrapper })
    act(() => chooser.result.current.detectAndSaveThemeIfNeeded(null))
    expect(document.cookie).not.toContain('orbit_theme_mode')
  })

  it.each(['invalid', '%'])('ignores the invalid theme cookie %s during system detection', (value) => {
    const { chooser } = setup('light')
    document.cookie = `orbit_theme_mode=${value};path=/`
    expect(() => act(() => chooser.result.current.detectAndSaveThemeIfNeeded(null))).not.toThrow()
    expect(chooser.result.current.currentTheme).toBe('dark')
    expect(document.cookie).toContain(`orbit_theme_mode=${value}`)
  })

  it.each([['light', '%6cight'], ['dark', '%64ark']] as const)('matches the server decoding of an encoded %s cookie', (mode, value) => {
    const { chooser } = setup(mode)
    document.cookie = `orbit_theme_mode=${value};path=/`
    const serverCookies = new RequestCookies(new Headers({ cookie: document.cookie }))
    const serverTheme = serverCookies.get('orbit_theme_mode')?.value
    expect(serverTheme).toBe(mode)
    act(() => chooser.result.current.detectAndSaveThemeIfNeeded(null))
    expect(chooser.result.current.currentTheme).toBe(serverTheme)
    expect(updateThemePreference).not.toHaveBeenCalled()
  })

  it('keeps an explicit cookie when a profile has no theme preference', () => {
    const { chooser } = setup('light')
    act(() => chooser.result.current.detectAndSaveThemeIfNeeded(null))
    expect(chooser.result.current.currentTheme).toBe('light')
    expect(updateThemePreference).not.toHaveBeenCalled()
  })

  it.each([['dark', 'light'], ['light', 'dark']] as const)(
    'keeps %s to %s after navigation and a successful save', async (previous, chosen) => {
      let resolveSave: () => void = () => {}
      vi.mocked(updateThemePreference).mockImplementationOnce(() => new Promise<void>((resolve) => { resolveSave = resolve }))
      const { client, wrapper, chooser, profile } = setup(previous)
      await act(async () => chooser.result.current.applyTheme(chosen))
      const destination = renderHook(() => useProfile({ enabled: false, initialData: profile }), { wrapper })

      await waitFor(() => expect(destination.result.current.profile?.themePreference).toBe(chosen))
      expectTheme(client, chosen)
      await act(async () => resolveSave())
      expectTheme(client, chosen)
    },
  )

  it('restores the previous theme and preserves unrelated cache edits after a failed save', async () => {
    let rejectSave: (error: Error) => void = () => {}
    vi.mocked(updateThemePreference).mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectSave = reject }))
    const { client, wrapper, chooser, profile } = setup('dark')
    await act(async () => chooser.result.current.applyTheme('light'))
    const destination = renderHook(() => useProfile({ enabled: false, initialData: profile }), { wrapper })
    await waitFor(() => expect(destination.result.current.profile?.themePreference).toBe('light'))
    await act(async () => destination.result.current.patchProfile({ name: 'Changed' }))
    await act(async () => rejectSave(new Error('Save failed')))

    await waitFor(() => expect(destination.result.current.profile?.themePreference).toBe('dark'))
    expect(chooser.result.current.currentTheme).toBe('dark')
    expectTheme(client, 'dark')
    expect(client.getQueryData<Profile>(profileKeys.detail())?.name).toBe('Changed')
    expect(toast.showError).toHaveBeenCalledTimes(1)
    expect(toast.showError).toHaveBeenCalledWith('profile.analytics.saveError')
  })
})
