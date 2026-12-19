import type { ReactNode } from 'react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import type { HabitPhraseReadResponse } from '@orbit/shared/types/habit'
import { holdAccount } from '@/__tests__/support/account-change'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { useGuidedHabitFlow } from '@/components/habits/guided/use-guided-habit-flow'
import { useHabitForm } from '@/hooks/use-habit-form'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined), set: vi.fn() }),
}))

const PROPOSAL: HabitPhraseReadResponse = { read: true, emoji: '🪴', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '10:00', subHabits: [], checklistItems: [] }

function holdRead() {
  const held: ((response: Response) => void)[] = []
  vi.stubGlobal('fetch', (input: string) => {
    const path = new URL(input, 'http://localhost').pathname
    if (path !== API.habits.readPhrase) return Promise.reject(new Error(`Unexpected request: ${path}`))
    return new Promise<Response>((resolve) => { held.push(resolve) })
  })
  return async (flow: () => ReturnType<typeof useGuidedHabitFlow>) => {
    await waitFor(() => expect(held).toHaveLength(1))
    await act(async () => { held[0]!(Response.json(PROPOSAL)) })
    await waitFor(() => expect(flow().reading).toBe(false))
  }
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
  const hook = renderHook(() => {
    const formHelpers = useHabitForm({ initialData: { dueDate: '' } })
    return { formHelpers, flow: useGuidedHabitFlow({ formHelpers, lockedGeneral: null, mode: 'create' }) }
  }, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
  const flow = () => hook.result.current.flow
  const values = () => hook.result.current.formHelpers.form.getValues()
  const say = (title: string) => act(() => { flow().changeTitle(title) })
  say('water the plants')
  return { flow, values, say }
}

describe('web guided habit flow against a late answer of Orbit', () => {
  beforeEach(() => { holdAccount('user-1') })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('keeps the emoji the person picks while Orbit suggests one', async () => {
    const arrive = holdRead()
    const { flow, values } = mount()
    await act(async () => { void flow().suggestEmoji() })
    act(() => { flow().chooseEmoji('🎸') })
    await arrive(flow)
    expect(values().emoji).toBe('🎸')
    expect(flow().proposals.emoji).toBe(false)
  })

  it.each(['', '🎸'])('fills the emoji the person asks for and leaves alone, over the earlier pick "%s"', async (earlier) => {
    const arrive = holdRead()
    const { flow, values } = mount()
    if (earlier) act(() => { flow().chooseEmoji(earlier) })
    await act(async () => { void flow().suggestEmoji() })
    await arrive(flow)
    expect(values().emoji).toBe('🪴')
    expect(flow().proposals.emoji).toBe(true)
  })

  it('fills the repeat and the time of a person who chose neither', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    say('water the plants every day at 9')
    say('water the plants')
    await act(async () => { void flow().leavePhrase() })
    await arrive(flow)
    expect(values()).toMatchObject({ frequencyUnit: 'Day', dueTime: '10:00', emoji: '🪴' })
  })

  it('proposes no repeat over one the person chose, then typed over and deleted in the name', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    act(() => { flow().controller.setRecurrence({ unit: 'Week', quantity: 1, days: ['Monday'], monthDays: [], flexible: false, intervalWeeks: 1 }) })
    say('water the plants every day')
    say('water the plants')
    await act(async () => { void flow().leavePhrase() })
    await arrive(flow)
    expect(values().frequencyUnit ?? null).toBeNull()
    expect(flow().proposals.schedule).toBe(false)
    expect(values().emoji).toBe('🪴')
  })

  it('keeps a task as a task when the person chose the repeat that the proposal would set', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    act(() => { flow().controller.setRecurrence({ unit: 'Week', quantity: 1, days: ['Monday'], monthDays: [], flexible: false, intervalWeeks: 1 }) })
    say('water the plants tomorrow')
    say('water the plants')
    await act(async () => { void flow().leavePhrase() })
    await arrive(flow)
    expect(values()).toMatchObject({ itemType: 'task', emoji: '🪴' })
  })

  it('proposes no time over one the person chose, then typed over and deleted in the name', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    act(() => { flow().readWhenWords('every day at 8') })
    say('water the plants at 9')
    say('water the plants')
    await act(async () => { void flow().leavePhrase() })
    await arrive(flow)
    expect(values().dueTime).toBe('')
    expect(flow().proposals.time).toBe(false)
    expect(values().emoji).toBe('🪴')
  })

  it('proposes no time over one the person answered on the Time step, then typed over and deleted in the name', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    act(() => { flow().answerTime('08:00') })
    say('water the plants at 9')
    say('water the plants')
    await act(async () => { void flow().leavePhrase() })
    await arrive(flow)
    expect(values().dueTime).toBe('')
    expect(flow().proposals.time).toBe(false)
  })

  it.each([
    ['Today', (flow: ReturnType<typeof useGuidedHabitFlow>) => flow.answerWhen('today')],
    ['a picked date', (flow: ReturnType<typeof useGuidedHabitFlow>) => flow.chooseDate('2027-01-05')],
  ])('keeps a task as a task when the person answered %s on the When step, then typed a repeat in the name and deleted it', async (_, answer) => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    act(() => { answer(flow()) })
    say('water the plants every day')
    say('water the plants')
    await act(async () => { void flow().leavePhrase() })
    await arrive(flow)
    expect(values()).toMatchObject({ itemType: 'task', emoji: '🪴' })
  })
})
