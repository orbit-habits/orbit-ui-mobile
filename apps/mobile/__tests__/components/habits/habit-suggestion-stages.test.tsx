import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { stubApiFetch } from '@/__tests__/support/api-fetch'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { useAppToastStore } from '@/stores/app-toast-store'

const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')
vi.mock('expo-crypto', () => ({ randomUUID: () => '33333333-3333-4333-8333-333333333333' }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))
vi.mock('@/hooks/use-profile', () => ({ useHasProAccess: () => true, useProfile: () => ({ profile: { hasProAccess: true, timeZone: 'UTC', weekStartDay: 1, language: 'en' } }) }))
vi.mock('@/hooks/use-config', async () => { const { DEFAULT_CONFIG } = await import('@orbit/shared/types/config'); return { useConfig: () => ({ config: DEFAULT_CONFIG }) } })
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: () => ({ requestPermission: vi.fn(), toggleReminder: vi.fn(), showNotice: false }) }))
vi.mock('@/components/habits/habit-form-fields', async () => {
  const { createElement } = await import('react')
  return { HabitFormFields: (props: { formHelpers: HabitFormHelpers }) => createElement('HabitFormFields', {
    ...props, shown: `${props.formHelpers.form.watch('emoji') ?? ''} ${props.formHelpers.form.watch('dueTime') ?? ''}`,
  }) }
})

const schedule = { emoji: '🏊', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [], isComplete: false }
const habit = createMockHabit({ id: '11111111-1111-4111-8111-111111111111', title: 'Swim', emoji: null, dueTime: null, tags: [], linkedGoals: [], checklistItems: [] })
let tree: ReactTestRenderer

afterEach(async () => {
  await act(() => tree.update(<></>))
  vi.unstubAllGlobals()
  useAppToastStore.setState({ currentToast: null, queue: [] })
})

async function press(owner: 'create' | 'edit', action: 'onSuggestSetup' | 'onSuggestEmoji') {
  const requests = stubApiFetch((request) => {
    if (request.path !== API.habits.suggestSetup) return Response.json([])
    return (request.body as { stage: string }).stage === 'schedule' ? Response.json(schedule) : Response.json({ error: 'No' }, { status: 500 })
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(habitKeys.detail(habit.id), { ...habit, parentId: null, children: [] })
  await act(async () => {
    tree = create(<QueryClientProvider client={client}>{owner === 'create'
      ? <CreateHabitModal open initialTitle="Swim" onClose={vi.fn()} />
      : <EditHabitModal open habit={habit} onClose={vi.fn()} />}</QueryClientProvider>)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const fields = () => tree.root.findAll((node) => String(node.type) === 'HabitFormFields')[0]!
  await act(async () => { await (fields().props[action] as () => Promise<unknown>)() })
  const stages = requests.filter((request) => request.path === API.habits.suggestSetup).map((request) => (request.body as { stage: string }).stage)
  return { stages, shown: () => fields().props.shown as string }
}

describe.each(['create', 'edit'] as const)('%s form suggestion stages', (owner) => {
  it('applies the schedule and states the error when the lists fail', async () => {
    const { stages, shown } = await press(owner, 'onSuggestSetup')
    expect(stages).toEqual(['schedule', 'details'])
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('habits.form.aiSuggestError')
    expect(shown()).toBe('🏊 07:00')
  })

  it('asks only the schedule for an emoji', async () => {
    const { stages } = await press(owner, 'onSuggestEmoji')
    expect(stages).toEqual(['schedule'])
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('habits.form.aiSuggestApplied')
  })
})
