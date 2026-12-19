import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { stubUpstream } from '@/__tests__/support/server-api'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), unstable_isUnrecognizedActionError: () => false }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/hooks/use-profile', () => ({ useHasProAccess: () => true, useProfile: () => ({ profile: { hasProAccess: true, timeZone: 'UTC', weekStartDay: 1, language: 'en' } }) }))
vi.mock('@/hooks/use-config', async () => { const { DEFAULT_CONFIG } = await import('@orbit/shared/types/config'); return { useConfig: () => ({ config: DEFAULT_CONFIG }) } })
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/habits/habit-form-fields', () => ({
  HabitFormFields: (props: { formHelpers: HabitFormHelpers; onSuggestSetup?: () => unknown; onSuggestEmoji?: () => unknown }) => <>
    <button type="button" onClick={() => { void props.onSuggestSetup?.() }}>setup</button>
    <button type="button" onClick={() => { void props.onSuggestEmoji?.() }}>emoji</button>
    <output>{`${props.formHelpers.form.watch('emoji') ?? ''} ${props.formHelpers.form.watch('dueTime') ?? ''}`}</output>
  </>,
}))

const schedule = { emoji: '🏊', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [], isComplete: false }
const habit = createMockHabit({ id: '11111111-1111-4111-8111-111111111111', title: 'Swim', emoji: null, dueTime: null, tags: [], linkedGoals: [], checklistItems: [] })

beforeEach(() => { useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAppToastStore.setState({ currentToast: null, queue: [] }) })

async function press(owner: 'create' | 'edit', button: 'setup' | 'emoji') {
  const requests = stubUpstream((request) => {
    if (request.path !== API.habits.suggestSetup) return Response.json([])
    return (request.body as { stage: string }).stage === 'schedule' ? Response.json(schedule) : Response.json({ error: 'No' }, { status: 500 })
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(habitKeys.detail(habit.id), { ...habit, parentId: null, children: [] })
  render(<QueryClientProvider client={client}>{owner === 'create'
    ? <CreateHabitModal open initialTitle="Swim" onOpenChange={vi.fn()} />
    : <EditHabitModal open habit={habit} onOpenChange={vi.fn()} />}</QueryClientProvider>)
  const control = await screen.findByRole('button', { name: button })
  await act(async () => { fireEvent.click(control) })
  return () => requests.filter((request) => request.path === API.habits.suggestSetup).map((request) => (request.body as { stage: string }).stage)
}

describe.each(['create', 'edit'] as const)('%s form suggestion stages', (owner) => {
  it('applies the schedule and states the error when the lists fail', async () => {
    const stages = await press(owner, 'setup')
    await waitFor(() => expect(useAppToastStore.getState().currentToast?.toast.message).toBe('habits.form.aiSuggestError'))
    expect(stages()).toEqual(['schedule', 'details'])
    expect(document.querySelector('output')).toHaveTextContent('🏊 07:00')
  })

  it('asks only the schedule for an emoji', async () => {
    const stages = await press(owner, 'emoji')
    await waitFor(() => expect(useAppToastStore.getState().currentToast?.toast.message).toBe('habits.form.aiSuggestApplied'))
    expect(stages()).toEqual(['schedule'])
  })
})
