import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { stubApiFetch } from '@/__tests__/support/api-fetch'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { useAppToastStore } from '@/stores/app-toast-store'

const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')
vi.mock('expo-crypto', () => ({ randomUUID: () => '33333333-3333-4333-8333-333333333333' }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))

const schedule = { emoji: '🏊', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [], isComplete: false }
const habit = createMockHabit({ id: '11111111-1111-4111-8111-111111111111', title: 'Swim', emoji: null, dueTime: null, tags: [], linkedGoals: [], checklistItems: [] })
let tree: ReactTestRenderer

afterEach(async () => {
  await act(() => tree.update(<></>))
  vi.unstubAllGlobals()
  useAppToastStore.setState({ currentToast: null, queue: [] })
})

describe.each(['create', 'edit'] as const)('%s form suggestion stages', (owner) => {
  it('asks only the schedule for an emoji', async () => {
    const requests = stubApiFetch((request) => {
      if (request.path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true, timeZone: 'UTC' }))
      if (request.path === API.config.get) return Response.json(createMockConfigResponse())
      return request.path === API.habits.suggestSetup ? Response.json(schedule) : Response.json([])
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(habitKeys.detail(habit.id), { ...habit, parentId: null, children: [] })
    await act(() => {
      tree = create(<QueryClientProvider client={client}>{owner === 'create'
        ? <CreateHabitModal open initialTitle="Swim" onClose={vi.fn()} />
        : <EditHabitModal open habit={habit} onClose={vi.fn()} />}</QueryClientProvider>)
    })
    const control = () => tree.root.findAll((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'habits.form.suggestEmoji')[0]
    await vi.waitFor(() => expect(control()).toBeDefined())
    await act(() => { (control()!.props.onPress as () => void)() })

    await vi.waitFor(() => expect(useAppToastStore.getState().currentToast?.toast.message).toBe('habits.form.aiSuggestApplied'))
    expect(requests.filter((request) => request.path === API.habits.suggestSetup).map((request) => request.body)).toEqual([{ title: 'Swim', language: 'en', stage: 'schedule' }])
    const picker = tree.root.findAll((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'habits.form.emojiOpenPicker')[0]!
    expect(picker.findAll((node) => node.props.children === '🏊').length).toBeGreaterThan(0)
  })
})
