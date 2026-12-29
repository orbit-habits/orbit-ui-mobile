import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook as renderTestingHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'
import { motionDurations } from '@orbit/shared/theme'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { Profile, ThemeMode } from '@orbit/shared/types/profile'

const heldAccount = vi.hoisted(() => ({ id: null as string | null }))
const accountGeneration = vi.hoisted(() => ({ current: 0 }))
const showPersistentError = vi.hoisted(() => vi.fn())
const showError = vi.hoisted(() => vi.fn())

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError, showError }) }))
vi.mock('@/stores/auth-store', () => ({ getHeldAccountId: () => heldAccount.id }))
vi.mock('@/lib/session-epoch', () => ({ getAccountGeneration: () => accountGeneration.current }))

vi.mock('@/lib/actions/profile', () => ({
  updateThemePreference: vi.fn().mockResolvedValue(undefined),
}))

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  configurable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})

let mockCookies: Record<string, string> = {}
Object.defineProperty(document, 'cookie', {
  get: () =>
    Object.entries(mockCookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; '),
  set: (value: string) => {
    const parts = value.split(';')
    const [nameValue] = parts
    if (nameValue) {
      const eqIdx = nameValue.indexOf('=')
      if (eqIdx >= 0) {
        const name = nameValue.slice(0, eqIdx).trim()
        const val = nameValue.slice(eqIdx + 1).trim()
        mockCookies[name] = decodeURIComponent(val)
      }
    }
  },
  configurable: true,
})

let bootstrapTheme = ''
const mockSetProperty = vi.fn((property: string, value: string) => {
  if (property === 'color-scheme') bootstrapTheme = value
})
const rootClasses = new Set<string>()
const mockClassList = {
  add: vi.fn((...tokens: string[]) => { for (const token of tokens) rootClasses.add(token) }),
  remove: vi.fn((...tokens: string[]) => { for (const token of tokens) rootClasses.delete(token) }),
  contains: (token: string) => rootClasses.has(token),
}

function paintBootstrapTheme(theme: ThemeMode) {
  bootstrapTheme = theme
  rootClasses.add(theme)
}

function crossfadeStarts() {
  return mockClassList.add.mock.calls.filter((tokens) => tokens.includes('theme-transitioning')).length
}

Object.defineProperty(document, 'documentElement', {
  value: {
    style: { setProperty: mockSetProperty, getPropertyValue: (name: string) => mockSetProperty.mock.calls.filter((call: unknown[]) => call[0] === name).at(-1)?.[1] ?? '', get colorScheme() { return bootstrapTheme } },
    classList: mockClassList,
  },
  writable: true,
  configurable: true,
})

vi.spyOn(document, 'querySelector').mockImplementation(() => null)

import { useColorScheme } from '@/hooks/use-color-scheme'
import { ThemeToggle } from '@/components/ui/theme-toggle'

let queryClient: QueryClient

function Wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client: queryClient }, children)
}

function renderHook<Result>(hook: () => Result) {
  return renderTestingHook(hook, { wrapper: Wrapper })
}

describe('useColorScheme', () => {
  it('hydrates the dark toggle before revealing a stored light theme', async () => {
    mockCookies['orbit_theme_mode'] = 'light'
    const html = renderToString(React.createElement(Wrapper, null, React.createElement(ThemeToggle)))
    expect(html).toContain('settings.theme.switchToLight')
    const container = document.createElement('div')
    container.innerHTML = html
    document.body.append(container)
    const recoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, React.createElement(Wrapper, null, React.createElement(ThemeToggle)), { onRecoverableError: recoverableError })
    })
    expect(recoverableError).not.toHaveBeenCalled()
    expect(container.querySelector('button')).toHaveAttribute('aria-label', 'settings.theme.switchToDark')
    await act(async () => root?.unmount())
    container.remove()
  })
  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    mockCookies = {}
    bootstrapTheme = ''
    heldAccount.id = null
    accountGeneration.current = 0
    showPersistentError.mockClear()
    showError.mockClear()
    mockSetProperty.mockClear()
    rootClasses.clear()
    mockClassList.add.mockClear()
    mockClassList.remove.mockClear()
  })

  it('uses the granted scheme', () => {
    const { result } = renderHook(() => useColorScheme())
    expect(result.current.currentScheme).toBe('orange')
  })

  it('replaces a stored scheme cookie with the granted scheme', () => {
    mockCookies['orbit_color_scheme'] = 'rose'
    const { result } = renderHook(() => useColorScheme())
    expect(result.current.currentScheme).toBe('orange')
    expect(mockCookies['orbit_color_scheme']).toBe('orange')
  })

  it('defaults to dark theme', () => {
    const { result } = renderHook(() => useColorScheme())
    expect(result.current.currentTheme).toBe('dark')
  })

  it('reads theme from cookie', () => {
    mockCookies['orbit_theme_mode'] = 'light'
    const { result } = renderHook(() => useColorScheme())
    expect(result.current.currentTheme).toBe('light')
  })

  it.each([undefined, 'dark'])('preserves the server light theme with cookie %s', (cookieTheme) => {
    paintBootstrapTheme('light')
    if (cookieTheme) mockCookies['orbit_theme_mode'] = cookieTheme
    const { result } = renderHook(() => useColorScheme())
    expect(result.current.currentTheme).toBe('light')
    expect(mockSetProperty).toHaveBeenCalledWith('color-scheme', 'light')
    expect(mockClassList.add).not.toHaveBeenCalledWith('dark')
  })

  it('applyTheme updates current theme', () => {
    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.applyTheme('light')
    })

    expect(result.current.currentTheme).toBe('light')
  })

  it.each(['applyTheme', 'syncThemeFromProfile'] as const)('shares %s changes with another mounted hook', (update) => {
    const chooser = renderHook(() => useColorScheme())
    const preferences = renderHook(() => useColorScheme())

    act(() => chooser.result.current[update]('light'))

    expect(chooser.result.current.currentTheme).toBe('light')
    expect(preferences.result.current.currentTheme).toBe('light')
    act(() => preferences.result.current.toggleTheme())
    expect(chooser.result.current.currentTheme).toBe('dark')
    expect(preferences.result.current.currentTheme).toBe('dark')
  })

  it('does not restore the old theme after another account replaces the tab', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    let rejectUpdate: ((error: unknown) => void) | undefined
    vi.mocked(updateThemePreference).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      rejectUpdate = reject
    }))
    heldAccount.id = 'account-a'
    const { result } = renderHook(() => useColorScheme())

    act(() => result.current.applyTheme('light'))
    heldAccount.id = 'account-b'
    await act(async () => rejectUpdate?.({ code: 'ACCOUNT_CHANGED', status: 409 }))

    expect(mockCookies['orbit_theme_mode']).toBe('light')
    expect(showPersistentError).toHaveBeenCalledWith('errors.api.accountChanged', 'errorScreen.reload')
  })

  it('does not restore an old theme after re-login to the same account', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    let rejectUpdate: ((error: unknown) => void) | undefined
    vi.mocked(updateThemePreference).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      rejectUpdate = reject
    }))
    heldAccount.id = 'account-a'
    const { result } = renderHook(() => useColorScheme())

    act(() => result.current.applyTheme('light'))
    accountGeneration.current += 1
    await act(async () => rejectUpdate?.(new Error('Network failed')))

    expect(mockCookies['orbit_theme_mode']).toBe('light')
    expect(result.current.currentTheme).toBe('light')
  })

  it('puts the old theme back and says one time that the change was not saved when the save fails', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    vi.mocked(updateThemePreference).mockRejectedValueOnce(new Error('Internal Server Error'))
    const { result } = renderHook(() => useColorScheme())

    await act(async () => result.current.applyTheme('light'))

    expect(result.current.currentTheme).toBe('dark')
    expect(showError).toHaveBeenCalledTimes(1)
    expect(showError).toHaveBeenCalledWith('profile.analytics.saveError')
  })

  it('keeps the theme and says at once that there is no connection when the browser is offline', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    vi.mocked(updateThemePreference).mockClear()
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { result } = renderHook(() => useColorScheme())

    act(() => result.current.applyTheme('light'))
    offline.mockRestore()

    expect(result.current.currentTheme).toBe('dark')
    expect(showError).toHaveBeenCalledTimes(1)
    expect(showError).toHaveBeenCalledWith('errors.offlineChange')
    expect(updateThemePreference).not.toHaveBeenCalled()
  })

  it('toggleTheme switches between dark and light', () => {
    const { result } = renderHook(() => useColorScheme())

    expect(result.current.currentTheme).toBe('dark')

    act(() => {
      result.current.toggleTheme()
    })

    expect(result.current.currentTheme).toBe('light')

    act(() => {
      result.current.toggleTheme()
    })

    expect(result.current.currentTheme).toBe('dark')
  })

  it('syncThemeFromProfile updates theme when DB differs', () => {
    const { result } = renderHook(() => useColorScheme())
    expect(result.current.currentTheme).toBe('dark')

    act(() => {
      result.current.syncThemeFromProfile('light')
    })

    expect(result.current.currentTheme).toBe('light')
  })

  it('syncThemeFromProfile ignores null', () => {
    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.syncThemeFromProfile(null)
    })

    expect(result.current.currentTheme).toBe('dark')
  })

  it('syncThemeFromProfile ignores undefined', () => {
    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.syncThemeFromProfile(undefined)
    })

    expect(result.current.currentTheme).toBe('dark')
  })

  it('syncThemeFromProfile ignores invalid theme', () => {
    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.syncThemeFromProfile('nonexistent')
    })

    expect(result.current.currentTheme).toBe('dark')
  })

  it.each([
    ['a chosen theme', (hook: ReturnType<typeof useColorScheme>) => hook.applyTheme('dark', false)],
    ['a theme from the profile', (hook: ReturnType<typeof useColorScheme>) => hook.syncThemeFromProfile('dark')],
    ['first-run detection', (hook: ReturnType<typeof useColorScheme>) => hook.detectAndSaveThemeIfNeeded(null)],
  ] as const)('crossfades %s after the first paint once, as the mobile provider does', (_source, change) => {
    paintBootstrapTheme('light')
    const { result } = renderHook(() => useColorScheme())
    expect(crossfadeStarts()).toBe(0)

    act(() => change(result.current))

    expect(result.current.currentTheme).toBe('dark')
    expect(rootClasses.has('dark')).toBe(true)
    expect(crossfadeStarts()).toBe(1)
  })

  it('keeps the crossfade window when the store sync applies the theme that is already on screen', () => {
    vi.useFakeTimers()
    try {
      paintBootstrapTheme('light')
      const { result } = renderHook(() => useColorScheme())

      act(() => result.current.applyTheme('dark', false))

      expect(crossfadeStarts()).toBe(1)
      act(() => { vi.advanceTimersByTime(motionDurations.theme - 1) })
      expect(rootClasses.has('theme-transitioning')).toBe(true)
      act(() => { vi.advanceTimersByTime(1) })
      expect(rootClasses.has('theme-transitioning')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['a same-theme profile sync', (hook: ReturnType<typeof useColorScheme>) => hook.syncThemeFromProfile('light')],
    ['a same-theme choice', (hook: ReturnType<typeof useColorScheme>) => hook.applyTheme('light', false)],
  ] as const)('applies %s without a crossfade', (_source, change) => {
    paintBootstrapTheme('light')
    const { result } = renderHook(() => useColorScheme())

    act(() => change(result.current))

    expect(result.current.currentTheme).toBe('light')
    expect(crossfadeStarts()).toBe(0)
  })

  it('syncThemeFromProfile does nothing when themes match', () => {
    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.syncThemeFromProfile('dark')
    })

    expect(result.current.currentTheme).toBe('dark')
  })

  it('detectAndSaveThemeIfNeeded no-ops when DB has dark', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const mock = vi.mocked(updateThemePreference)
    mock.mockClear()

    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.detectAndSaveThemeIfNeeded('dark')
    })

    expect(mock).not.toHaveBeenCalled()
  })

  it('detectAndSaveThemeIfNeeded no-ops when DB has light', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const mock = vi.mocked(updateThemePreference)
    mock.mockClear()

    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.detectAndSaveThemeIfNeeded('light')
    })

    expect(mock).not.toHaveBeenCalled()
  })

  it('detectAndSaveThemeIfNeeded persists detected theme when DB is null', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const mock = vi.mocked(updateThemePreference)
    mock.mockClear()

    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.detectAndSaveThemeIfNeeded(null)
    })

    expect(mock).toHaveBeenCalledWith({ themePreference: 'dark' }, null)
  })

  it('detectAndSaveThemeIfNeeded persists detected theme when DB is undefined', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const mock = vi.mocked(updateThemePreference)
    mock.mockClear()

    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.detectAndSaveThemeIfNeeded(undefined)
    })

    expect(mock).toHaveBeenCalledWith({ themePreference: 'dark' }, null)
  })

  it('applyTheme persists to DB by default', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const mock = vi.mocked(updateThemePreference)
    mock.mockClear()

    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.applyTheme('light')
    })

    expect(mock).toHaveBeenCalledWith({ themePreference: 'light' }, null)
  })

  it('applyTheme skips persistence when persistToDb is false', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const mock = vi.mocked(updateThemePreference)
    mock.mockClear()

    const { result } = renderHook(() => useColorScheme())

    act(() => {
      result.current.applyTheme('light', false)
    })

    expect(mock).not.toHaveBeenCalled()
    expect(result.current.currentTheme).toBe('light')
  })
  it('saves the default theme when matchMedia is unavailable at first login', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia')!
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: undefined })
    try {
      const { result } = renderHook(() => useColorScheme())
      act(() => result.current.detectAndSaveThemeIfNeeded(null))
      expect(updateThemePreference).toHaveBeenLastCalledWith({ themePreference: 'dark' }, null)
      expect(result.current.currentTheme).toBe('dark')
    } finally {
      Object.defineProperty(window, 'matchMedia', descriptor)
    }
  })

  it('saves the detected theme once per account, patches the profile in memory, and saves again for a new account', async () => {
    const { updateThemePreference } = await import('@/lib/actions/profile')
    const mock = vi.mocked(updateThemePreference)
    mock.mockClear()
    heldAccount.id = 'account-a'
    queryClient.setQueryData<Profile>(profileKeys.detail(), createMockProfile({ themePreference: null }))

    const { result } = renderHook(() => useColorScheme())
    act(() => {
      result.current.detectAndSaveThemeIfNeeded(null)
      result.current.detectAndSaveThemeIfNeeded(null)
    })

    expect(mock).toHaveBeenCalledTimes(1)
    expect(mock).toHaveBeenLastCalledWith({ themePreference: 'dark' }, 'account-a')
    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.themePreference).toBe('dark')

    heldAccount.id = 'account-b'
    accountGeneration.current += 1
    queryClient.setQueryData<Profile>(profileKeys.detail(), createMockProfile({ themePreference: null }))

    act(() => {
      result.current.detectAndSaveThemeIfNeeded(null)
    })

    expect(mock).toHaveBeenCalledTimes(2)
    expect(mock).toHaveBeenLastCalledWith({ themePreference: 'dark' }, 'account-b')
  })
})
