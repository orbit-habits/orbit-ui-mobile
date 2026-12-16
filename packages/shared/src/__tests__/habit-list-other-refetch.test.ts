import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/query-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reconcileAgentQueries, settleChatResponse } from '../hooks/chat-composer-core'
import { habitKeys, habitListMutationKey, invalidateAccountEvent, invalidateGoalQueries } from '../query'
import type { ChatResponse } from '../types/chat'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const clients: QueryClient[] = []

async function startWrite() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clients.push(client)
  const reads = vi.fn(async () => [])
  const observer = new QueryObserver(client, { queryKey: habitKeys.list({ dateFrom: '2026-09-12' }), queryFn: reads, staleTime: Infinity })
  const unsubscribe = observer.subscribe(() => {})
  await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1))
  reads.mockClear()
  let finish!: () => void
  const gate = new Promise<void>((resolve) => { finish = resolve })
  void new MutationObserver(client, { mutationKey: habitListMutationKey, mutationFn: () => gate }).mutate()
  await vi.waitFor(() => expect(client.isMutating({ mutationKey: habitListMutationKey })).toBe(1))
  return { client, reads, finish, unsubscribe }
}

async function expectOneReadAfterTheWrite(write: Awaited<ReturnType<typeof startWrite>>) {
  await wait(30)
  expect(write.reads).not.toHaveBeenCalled()
  write.finish()
  await vi.waitFor(() => expect(write.reads).toHaveBeenCalledTimes(1))
  await wait(30)
  expect(write.reads).toHaveBeenCalledTimes(1)
  write.unsubscribe()
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear()
})

describe('a habit list refetch from another kind of change', () => {
  it('waits for a habit write after an account event from another device', async () => {
    const write = await startWrite()
    invalidateAccountEvent(write.client, {
      type: 'changes',
      payload: { v: 1, origin: 'other', changes: [{ kind: 'habitLog', op: 'create', ids: ['habit-a'], dates: ['2026-09-12'] }] },
    }, 'own')
    await expectOneReadAfterTheWrite(write)
  })

  it('waits for a habit write after a goal change that links habits', async () => {
    const write = await startWrite()
    void invalidateGoalQueries(write.client, { includeHabits: true })
    await expectOneReadAfterTheWrite(write)
  })

  it('waits for a habit write after a chat answer that changes a habit', async () => {
    const write = await startWrite()
    void settleChatResponse(write.client, { actions: [{ type: 'CreateHabit', status: 'Success' }] } as unknown as ChatResponse, 0)
    await expectOneReadAfterTheWrite(write)
  })

  it('waits for a habit write before it reconciles the agent queries', async () => {
    const write = await startWrite()
    const reconciled = reconcileAgentQueries(write.client)
    await expectOneReadAfterTheWrite(write)
    await reconciled
  })
})
