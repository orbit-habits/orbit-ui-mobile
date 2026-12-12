import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { habitKeys } from '@orbit/shared/query'
import { signedInCookies, stubUpstream } from '@/__tests__/support/server-api'
import { useCorrectHabitDose } from '@/hooks/use-correct-habit-dose'
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
afterEach(() => vi.unstubAllGlobals())
it('corrects one dose and refreshes authoritative habit reads', async () => {
  const requests = stubUpstream()
  const client = new QueryClient()
  client.setQueryData(habitKeys.lists(), [])
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const { result, unmount } = renderHook(() => useCorrectHabitDose('habit'), { wrapper })
  const input = { logId: 'log', takenAtUtc: '2026-10-29T02:00:30.125Z' }
  await act(async () => { await result.current.mutateAsync(input) })
  expect(requests).toEqual([{ method: 'PATCH', path: '/api/habits/habit/logs/log/dose', body: { takenAtUtc: input.takenAtUtc } }])
  expect(client.getQueryState(habitKeys.lists())?.isInvalidated).toBe(true)
  unmount()
  client.clear()
})
