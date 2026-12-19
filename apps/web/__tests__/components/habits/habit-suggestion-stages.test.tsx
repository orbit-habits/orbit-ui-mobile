import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { stubUpstream } from '@/__tests__/support/server-api'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), unstable_isUnrecognizedActionError: () => false }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))

const schedule = { emoji: '🏊', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [], isComplete: false }
const habit = createMockHabit({ id: '11111111-1111-4111-8111-111111111111', title: 'Swim', emoji: null, dueTime: null, tags: [], linkedGoals: [], checklistItems: [] })

beforeEach(() => { useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAppToastStore.setState({ currentToast: null, queue: [] }) })

describe.each(['create', 'edit'] as const)('%s form suggestion stages', (owner) => {
  it('asks only the schedule for an emoji', async () => {
    const requests = stubUpstream((request) => {
      if (request.path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true, timeZone: 'UTC' }))
      if (request.path === API.config.get) return Response.json(createMockConfigResponse())
      return request.path === API.habits.suggestSetup ? Response.json(schedule) : Response.json([])
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(habitKeys.detail(habit.id), { ...habit, parentId: null, children: [] })
    render(<QueryClientProvider client={client}>{owner === 'create'
      ? <CreateHabitModal open initialTitle="Swim" onOpenChange={vi.fn()} />
      : <EditHabitModal open habit={habit} onOpenChange={vi.fn()} />}</QueryClientProvider>)
    const control = await screen.findByRole('button', { name: 'habits.form.suggestEmoji' })
    await act(async () => { fireEvent.click(control) })

    await waitFor(() => expect(useAppToastStore.getState().currentToast?.toast.message).toBe('habits.form.aiSuggestApplied'))
    expect(requests.filter((request) => request.path === API.habits.suggestSetup).map((request) => request.body)).toEqual([{ title: 'Swim', language: 'en', stage: 'schedule' }])
    expect(screen.getByRole('button', { name: 'habits.form.emojiOpenPicker' })).toHaveTextContent('🏊')
  })
})
