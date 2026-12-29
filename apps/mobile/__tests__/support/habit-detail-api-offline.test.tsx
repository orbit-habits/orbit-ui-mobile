import { onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { requests, setOnline, startHabitDetailApi, stopHabitDetailApi } from '@/__tests__/support/habit-detail-api'

vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }), useIsFocused: () => true, useFocusEffect: () => {} }))

beforeEach(() => startHabitDetailApi('2026-08-28T12:00:00.000Z'))
afterEach(stopHabitDetailApi)

it('records a request that the offline device rejects', async () => {
  setOnline(false)
  expect(onlineManager.isOnline()).toBe(false)
  await expect(fetch('https://mobile-tests.invalid/api/probe')).rejects.toThrow('Network request failed')
  expect(requests.map((request) => request.path)).toEqual(['/api/probe'])
})
