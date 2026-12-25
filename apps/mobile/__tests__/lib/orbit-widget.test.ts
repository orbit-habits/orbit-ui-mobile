import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { AppState, Platform } from 'react-native'
import { schemes } from '@orbit/shared/theme'
import type { ColorScheme } from '@orbit/shared/theme'
import type { ThemeMode } from '@orbit/shared/types/profile'
import { createTokensV2 } from '@/lib/theme'
import { widgetColorPalette } from '@/lib/widget-colors.generated'
import { __setOrbitWidgetModuleForTests, clearWidgetToken, saveWidgetToken, syncWidgetData, syncWidgetTheme, toWidgetColors, toWidgetThemePreferences } from '@/lib/orbit-widget'

const mocks = vi.hoisted(() => ({
  getToken: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
  refreshSession: vi.fn(),
  syncWidgetData: vi.fn(),
}))

vi.mock('@/lib/secure-store', () => ({ getToken: mocks.getToken }))
vi.mock('@/lib/app-version', () => ({ buildAppVersionHeaders: () => ({}) }))
vi.mock('@/stores/auth-store', () => ({
  getSessionGeneration: () => ({ epoch: 1, credentialVersion: 0 }),
  refreshSession: mocks.refreshSession,
}))

const OPAQUE_HEX = /^#[0-9a-fA-F]{6}$/
const colorSchemes = Object.keys(schemes) as ColorScheme[]
const modes: ThemeMode[] = ['dark', 'light']

function readWidgetSource(relativePath: string) {
  return readFileSync(`modules/orbit-widget/android/src/main/${relativePath}`, 'utf8')
}

describe('syncWidgetData', () => {
  beforeEach(() => {
    Platform.OS = 'android'
    AppState.currentState = 'background'
    mocks.getToken.mockReset().mockResolvedValue('account-a-token')
    mocks.fetch.mockReset().mockRejectedValue(new Error('Unexpected widget request'))
    vi.stubGlobal('fetch', mocks.fetch)
    mocks.refreshSession.mockReset()
    mocks.syncWidgetData.mockReset().mockResolvedValue(undefined)
    __setOrbitWidgetModuleForTests({
      saveToken: vi.fn(), clearToken: vi.fn(), syncTheme: vi.fn(),
      syncWidgetData: mocks.syncWidgetData,
    })
  })

  afterEach(() => {
    Platform.OS = 'android'
    AppState.currentState = 'active'
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('skips native widget operations and API reads on web', async () => {
    Platform.OS = 'web'
    const nativeModule = { saveToken: vi.fn(), clearToken: vi.fn(), syncTheme: vi.fn(), syncWidgetData: vi.fn() }
    __setOrbitWidgetModuleForTests(nativeModule)
    await saveWidgetToken('token')
    await clearWidgetToken()
    await syncWidgetTheme('orange')
    await syncWidgetData()
    for (const method of Object.values(nativeModule)) expect(method).not.toHaveBeenCalled()
    expect(mocks.getToken).not.toHaveBeenCalled()
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('shares the iOS session, theme and authorized habit snapshot with the native adapter', async () => {
    Platform.OS = 'ios'
    const nativeModule = { saveToken: vi.fn(), clearToken: vi.fn(), syncTheme: vi.fn(), syncWidgetData: mocks.syncWidgetData }
    __setOrbitWidgetModuleForTests(nativeModule)
    const payload = { dayOffset: 0, language: 'pt-BR', currentStreak: 2, items: [], emptyReason: 'all-done', uses24HourClock: true }
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify(payload)))
    await saveWidgetToken('account-a-token')
    await syncWidgetTheme('orange')
    await syncWidgetData()
    await clearWidgetToken()
    expect(nativeModule.saveToken).toHaveBeenCalledExactlyOnceWith('account-a-token')
    expect(nativeModule.syncTheme).toHaveBeenCalledExactlyOnceWith(toWidgetThemePreferences('orange'))
    expect(nativeModule.syncWidgetData).toHaveBeenCalledExactlyOnceWith(JSON.stringify(payload), 'account-a-token')
    expect(nativeModule.clearToken).toHaveBeenCalledOnce()
  })

  it('pairs B payload with B credential when storage changes before request execution', async () => {
    const payload = { habits: [{ id: 'account-b-habit' }] }
    mocks.getToken.mockImplementationOnce(() => {
      mocks.getToken.mockResolvedValue('account-b-token')
      return Promise.resolve('account-a-token')
    })
    mocks.fetch.mockImplementation((url, options) => {
      expect(url).toContain(API.habits.widget)
      expect(options?.headers).toMatchObject({ Authorization: 'Bearer account-b-token' })
      return Promise.resolve(new Response(JSON.stringify(payload)))
    })

    await syncWidgetData()

    expect(mocks.syncWidgetData).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(payload), 'account-b-token',
    )
  })

  it.each(['account-b-token', 'account-a-token'])(
    'pairs a successful B retry with B credential when %s is active at handoff', async (activeToken) => {
      const payload = { habits: [{ id: 'account-b-habit' }] }
      mocks.fetch.mockImplementation((_url, options) => {
        const authorization = new Headers(options?.headers).get('Authorization')
        if (authorization === 'Bearer account-a-token') {
          mocks.getToken.mockResolvedValue('account-b-token')
          return Promise.resolve(new Response(null, { status: 401 }))
        }
        expect(authorization).toBe('Bearer account-b-token')
        mocks.getToken.mockResolvedValue(activeToken)
        return Promise.resolve(new Response(JSON.stringify(payload)))
      })

      await syncWidgetData()

      expect(mocks.fetch).toHaveBeenCalledTimes(2)
      expect(mocks.refreshSession).not.toHaveBeenCalled()
      expect(mocks.syncWidgetData).toHaveBeenCalledExactlyOnceWith(
        JSON.stringify(payload), 'account-b-token',
      )
    },
  )

  it('keeps A ownership when an A-authorized response arrives after switching to B', async () => {
    const payload = { habits: [{ id: 'account-a-habit' }] }
    mocks.fetch.mockImplementation((_url, options) => {
      expect(options?.headers).toMatchObject({ Authorization: 'Bearer account-a-token' })
      mocks.getToken.mockResolvedValue('account-b-token')
      return Promise.resolve(new Response(JSON.stringify(payload)))
    })

    await syncWidgetData()

    expect(mocks.syncWidgetData).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(payload), 'account-a-token',
    )
  })

  it('does not send a payload to the native cache when signed out', async () => {
    mocks.getToken.mockResolvedValue(null)

    await syncWidgetData()

    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(mocks.syncWidgetData).not.toHaveBeenCalled()
  })

  it('does not hand off an anonymously fetched payload after the credential disappears', async () => {
    mocks.getToken.mockResolvedValueOnce('account-a-token').mockResolvedValue(null)
    mocks.fetch.mockImplementation((_url, options) => {
      expect(new Headers(options?.headers).has('Authorization')).toBe(false)
      return Promise.resolve(new Response(JSON.stringify({ habits: [] })))
    })

    await syncWidgetData()

    expect(mocks.fetch).toHaveBeenCalledOnce()
    expect(mocks.syncWidgetData).not.toHaveBeenCalled()
  })

  it('does not write the native cache when the fetch fails', async () => {
    const failure = new Error('Widget fetch failed')
    mocks.fetch.mockRejectedValue(failure)

    await expect(syncWidgetData()).rejects.toThrow(failure)

    expect(mocks.syncWidgetData).not.toHaveBeenCalled()
  })

  describe('while the app shows', () => {
    const leaveListeners = new Set<(state: 'active' | 'background' | 'inactive') => void>()
    const leaveApp = () => {
      AppState.currentState = 'background'
      for (const listener of [...leaveListeners]) listener('background')
    }

    beforeEach(() => {
      vi.useFakeTimers()
      AppState.currentState = 'active'
      leaveListeners.clear()
      vi.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
        leaveListeners.add(listener)
        return { remove: () => { leaveListeners.delete(listener) } }
      })
      let revision = 0
      mocks.fetch.mockImplementation(() => Promise.resolve(Response.json({ revision: revision += 1 })))
    })

    it('reads the widget once for ten quick writes, after the last one', async () => {
      const syncs = Array.from({ length: 10 }, () => syncWidgetData())
      await vi.advanceTimersByTimeAsync(600)
      syncs.push(syncWidgetData())
      await vi.advanceTimersByTimeAsync(600)
      expect(mocks.fetch).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(400)
      await Promise.all(syncs)

      expect(mocks.fetch).toHaveBeenCalledOnce()
      expect(mocks.syncWidgetData).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ revision: 1 }), 'account-a-token')
      expect(leaveListeners.size).toBe(0)
    })

    it('reads at once when the person leaves the app, and reads again for a later write', async () => {
      const sync = syncWidgetData()
      await vi.advanceTimersByTimeAsync(100)
      leaveApp()
      await sync
      expect(mocks.syncWidgetData).toHaveBeenCalledOnce()

      await vi.advanceTimersByTimeAsync(5_000)
      expect(mocks.fetch).toHaveBeenCalledOnce()

      AppState.currentState = 'active'
      const laterSync = syncWidgetData()
      await vi.advanceTimersByTimeAsync(1_000)
      await laterSync
      expect(mocks.syncWidgetData).toHaveBeenLastCalledWith(JSON.stringify({ revision: 2 }), 'account-a-token')
    })

    it('reads for the account that is signed in when the wait ends, and never after a sign-out', async () => {
      const sync = syncWidgetData()
      mocks.getToken.mockResolvedValue('account-b-token')
      await vi.advanceTimersByTimeAsync(1_000)
      await sync
      expect(mocks.syncWidgetData).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ revision: 1 }), 'account-b-token')

      const syncBeforeSignOut = syncWidgetData()
      mocks.getToken.mockResolvedValue(null)
      await vi.advanceTimersByTimeAsync(1_000)
      await syncBeforeSignOut
      expect(mocks.fetch).toHaveBeenCalledOnce()
    })

    it('reports one failure for joined writes', async () => {
      const failure = new Error('Widget fetch failed')
      mocks.fetch.mockRejectedValue(failure)
      const outcomes = Promise.allSettled([syncWidgetData(), syncWidgetData(), syncWidgetData()])

      await vi.advanceTimersByTimeAsync(1_000)

      expect((await outcomes).filter(({ status }) => status === 'rejected')).toEqual([{ status: 'rejected', reason: failure }])
    })
  })
})

describe('toWidgetColors', () => {
  it('returns defined, non-empty colors for every scheme and mode', () => {
    for (const scheme of colorSchemes) {
      for (const mode of modes) {
        const colors = toWidgetColors(createTokensV2(scheme, mode), mode)
        for (const [key, value] of Object.entries(colors)) {
          expect(value, `${scheme}/${mode}:${key}`).toBeTruthy()
          expect(typeof value, `${scheme}/${mode}:${key}`).toBe('string')
        }
      }
    }
  })

  it('flattens alpha surfaces to fully opaque hex (widget RemoteViews cannot blend transparency)', () => {
    const flattened = ['background', 'surface', 'surfaceGround', 'border', 'borderMuted'] as const
    for (const scheme of colorSchemes) {
      for (const mode of modes) {
        const colors = toWidgetColors(createTokensV2(scheme, mode), mode)
        for (const key of flattened) {
          expect(colors[key], `${scheme}/${mode}:${key}`).toMatch(OPAQUE_HEX)
        }
      }
    }
  })

  it('keeps text legible against the widget background (no contrast collapse)', () => {
    for (const scheme of colorSchemes) {
      for (const mode of modes) {
        const colors = toWidgetColors(createTokensV2(scheme, mode), mode)
        expect(colors.textPrimary, `${scheme}/${mode}`).not.toBe(colors.background)
      }
    }
  })

  it('matches the shipped palette in both modes', () => {
    expect(toWidgetColors(createTokensV2('purple', 'dark'), 'dark')).toEqual({
      background: '#1B1B1F',
      surface: '#2A2A2F',
      surfaceGround: '#09090B',
      textPrimary: '#F4F4F6',
      textSecondary: '#C2C2C7',
      textMuted: '#929298',
      border: '#3F3F43',
      borderMuted: '#3F3F43',
      overdue: '#ED773E',
      streakText: '#ED773E',
      statusEmpty: '#8B8B90',
    })
    expect(toWidgetColors(createTokensV2('purple', 'light'), 'light')).toEqual({
      background: '#EDEDF0',
      surface: '#DEDEE3',
      surfaceGround: '#FAFAFA',
      textPrimary: '#1A1A1D',
      textSecondary: '#424247',
      textMuted: '#66666C',
      border: '#C9C9CB',
      borderMuted: '#C9C9CB',
      overdue: '#9C3F09',
      streakText: '#9C3F09',
      statusEmpty: '#7E7E84',
    })
  })

  it('keeps the primary text bytes aligned with the tokens of the shared theme', () => {
    expect(widgetColorPalette.dark.primaryText).toBe(createTokensV2('purple', 'dark').primaryText)
    expect(widgetColorPalette.light.primaryText).toBe(createTokensV2('purple', 'light').primaryText)
  })

  it('qualifies every preference by mode under the native color prefix', () => {
    const preferences = toWidgetThemePreferences('purple')

    expect(preferences.dark_background).toBe('#1B1B1F')
    expect(preferences.dark_surface).toBe('#2A2A2F')
    expect(preferences.light_background).toBe('#EDEDF0')
    expect(preferences.light_surface).toBe('#DEDEE3')
    expect(preferences.dark_streakText).toBe('#ED773E')
    expect(preferences.light_streakText).toBe('#9C3F09')
    expect(Object.keys(preferences)).toHaveLength(22)
  })

  it('uses the muted text role for native progress and completed due-time text', () => {
    const widgetProviderSource = readWidgetSource(
      'java/org/useorbit/app/widget/OrbitWidgetProvider.kt',
    )
    const widgetServiceSource = readWidgetSource(
      'java/org/useorbit/app/widget/OrbitWidgetService.kt',
    )
    expect(widgetProviderSource).toContain(
      'setModeAwareColor(R.id.widget_subtitle, "setTextColor", colorModes) { it.textMuted }',
    )
    expect(widgetServiceSource).toContain(
      'views.setModeAwareColor(R.id.item_title, "setTextColor", colorModes) { it.textMuted }',
    )
    expect(widgetServiceSource).toContain(
      'R.id.item_time, "setTextColor", colorModes',
    )
  })


  it('paints the streak figure in the accent and its unit in fg-3, with no flame graphic', () => {
    const widgetProviderSource = readWidgetSource(
      'java/org/useorbit/app/widget/OrbitWidgetProvider.kt',
    )
    const widgetServiceSource = readWidgetSource(
      'java/org/useorbit/app/widget/OrbitWidgetService.kt',
    )
    const headers = ['widget_header'].map(
      layout => readWidgetSource(`res/layout/${layout}.xml`),
    )
    const lightResources = readWidgetSource('res/values/widget_colors.xml')
    const darkResources = readWidgetSource('res/values-night/widget_colors.xml')

    expect(widgetProviderSource).toContain(
      'setModeAwareColor(R.id.widget_streak, "setTextColor", colorModes) { it.streakText }',
    )
    expect(widgetProviderSource).toContain(
      'setModeAwareColor(R.id.widget_streak_unit, "setTextColor", colorModes) { it.textMuted }',
    )
    for (const source of [widgetProviderSource, widgetServiceSource]) {
      expect(source).not.toContain('createFlameBitmap')
      expect(source).not.toContain('widget_flame')
    }

    for (const header of headers) {
      expect(header).toContain('android:textColor="@color/widget_streak_text"')
      expect(header).toContain('android:textColor="@color/widget_fg_3"')
      expect(header).not.toContain('widget_flame')
    }

    expect(lightResources).toContain('<color name="widget_streak_text">#9C3F09</color>')
    expect(darkResources).toContain('<color name="widget_streak_text">#ED773E</color>')
  })

  it('carries both night modes through the full widget layout and collection rows', () => {
    const widgetProviderSource = readWidgetSource(
      'java/org/useorbit/app/widget/OrbitWidgetProvider.kt',
    )
    const widgetServiceSource = readWidgetSource(
      'java/org/useorbit/app/widget/OrbitWidgetService.kt',
    )
    const widgetLayout = readWidgetSource('res/layout/widget_layout.xml')
    const widgetItemLayout = readWidgetSource('res/layout/widget_item.xml')
    const lightResources = readWidgetSource('res/values/widget_colors.xml')
    const darkResources = readWidgetSource('res/values-night/widget_colors.xml')

    expect(widgetProviderSource).toContain('getThemeColorModes(context)')
    expect(widgetProviderSource).toContain(
      'setModeAwareBitmap(R.id.widget_bg, lightBackground, darkBackground)',
    )
    expect(widgetProviderSource).toContain(
      'setModeAwareColor(R.id.widget_subtitle, "setTextColor", colorModes) { it.textMuted }',
    )
    expect(widgetServiceSource).toContain('getThemeColorModes(context)')
    expect(widgetServiceSource).toContain(
      'setModeAwareColor(R.id.item_title, "setTextColor", colorModes) { it.textPrimary }',
    )
    expect(widgetServiceSource).toContain(
      'R.id.item_time, "setTextColor", colorModes',
    )
    expect(widgetItemLayout).not.toContain('item_bg')
    expect(widgetLayout).toContain('android:src="@drawable/widget_bg_fallback"')
    expect(widgetItemLayout).toContain('android:textColor="@color/widget_item_title"')
    expect(lightResources).toContain('<color name="widget_bg">#FAFAFA</color>')
    expect(darkResources).toContain('<color name="widget_bg">#09090B</color>')
  })

  it('renders the cached loading state before refreshing collection rows', () => {
    const widgetProviderSource = readWidgetSource(
      'java/org/useorbit/app/widget/OrbitWidgetProvider.kt',
    )
    const refreshHandler = widgetProviderSource.slice(
      widgetProviderSource.indexOf('override fun onReceive'),
      widgetProviderSource.indexOf('override fun onEnabled'),
    )

    const loadingStateIndex = refreshHandler.indexOf(
      '.putBoolean(CACHE_REFRESHING, true)',
    )
    const fullUpdateIndex = refreshHandler.indexOf(
      'updateWidgetLayout(context, appWidgetManager, id)',
      loadingStateIndex,
    )
    const collectionRefreshIndex = refreshHandler.indexOf(
      'appWidgetManager.notifyAppWidgetViewDataChanged',
    )

    expect(loadingStateIndex).toBeGreaterThanOrEqual(0)
    expect(fullUpdateIndex).toBeGreaterThan(loadingStateIndex)
    expect(collectionRefreshIndex).toBeGreaterThan(fullUpdateIndex)
  })
})
