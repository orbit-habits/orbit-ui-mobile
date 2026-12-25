import { AppState, Platform } from 'react-native'
import { API } from '@orbit/shared/api'
import type { ColorScheme } from '@orbit/shared/theme'
import type { ThemeMode } from '@orbit/shared/types/profile'
import type {
  OrbitWidgetModuleType,
  RedesignWidgetThemeColors,
  WidgetThemePreferences,
} from '../modules/orbit-widget/src/OrbitWidget.types'
import { createTokensV2, type AppTokensV2 } from './theme'
import { widgetColorPalette } from './widget-colors.generated'

declare const require: (id: string) => unknown

let cachedModule: OrbitWidgetModuleType | null | undefined

export function __setOrbitWidgetModuleForTests(nextModule: OrbitWidgetModuleType): void {
  cachedModule = nextModule
}

function isOrbitWidgetModule(value: unknown): value is { default: OrbitWidgetModuleType } {
  if (typeof value !== 'object' || value === null) return false
  const candidate = (value as { default?: unknown }).default
  return typeof candidate === 'object' && candidate !== null
}

function getOrbitWidgetModule(): OrbitWidgetModuleType | null {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    return null
  }

  if (cachedModule !== undefined) {
    return cachedModule
  }

  try {
    const loaded = require('../modules/orbit-widget')
    cachedModule = isOrbitWidgetModule(loaded) ? loaded.default : null
  } catch (error) {
    if (Platform.OS === 'ios') throw error
    cachedModule = null
  }

  return cachedModule
}

export async function saveWidgetToken(token: string): Promise<void> {
  await getOrbitWidgetModule()?.saveToken(token)
}

export async function clearWidgetToken(): Promise<void> {
  await getOrbitWidgetModule()?.clearToken()
}

export function toWidgetColors(
  tokens: AppTokensV2,
  mode: ThemeMode,
): RedesignWidgetThemeColors {
  const generated = widgetColorPalette[mode]
  return {
    background: generated.card,
    surface: generated.well,
    surfaceGround: tokens.bg,
    textPrimary: tokens.fg1,
    textSecondary: tokens.fg2,
    textMuted: tokens.fg3,
    border: generated.hairline,
    borderMuted: generated.hairline,
    overdue: generated.overdue,
    streakText: generated.primaryText,
    statusEmpty: tokens.statusEmpty,
  }
}

export function toWidgetThemePreferences(
  colorScheme: ColorScheme,
): WidgetThemePreferences {
  const modes: ThemeMode[] = ['dark', 'light']
  const preferences = {} as WidgetThemePreferences
  for (const mode of modes) {
    const colors = toWidgetColors(createTokensV2(colorScheme, mode), mode)
    for (const key of Object.keys(colors) as (keyof RedesignWidgetThemeColors)[]) {
      preferences[`${mode}_${key}`] = colors[key]
    }
  }
  return preferences
}

export async function syncWidgetTheme(colorScheme: ColorScheme): Promise<void> {
  await getOrbitWidgetModule()?.syncTheme(toWidgetThemePreferences(colorScheme))
}

const QUIET_MS = 1_000
let waitingSync: { start: () => void; timer: ReturnType<typeof setTimeout> } | null = null

function waitForQuiet(): Promise<void> {
  if (AppState.currentState !== 'active') return Promise.resolve()
  return new Promise((resolve) => {
    const start = () => {
      clearTimeout(waitingSync?.timer)
      waitingSync = null
      appState.remove()
      resolve()
    }
    const appState = AppState.addEventListener('change', start)
    waitingSync = { start, timer: setTimeout(start, QUIET_MS) }
  })
}

/**
 * Fetches today's widget habits through the authenticated API client and pushes them into
 * the native widget cache, so the home-screen widget renders from app-fed data instead of
 * relying on its own background network fetch. No-ops when signed out or off native.
 * Calls that come close together share one read, and the first call reports its result. The read starts
 * after `QUIET_MS` with no new call, or when the person leaves the app, because the widget shows then and
 * a covered app can stop its timers.
 */
export async function syncWidgetData(): Promise<void> {
  const widgetModule = getOrbitWidgetModule()
  if (!widgetModule) return

  if (waitingSync) {
    clearTimeout(waitingSync.timer)
    waitingSync.timer = setTimeout(waitingSync.start, QUIET_MS)
    return
  }
  await waitForQuiet()

  const { getToken } = await import('./secure-store')
  const token = await getToken()
  if (!token) return

  const { apiClientWithAuthorizingToken } = await import('./api-client')
  const { data, authorizingToken } = await apiClientWithAuthorizingToken<unknown>(API.habits.widget)
  if (authorizingToken) {
    await widgetModule.syncWidgetData(JSON.stringify(data), authorizingToken)
  }
}
