import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { getQueryClient } from '@/lib/query-client'
import { useTodayHabitsData } from '@/app/(app)/use-today-habits-data'
import { ApiError } from '@/lib/api-fetch'

const mocks = vi.hoisted(() => ({ fetchJson: vi.fn() }))

vi.mock('@/lib/api-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-fetch')>()),
  fetchJson: (...args: unknown[]) => mocks.fetchJson(...args),
}))

function wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>
}

const DATE = '2025-01-01'

beforeEach(() => {
  getQueryClient().clear()
  globalThis.localStorage.clear()
  mocks.fetchJson.mockRejectedValue(new ApiError(404, 'Not found'))
})

afterEach(() => {
  cleanup()
  getQueryClient().clear()
  mocks.fetchJson.mockReset()
})

function renderToday() {
  return renderHook(
    () => useTodayHabitsData({ activeView: 'today', today: DATE, dateStr: DATE, isTodayDate: true, initialHabits: null }),
    { wrapper },
  )
}

it('shows the load error when the habits request fails and keeps it while Today asks again', async () => {
  const rendered = renderToday()
  expect(rendered.result.current.showLoadError).toBe(false)

  await waitFor(() => expect(rendered.result.current.showLoadError).toBe(true))
  let failAgain!: (reason: unknown) => void
  mocks.fetchJson.mockImplementationOnce(() => new Promise((_resolve, reject) => { failAgain = reject }))
  await act(async () => { rendered.result.current.refetch() })
  await waitFor(() => expect(rendered.result.current.isFetching).toBe(true))

  expect(rendered.result.current.showLoadError, 'the error stays while the new request is open').toBe(true)

  await act(async () => { failAgain(new ApiError(404, 'Not found')) })
  await waitFor(() => expect(rendered.result.current.isFetching).toBe(false))
  expect(rendered.result.current.showLoadError).toBe(true)
})

it('asks for the habits a bounded number of times after the failure', async () => {
  const rendered = renderToday()
  await waitFor(() => expect(rendered.result.current.showLoadError).toBe(true))
  const settled = mocks.fetchJson.mock.calls.length

  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })

  expect(rendered.result.current.showLoadError).toBe(true)
  expect(mocks.fetchJson.mock.calls.length).toBe(settled)
  expect(settled).toBeLessThanOrEqual(2)
})
