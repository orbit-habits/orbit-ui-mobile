import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { installHabitHookHarness, makeHabit } from '@/__tests__/support/habit-hook-harness'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useBulkDeleteHabits } from '@/hooks/use-bulk-delete-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useRestoreHabit } from '@/hooks/use-restore-habit'
import { useSkipHabit } from '@/hooks/use-habit-logging'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useProfile } from '@/hooks/use-profile'

const harness = installHabitHookHarness()

const completionWriteCases = [
  {
    name: 'create',
    route: `POST ${API.habits.create}`,
    response: () => Response.json({ id: 'habit-2' }),
    useRun: () => {
      const mutation = useCreateHabit()
      return () => mutation.mutateAsync({ title: 'Habit' })
    },
  },
  {
    name: 'bulk create',
    route: `POST ${API.habits.bulk}`,
    response: () => Response.json({ results: [{ index: 0, status: 'Success', habitId: 'habit-2', title: 'Habit', error: null, field: null }] }),
    useRun: () => {
      const mutation = useBulkCreateHabits()
      return () => mutation.mutateAsync({ habits: [{ title: 'Habit' }] })
    },
  },
  {
    name: 'skip',
    route: `POST ${API.habits.skip('habit-1')}`,
    response: () => new Response(null, { status: 204 }),
    useRun: () => {
      const mutation = useSkipHabit()
      return () => mutation.mutateAsync({ habitId: 'habit-1' })
    },
  },
  {
    name: 'edit bad-habit flag',
    route: `PUT ${API.habits.update('habit-1')}`,
    response: () => new Response(null, { status: 204 }),
    useRun: () => {
      const mutation = useUpdateHabit()
      return () => mutation.mutateAsync({ habitId: 'habit-1', data: { title: 'Habit', isBadHabit: false } })
    },
  },
  {
    name: 'delete',
    route: `DELETE ${API.habits.delete('habit-1')}`,
    response: () => new Response(null, { status: 204 }),
    useRun: () => {
      const mutation = useDeleteHabit()
      return () => mutation.mutateAsync('habit-1')
    },
  },
  {
    name: 'restore',
    route: `POST ${API.habits.restore('habit-1')}`,
    response: () => new Response(null, { status: 204 }),
    useRun: () => {
      const mutation = useRestoreHabit()
      return () => mutation.mutateAsync('habit-1')
    },
  },
  {
    name: 'checklist',
    route: `PUT ${API.habits.checklist('habit-1')}`,
    response: () => new Response(null, { status: 204 }),
    useRun: () => {
      const mutation = useUpdateChecklist()
      return () => mutation.mutateAsync({ habitId: 'habit-1', items: [{ text: 'Step 1', isChecked: true }] })
    },
  },
  {
    name: 'bulk delete',
    route: `DELETE ${API.habits.bulk}`,
    response: () => Response.json({ results: [{ index: 0, status: 'Success', habitId: 'habit-1', error: null }] }),
    useRun: () => {
      const mutation = useBulkDeleteHabits()
      return () => mutation.mutateAsync(['habit-1'])
    },
  },
  {
    name: 'bulk skip',
    route: `POST ${API.habits.bulkSkip}`,
    response: () => Response.json({ results: [{ index: 0, status: 'Success', habitId: 'habit-1', error: null }] }),
    useRun: () => {
      const mutation = useBulkSkipHabits()
      return () => mutation.mutateAsync([{ habitId: 'habit-1' }])
    },
  },
] as const

describe('returning profile after other completion writes', () => {
  it.each(completionWriteCases)('refreshes profile after $name', async ({ route, response, useRun }) => {
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1' })])
    harness.queryClient.setQueryData(
      profileKeys.detail(),
      createMockProfile({ timeZone: 'UTC', lastCompletionDate: '2026-08-20' }),
    )
    harness.setRoute(route, response)
    harness.setRoute(`GET ${API.profile.get}`, () =>
      Response.json(createMockProfile({ timeZone: 'UTC', lastCompletionDate: '2026-09-12' })),
    )

    const hook = await harness.renderHook(() => ({ profile: useProfile(), runWrite: useRun() }))
    expect(hook.current.profile.profile?.lastCompletionDate).toBe('2026-08-20')
    expect(harness.requests).toEqual([])

    await act(async () => { await hook.current.runWrite() })

    await vi.waitFor(() => expect(hook.current.profile.profile?.lastCompletionDate).toBe('2026-09-12'))
    expect(harness.queryClient.getQueryData<Profile>(profileKeys.detail())?.lastCompletionDate).toBe('2026-09-12')
    expect(harness.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      route,
      `GET ${API.profile.get}`,
    ])
  })
})
