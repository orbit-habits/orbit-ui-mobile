import React from 'react'
import { MutationObserver, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { habitListMutationKey } from '@orbit/shared/query'
import { DAY_FILTERS, describeConcurrentHabitWrites, startHabitWrites, type HabitWritePlatform } from '@orbit/shared/__tests__/concurrent-habit-writes'
import { useBulkLogHabits, useBulkSkipHabits, useDeleteHabit, useHabits, useLogHabit, useSkipHabit } from '@/hooks/use-habits'
import { setAccountId } from '@/lib/account-scope'
import { cancelScheduledFlush, flushQueuedMutations, subscribeFlushResults } from '@/lib/offline-mutations'
import { queryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

const TestRenderer = require('react-test-renderer')
const { netState, sqliteDb } = await vi.hoisted(async () => {
  const { DatabaseSync } = await import('node:sqlite')
  return { netState: { online: true, seq: 0 }, sqliteDb: new DatabaseSync(':memory:') }
})
vi.mock('posthog-react-native', () => ({ PostHog: class { optIn = vi.fn(async () => {}); optOut = vi.fn(async () => {}); identify = vi.fn(); reset = vi.fn(); capture = vi.fn() } }))
vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: () => () => {}, fetch: () => Promise.resolve({ isConnected: netState.online, isInternetReachable: netState.online }) } }))
vi.mock('expo-sqlite', () => ({ openDatabaseSync: () => ({ execSync: (sql: string) => sqliteDb.exec(sql), runSync: (sql: string, p: import('node:sqlite').SQLInputValue[] = []) => { sqliteDb.prepare(sql).run(...p) }, getAllSync: (sql: string, p: import('node:sqlite').SQLInputValue[] = []) => sqliteDb.prepare(sql).all(...p), getFirstSync: (sql: string, p: import('node:sqlite').SQLInputValue[] = []) => sqliteDb.prepare(sql).get(...p) ?? null, withTransactionSync: (t: () => void) => { sqliteDb.exec('BEGIN'); try { t(); sqliteDb.exec('COMMIT') } catch (e) { sqliteDb.exec('ROLLBACK'); throw e } } }) }))
vi.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++netState.seq).padStart(12, '0')}` }))
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(() => Promise.resolve('access-token')), setItemAsync: vi.fn(() => Promise.resolve()), deleteItemAsync: vi.fn(() => Promise.resolve()) }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(() => Promise.resolve('1')), setItem: vi.fn(() => Promise.resolve()), removeItem: vi.fn(() => Promise.resolve()) } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const platform: HabitWritePlatform = {
  getClient: () => queryClient,
  getCelebration: () => useUIStore.getState().activeCelebration,
  act: (action) => TestRenderer.act(action),
  mount: async () => {
    function useWrites() {
      return { habits: useHabits(DAY_FILTERS, { completeDay: true }), log: useLogHabit(), skip: useSkipHabit(), bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits(), remove: useDeleteHabit() }
    }
    let current!: ReturnType<typeof useWrites>
    const Probe = () => { current = useWrites(); return null }
    let tree!: { unmount: () => void }
    await TestRenderer.act(async () => { tree = TestRenderer.create(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Probe))) })
    return {
      unmount: () => TestRenderer.act(() => tree.unmount()), refetch: () => current.habits.refetch(),
      log: (habitId) => current.log.mutateAsync({ habitId, intent: 'log' }),
      skip: (habitId) => current.skip.mutateAsync({ habitId }),
      bulkLog: (habitId) => current.bulkLog.mutateAsync([{ habitId }]),
      bulkSkip: (habitId) => current.bulkSkip.mutateAsync([{ habitId }]),
      remove: (habitId) => current.remove.mutateAsync(habitId),
    }
  },
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  setAccountId('account-a')
  useAuthStore.setState({ isAuthenticated: true, user: { userId: 'account-a', name: 'Alex', email: 'alex@example.com' } })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebratedDate: '' })
  netState.online = true
})

describeConcurrentHabitWrites(platform, () => {
  it('flushes two queued writes with one list refetch', async () => {
    netState.online = false
    const { server, seen, hooks, readList, advance } = await startHabitWrites(platform, 'abc', { a: 150, b: 150 })
    await platform.act(async () => { await hooks.log('a'); await hooks.skip('b') })
    expect(server.listReads).toBe(0)
    netState.online = true
    const flush = flushQueuedMutations()
    await advance(500)
    expect((await flush).succeeded).toBe(2)
    expect(seen).toEqual(['abc', 'bc', 'c'])
    expect(server.listReads).toBe(1)
    expect(readList()).toEqual(server.items())
    cancelScheduledFlush()
    hooks.unmount()
  })

  it('keeps a habit out of the list when a flush ends beside a quick log', async () => {
    netState.online = false
    const { server, seen, hooks, readList, advance, write } = await startHabitWrites(platform, 'abc', { a: 150, b: 600 })
    await platform.act(async () => { await hooks.skip('a') })
    netState.online = true
    const flush = flushQueuedMutations()
    await advance(50)
    await write('log', 'b')
    await advance(900)
    expect((await flush).succeeded).toBe(1)
    expect(seen).toEqual(['abc', 'bc', 'c'])
    expect(server.listReads).toBe(1)
    expect(readList()).toEqual(server.items())
    cancelScheduledFlush()
    hooks.unmount()
  })

  it('ends the flush when a habit write waits for the flush result', async () => {
    netState.online = false
    const { server, hooks, advance } = await startHabitWrites(platform, 'abc', { a: 150 })
    await platform.act(async () => { await hooks.log('a') })
    netState.online = true
    const undo = new MutationObserver(queryClient, {
      mutationKey: habitListMutationKey,
      mutationFn: () => new Promise<void>((resolve) => { const stop = subscribeFlushResults(() => { stop(); resolve() }) }),
    })
    const undoDone = undo.mutate()
    const flush = flushQueuedMutations()
    await advance(500)
    expect((await flush).succeeded).toBe(1)
    await undoDone
    expect(server.listReads).toBe(1)
    cancelScheduledFlush()
    hooks.unmount()
  })
})
