import React from 'react'
import { MutationObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { habitKeys, habitListMutationKey } from '@orbit/shared/query'
import { useRestoreTag } from '@/hooks/use-tags'
import { setAccountId } from '@/lib/account-scope'
import { useAuthStore } from '@/stores/auth-store'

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

let client: QueryClient
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 204 })))
  setAccountId('account-a')
  useAuthStore.setState({ isAuthenticated: true, user: { userId: 'account-a', name: 'Alex', email: 'alex@example.com' } })
  netState.online = true
})
afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

it('refetches the habit lists after a habit write ends, not while a tag write settles beside it', async () => {
  const reads = vi.fn(() => Promise.resolve([]))
  const stop = new QueryObserver(client, { queryKey: habitKeys.list({ dateFrom: '2026-09-12' }), queryFn: reads, staleTime: Infinity }).subscribe(() => {})
  await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1))
  let finish!: () => void
  const gate = new Promise<void>((resolve) => { finish = resolve })
  void new MutationObserver(client, { mutationKey: habitListMutationKey, mutationFn: () => gate }).mutate()
  await vi.waitFor(() => expect(client.isMutating({ mutationKey: habitListMutationKey })).toBe(1))
  let restore!: ReturnType<typeof useRestoreTag>
  const Probe = () => { restore = useRestoreTag(); return null }
  let tree!: { unmount: () => void }
  await TestRenderer.act(() => { tree = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))); return Promise.resolve() })

  await TestRenderer.act(async () => { await restore.mutateAsync('tag-1') })
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(reads).toHaveBeenCalledTimes(1)
  finish()
  await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(2))
  stop()
  await TestRenderer.act(() => tree.unmount())
})
