import '@/__tests__/support/providers-mocks'
import React from 'react'
import { expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { Providers } from '@/lib/providers'
import { queryClient } from '@/lib/query-client'
import { captureAndroidUpdateCheck, posthog } from '@/lib/posthog'

vi.mock('expo-router', () => ({ useGlobalSearchParams: () => ({}), useSegments: () => ['(tabs)'] }))

const gate = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_POSTHOG_KEY = 'project-key'
  return { resolved: false, readPreference: vi.fn<() => Promise<string | null>>(), refetch: vi.fn() }
})
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: gate.readPreference, setItem: vi.fn() },
}))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({
  config: { features: { analytics: { enabled: true } } },
  isFetchedAfterMount: gate.resolved, isFetching: !gate.resolved, refetch: gate.refetch,
}) }))
vi.mock('@/hooks/store-billing-provider', () => ({ StoreBillingProvider: ({ children }: { children: React.ReactNode }) => children }))

const TestRenderer = require('react-test-renderer')

function StartupUpdateEvents() {
  React.useEffect(() => {
    captureAndroidUpdateCheck({ outcome: 'success', play_status: 2, available_version_code: 181,
      installed_version_code: 178, play_error_code: null })
  }, [])
  return null
}

it('delivers cold launch update events after the provider resolves config and the saved preference', async () => {
  queryClient.setQueryData(profileKeys.detail(), createMockProfile({ themePreference: 'light' }))
  let resolvePreference!: (value: string | null) => void
  gate.readPreference.mockImplementation(() => new Promise((resolve) => { resolvePreference = resolve }))
  let tree!: ReturnType<typeof TestRenderer.create>
  try {
    await TestRenderer.act(() => { tree = TestRenderer.create(<Providers><StartupUpdateEvents /></Providers>) })
    expect(gate.refetch).toHaveBeenCalledOnce()
    expect(gate.readPreference).toHaveBeenCalled()
    expect(posthog!.capture).not.toHaveBeenCalled()
    await TestRenderer.act(() => resolvePreference(null))
    expect(posthog!.capture).not.toHaveBeenCalled()
    gate.resolved = true
    await TestRenderer.act(() => { tree.update(<Providers><StartupUpdateEvents /></Providers>) })
    expect(posthog!.capture).toHaveBeenCalledTimes(1)
    expect(posthog!.capture).toHaveBeenNthCalledWith(1, 'android_update_checked', expect.objectContaining({ available_version_code: 181 }))
  } finally {
    await TestRenderer.act(() => tree?.unmount())
    queryClient.clear()
  }
})
