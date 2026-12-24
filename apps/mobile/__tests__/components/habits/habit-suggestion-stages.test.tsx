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
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { useAppToastStore } from '@/stores/app-toast-store'

const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')
vi.mock('expo-crypto', () => ({ randomUUID: () => '33333333-3333-4333-8333-333333333333' }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))

const schedule = { read: true, emoji: '🏊', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [], isComplete: false }
const habit = createMockHabit({ id: '11111111-1111-4111-8111-111111111111', title: 'Swim', emoji: null, dueTime: null, tags: [], linkedGoals: [], checklistItems: [] })
let tree: ReactTestRenderer

afterEach(async () => {
  await act(() => tree.update(<></>))
  vi.unstubAllGlobals()
  useAppToastStore.setState({ currentToast: null, queue: [] })
})

describe.each(['create', 'edit'] as const)('%s form suggestion stages', (owner) => {
  it('asks the phrase read for an emoji, from the emoji step', async () => {
    const requests = stubApiFetch((request) => {
      if (request.path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true, timeZone: 'UTC' }))
      if (request.path === API.config.get) return Response.json(createMockConfigResponse())
      return request.path === API.habits.readPhrase ? Response.json(schedule) : Response.json([])
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(habitKeys.detail(habit.id), { ...habit, parentId: null, children: [] })
    await act(() => {
      tree = create(<QueryClientProvider client={client}><PushNotificationsProvider>{owner === 'create'
        ? <CreateHabitModal open initialTitle="Swim" onClose={vi.fn()} />
        : <EditHabitModal open habit={habit} onClose={vi.fn()} />}</PushNotificationsProvider></QueryClientProvider>)
    })
    const text = (node: { findAll: (predicate: (child: { type: unknown }) => boolean) => { props: { children?: unknown } }[] }) => node.findAll((child) => child.type === 'Text').map((child) => child.props.children).join('')
    const press = (label: string) => tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function'
      && (node.props.accessibilityLabel === label || String(node.props.accessibilityLabel).startsWith(`${label}, `) || (String(node.props.testID).startsWith('button-') && text(node) === label)))[0]
    const onEmojiStep = () => tree.root.findAll((node) => node.props.accessibilityLabel === 'habits.form.emojiOpenPicker').length > 0
    const control = () => onEmojiStep() ? press('habits.form.emojiSuggest') : undefined
    await vi.waitFor(async () => {
      if (control()) return
      const next = press('habits.flow.summary.emoji') ?? press('habits.flow.more') ?? tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'button-primary-sm' && typeof node.props.onPress === 'function')[0]
      if (next) await act(async () => { (next.props.onPress as () => void)(); await Promise.resolve() })
      expect(control()).toBeDefined()
    }, { timeout: 4000, interval: 100 })
    await act(() => { (control()!.props.onPress as () => void)() })

    await vi.waitFor(() => expect(tree.root.findAll((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'habits.form.emojiOpenPicker')[0]?.findAll((node) => node.props.children === '🏊').length).toBeGreaterThan(0))
    expect(requests.filter((request) => request.path === API.habits.readPhrase).map((request) => request.body)).toContainEqual({ phrase: 'Swim', language: 'en' })
    const picker = tree.root.findAll((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'habits.form.emojiOpenPicker')[0]!
    expect(picker.findAll((node) => node.props.children === '🏊').length).toBeGreaterThan(0)
  })
})
