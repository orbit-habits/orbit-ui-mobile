import { act } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys, tagKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import type { Tag } from '@orbit/shared/types/tag'
import { createGate, installHabitHookHarness, makeHabit, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useCreateTag, useDeleteTag } from '@/hooks/use-tags'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'

const harness = installHabitHookHarness()
const health: Tag = { id: 'tag-1', name: 'Health', color: '#00ff00' }
const tagNames = () => harness.queryClient.getQueryData<Tag[]>(tagKeys.lists())?.map((tag) => tag.name)
const queuedTypes = () => getAll().map((mutation) => mutation.type)

async function deleteThenUndo(tagId: string) {
  const remove = await harness.renderHook(() => useDeleteTag())
  await act(async () => { await remove.current.mutateAsync(tagId) })
  expect(tagNames()).not.toContain('Health')
  await act(async () => { useAppToastStore.getState().triggerAction(); await vi.waitFor(() => expect(tagNames()).toContain('Health')) })
}

it('brings back a tag that the person made, deleted and undid offline, and creates it once online', async () => {
  harness.queryClient.setQueryData<Tag[]>(tagKeys.lists(), [])
  setOnline(false)
  const create = await harness.renderHook(() => useCreateTag())
  await act(async () => { await create.current.mutateAsync({ name: health.name, color: health.color }) })

  await deleteThenUndo(harness.queryClient.getQueryData<Tag[]>(tagKeys.lists())![0]!.id)
  expect(queuedTypes()).toEqual(['createTag'])

  harness.setRoute(`POST ${API.tags.create}`, () => Response.json({ id: 'tag-1' }))
  setOnline(true)
  await act(async () => { await flushQueuedMutations() })
  expect(harness.requests.filter((request) => request.method === 'POST').map(({ path, body }) => ({ path, body }))).toEqual([{ path: API.tags.create, body: { name: 'Health', color: '#00ff00' } }])
})

it('keeps a saved tag and its habits when the offline delete is undone, and sends nothing', async () => {
  const listKey = habitKeys.list({ dateFrom: '2026-09-12' })
  harness.queryClient.setQueryData<Tag[]>(tagKeys.lists(), [health])
  harness.queryClient.setQueryData<HabitScheduleItem[]>(listKey, [makeHabit({ tags: [health] })])
  setOnline(false)

  await deleteThenUndo('tag-1')
  expect(harness.queryClient.getQueryData<HabitScheduleItem[]>(listKey)![0]!.tags).toEqual([health])
  expect(queuedTypes()).toEqual([])
})

it('keeps no offer to send the delete again after the person undid a tag delete that the server refused', async () => {
  harness.queryClient.setQueryData<Tag[]>(tagKeys.lists(), [health])
  setOnline(false)
  const remove = await harness.renderHook(() => useDeleteTag())
  await act(async () => { await remove.current.mutateAsync('tag-1') })
  const answer = createGate()
  harness.setRoute(`DELETE ${API.tags.delete('tag-1')}`, () => answer.promise.then(() => Response.json({ error: 'Rejected' }, { status: 400 })))
  setOnline(true)
  let flush!: Promise<unknown>
  await act(() => { flush = flushQueuedMutations() })
  await vi.waitFor(() => expect(harness.requests.filter(({ method }) => method === 'DELETE')).toHaveLength(1))

  await act(() => { useAppToastStore.getState().triggerAction() })
  await act(async () => { answer.release(); await flush })

  await vi.waitFor(() => expect(tagNames()).toEqual(['Health']))
  expect(getAll()).toEqual([])
  expect(useOfflineSyncStore.getState().drops).toEqual([])
})
