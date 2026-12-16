import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { DAY_FILTERS, describeConcurrentHabitWrites, startHabitWrites, type HabitWritePlatform } from '@orbit/shared/__tests__/concurrent-habit-writes'
import { useBulkLogHabits, useBulkSkipHabits, useHabits, useLogHabit, useSkipHabit } from '@/hooks/use-habits'
import { setAccountId } from '@/lib/account-scope'
import { cancelScheduledFlush, flushQueuedMutations } from '@/lib/offline-mutations'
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
      return { habits: useHabits(DAY_FILTERS, { completeDay: true }), log: useLogHabit(), skip: useSkipHabit(), bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits() }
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

describeConcurrentHabitWrites(platform)
