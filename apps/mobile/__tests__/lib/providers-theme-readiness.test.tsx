import { providersRefreshSession as refreshSession } from '@/__tests__/support/providers-mocks'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onlineManager } from '@tanstack/react-query'
import { View } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { Providers } from '@/lib/providers'
import { useThemeContext } from '../../lib/theme-provider'
import { queryClient } from '@/lib/query-client'
import { apiClient } from '@/lib/api-client'
import { hideAsync } from 'expo-splash-screen'

vi.mock('expo-router', () => ({ useGlobalSearchParams: () => ({}) }))
vi.mock('@/lib/posthog', () => ({ posthog: null, getAnalyticsOptOut: () => null, setPreAccountRelay: () => {} }))

const TestRenderer = require('react-test-renderer')
const unmounts: (() => void)[] = []
const renderedThemes: string[] = []
function ThemeDestination() {
  const theme = useThemeContext()!.currentTheme
  renderedThemes.push(theme)
  return <View testID="theme-destination" accessibilityLabel={theme} />
}

async function mountProviders() {
  let tree: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => {
    tree = TestRenderer.create(<Providers><ThemeDestination /></Providers>)
    unmounts.push(() => tree.unmount())
  })
  return tree!
}

beforeEach(() => {
  queryClient.clear()
  renderedThemes.length = 0
  vi.clearAllMocks()
})
afterEach(async () => {
  await TestRenderer.act(() => { for (const unmount of unmounts.splice(0)) unmount() })
  onlineManager.setOnline(true)
  queryClient.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('native profile theme readiness', () => {
  it('renders the cached profile while its startup refresh is pending', async () => {
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ themePreference: 'light' }), { updatedAt: Date.now() - 600_000 })
    vi.mocked(apiClient).mockImplementation(() => new Promise(() => {}))
    const tree = await mountProviders()
    expect(tree.root.findByProps({ testID: 'theme-destination' }).props.accessibilityLabel).toBe('light')
    expect(apiClient).toHaveBeenCalled()
    expect(hideAsync).toHaveBeenCalledOnce()
  })

  it.each([null, 'legacy', 'redesign'])('renders the embedded app with saved choice %s', async (choice) => {
    const key = 'design_bundle_000061'
    await SecureStore.deleteItemAsync(key)
    if (choice) await SecureStore.setItemAsync(key, choice)
    const read = vi.spyOn(SecureStore, 'getItemAsync')
    const write = vi.spyOn(SecureStore, 'setItemAsync')
    vi.mocked(apiClient).mockResolvedValue(createMockProfile({ themePreference: 'light' }))
    try {
      const tree = await mountProviders()
      expect(tree.root.findByProps({ testID: 'theme-destination' }).props.accessibilityLabel).toBe('light')
      expect(hideAsync).toHaveBeenCalledOnce()
      expect(read).not.toHaveBeenCalledWith(key)
      expect(write.mock.calls.some(([writtenKey]) => writtenKey.startsWith('design_bundle_'))).toBe(false)
    } finally {
      read.mockRestore()
      write.mockRestore()
      await SecureStore.deleteItemAsync(key)
    }
  })

  it('holds the destination and splash until a cold light profile is loaded', async () => {
    const profile = createMockProfile({ themePreference: 'light' })
    let resolveProfile: (value: typeof profile) => void = () => {}
    vi.mocked(apiClient).mockImplementation(() => new Promise((resolve) => { resolveProfile = resolve }))
    const tree = await mountProviders()
    expect(renderedThemes).toEqual([])
    expect(hideAsync).not.toHaveBeenCalled()
    await TestRenderer.act(() => resolveProfile(profile))
    expect(tree.root.findByProps({ testID: 'theme-destination' }).props.accessibilityLabel).toBe('light')
    expect(renderedThemes.every((theme) => theme === 'light')).toBe(true)
    expect(hideAsync).toHaveBeenCalledTimes(1)
    expect(vi.mocked(apiClient).mock.calls[0]?.[0]).toBe(API.profile.get)
  })

  it('keeps the cached light profile and releases startup after an offline read fails', async () => {
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ themePreference: 'light' }), { updatedAt: 1 })
    onlineManager.setOnline(false)
    vi.mocked(apiClient).mockRejectedValue(new TypeError('Network request failed'))
    const tree = await mountProviders()
    expect(tree.root.findByProps({ testID: 'theme-destination' }).props.accessibilityLabel).toBe('light')
    expect(renderedThemes.every((theme) => theme === 'light')).toBe(true)
    expect(hideAsync).toHaveBeenCalledTimes(1)
  })

  it('releases startup in the system theme when a cold profile read times out', async () => {
    vi.useFakeTimers()
    vi.mocked(apiClient).mockImplementation((_path, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('Profile read aborted')), { once: true })
    }))
    const tree = await mountProviders()
    expect(renderedThemes).toEqual([])
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(tree.root.findByProps({ testID: 'theme-destination' }).props.accessibilityLabel).toBe('dark')
    expect(hideAsync).toHaveBeenCalledTimes(1)
  })

  it('releases startup after a profile 401 without waiting for session recovery', async () => {
    vi.useFakeTimers()
    const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client')
    vi.mocked(apiClient).mockImplementation(actual.apiClient)
    refreshSession.mockImplementation(() => new Promise(() => {}))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
    const tree = await mountProviders()
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(fetch).toHaveBeenCalled()
    expect(refreshSession).toHaveBeenCalled()
    expect(hideAsync).toHaveBeenCalledTimes(1)
    expect(tree.root.findByProps({ testID: 'theme-destination' }).props.accessibilityLabel).toBe('dark')
  })
})
