import { act } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { goalKeys } from '@orbit/shared/query'
import type { Goal } from '@orbit/shared/types/goal'
import { createGate, installHabitHookHarness, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useDeleteGoal } from '@/hooks/use-goals'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'

const harness = installHabitHookHarness()
const goal = createMockGoal({ id: 'goal-1' })
const goalIds = () => harness.queryClient.getQueryData<Goal[]>(goalKeys.lists())?.map(({ id }) => id)

it('keeps no offer to send the delete again after the person undid a goal delete that the server refused', async () => {
  harness.queryClient.setQueryData<Goal[]>(goalKeys.lists(), [goal])
  setOnline(false)
  const remove = await harness.renderHook(() => useDeleteGoal())
  await act(async () => { await remove.current.mutateAsync('goal-1') })
  const answer = createGate()
  harness.setRoute(`DELETE ${API.goals.delete('goal-1')}`, () => answer.promise.then(() => Response.json({ error: 'Rejected' }, { status: 400 })))
  setOnline(true)
  let flush!: Promise<unknown>
  await act(() => { flush = flushQueuedMutations() })
  await vi.waitFor(() => expect(harness.requests.filter(({ method }) => method === 'DELETE')).toHaveLength(1))

  await act(() => { useAppToastStore.getState().triggerAction() })
  await act(async () => { answer.release(); await flush })

  await vi.waitFor(() => expect(goalIds()).toEqual(['goal-1']))
  expect(getAll()).toEqual([])
  expect(useOfflineSyncStore.getState().drops).toEqual([])
})
