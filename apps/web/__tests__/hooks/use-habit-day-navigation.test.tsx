import React from 'react'
import { act, create } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import { describeTodayDayCacheSuite } from '@orbit/shared/test-support/habit-day-navigation-suite'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useHabits } from '@/hooks/use-habit-queries'
import { invalidateHabitInventoryQueries } from '@/hooks/use-habit-mutation-shared'

const requests = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/lib/api-fetch', () => ({ fetchJson: (url: string) => requests.read(url) }))

describeTodayDayCacheSuite({
  createQueryClient: () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  renderWithClient: (client, child) => <QueryClientProvider client={client}>{child}</QueryClientProvider>,
  createOutputElement: (type, props, children) =>
    React.createElement(type as React.ElementType, props, children as React.ReactNode),
  useEffect: React.useEffect,
  act,
  create,
  readMock: requests.read,
  useHabitsForDay: (filters, options) => useHabits(filters, undefined, options),
  advanceAccountGeneration,
  invalidateOnWrite: (client) => invalidateHabitInventoryQueries(client),
})
