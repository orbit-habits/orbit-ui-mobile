import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { stubApiFetch } from '@/__tests__/support/api-fetch'
import TodayScreen from '@/app/(tabs)/index'
import { HabitListSkeleton } from '@/components/habit-list/habit-list-skeleton'
import { RootScrollProvider } from '@/components/shell/root-scroll-context'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { useAuthStore } from '@/stores/auth-store'
import { setAccountId } from '@/lib/account-scope'

const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-crypto', () => ({ randomUUID: () => '33333333-3333-4333-8333-333333333333' }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))

const signedOut = useAuthStore.getState()
let tree: ReactTestRenderer
afterEach(async () => {
  await act(() => tree.unmount())
  useAuthStore.setState(signedOut, true)
  setAccountId(null)
  vi.unstubAllGlobals()
})

const waiting = (current: ReactTestRenderer) => current.root.findAll((node) => typeof node.type === 'string' && String(node.props.testID).startsWith('page-skeleton-') || node.type === HabitListSkeleton).length > 0
const failed = (current: ReactTestRenderer) => current.root.findAll((node) => node.props.title === 'habits.loadError').length > 0

describe('Today when the habits request fails', () => {
  it('shows the error once, asks the API a bounded number of times and never goes back to the skeleton', async () => {
    useAuthStore.setState({ isAuthenticated: true })
    setAccountId('today-load-error')
    let release!: () => void
    const answer = new Promise<void>((resolve) => { release = resolve })
    const requests = stubApiFetch(async (request) => {
      if (request.path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true, timeZone: 'UTC' }))
      if (request.path === API.config.get) return Response.json(createMockConfigResponse())
      if (request.path === API.habits.list) {
        await answer
        return Response.json({ error: 'fault' }, { status: 500 })
      }
      return Response.json([])
    })
    const habitRequests = () => requests.filter((request) => request.path === API.habits.list).length
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await act(() => {
      tree = create(<QueryClientProvider client={client}><PushNotificationsProvider><RootScrollProvider><TodayScreen /></RootScrollProvider></PushNotificationsProvider></QueryClientProvider>)
    })
    expect(waiting(tree), 'the page starts as a skeleton').toBe(true)
    release()
    await vi.waitFor(() => { expect(failed(tree)).toBe(true) }, { timeout: 4000, interval: 50 })
    const settled = habitRequests()
    expect(settled).toBeGreaterThan(0)
    let skeletonAfterError = 0
    for (let sample = 0; sample < 20; sample += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
      if (waiting(tree)) skeletonAfterError += 1
    }
    expect(skeletonAfterError, 'the skeleton does not come back after the error').toBe(0)
    expect(failed(tree)).toBe(true)
    expect(habitRequests(), 'no request loop').toBeLessThanOrEqual(settled + 1)
    expect(settled).toBeLessThanOrEqual(3)
  })
})
