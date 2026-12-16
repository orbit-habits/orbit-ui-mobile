import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { MutationObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { habitKeys, habitListMutationKey } from '@orbit/shared/query'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useRestoreTag } from '@/hooks/use-tags'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined }) }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

let client: QueryClient
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }))
})
afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

it('refetches the habit lists after a habit write ends, not while a tag write settles beside it', async () => {
  const reads = vi.fn(async () => [])
  const stop = new QueryObserver(client, { queryKey: habitKeys.list({ dateFrom: '2026-09-12' }), queryFn: reads, staleTime: Infinity }).subscribe(() => {})
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(1))
  let finish!: () => void
  const gate = new Promise<void>((resolve) => { finish = resolve })
  void new MutationObserver(client, { mutationKey: habitListMutationKey, mutationFn: () => gate }).mutate()
  await waitFor(() => expect(client.isMutating({ mutationKey: habitListMutationKey })).toBe(1))
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useRestoreTag(), { wrapper })

  await act(async () => { await result.current.mutateAsync('tag-1') })
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(reads).toHaveBeenCalledTimes(1)
  finish()
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(2))
  stop()
})
