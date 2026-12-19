import { onlineManager } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { installHabitHookHarness, setOnline } from '@/__tests__/support/habit-hook-harness'

const harness = installHabitHookHarness()

it('records a request that the offline device rejects', async () => {
  setOnline(false)
  expect(onlineManager.isOnline()).toBe(false)
  await expect(fetch('https://mobile-tests.invalid/api/probe')).rejects.toThrow('Network request failed')
  expect(harness.requests.map((request) => request.path)).toEqual(['/api/probe'])
})
