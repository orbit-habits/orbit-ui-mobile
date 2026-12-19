import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HabitPhraseReadResponse } from '@orbit/shared/types/habit'
import { useGuidedHabitFlow } from '@/components/habits/guided/use-guided-habit-flow'
import { useHabitForm, type HabitFormHelpers } from '@/hooks/use-habit-form'

const TestRenderer = require('react-test-renderer')

const state = vi.hoisted(() => ({ read: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: state.read }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn() }) }))

const PROPOSAL: HabitPhraseReadResponse = { read: true, emoji: '🪴', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '10:00', subHabits: [], checklistItems: [] }

function act(callback: () => void): void {
  TestRenderer.act(() => { callback() })
}

async function settle(callback: () => void): Promise<void> {
  await TestRenderer.act(async () => {
    callback()
    await Promise.resolve()
  })
}

function holdRead() {
  let arrive!: (response: HabitPhraseReadResponse) => void
  state.read.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve }))
  return () => settle(() => arrive(PROPOSAL))
}

function mount() {
  let formHelpers!: HabitFormHelpers
  let current!: ReturnType<typeof useGuidedHabitFlow>
  function Harness() {
    formHelpers = useHabitForm({ initialData: { dueDate: '' } })
    current = useGuidedHabitFlow({ formHelpers, lockedGeneral: null, mode: 'create' })
    return null
  }
  act(() => { TestRenderer.create(<Harness />) })
  const flow = () => current
  const values = () => formHelpers.form.getValues()
  const say = (title: string) => act(() => { flow().changeTitle(title) })
  say('water the plants')
  return { flow, values, say }
}

describe('mobile guided habit flow against a late answer of Orbit', () => {
  beforeEach(() => { state.read.mockReset() })

  it('keeps the emoji the person picks while Orbit suggests one', async () => {
    const arrive = holdRead()
    const { flow, values } = mount()
    await settle(() => { void flow().suggestEmoji() })
    act(() => { flow().chooseEmoji('🎸') })
    await arrive()
    expect(values().emoji).toBe('🎸')
    expect(flow().proposals.emoji).toBe(false)
  })

  it.each(['', '🎸'])('fills the emoji the person asks for and leaves alone, over the earlier pick "%s"', async (earlier) => {
    const arrive = holdRead()
    const { flow, values } = mount()
    if (earlier) act(() => { flow().chooseEmoji(earlier) })
    await settle(() => { void flow().suggestEmoji() })
    await arrive()
    expect(values().emoji).toBe('🪴')
    expect(flow().proposals.emoji).toBe(true)
  })

  it('fills the repeat and the time of a person who chose neither', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    say('water the plants every day at 9')
    say('water the plants')
    await settle(() => { void flow().leavePhrase() })
    await arrive()
    expect(values()).toMatchObject({ frequencyUnit: 'Day', dueTime: '10:00', emoji: '🪴' })
  })

  it('proposes no repeat over one the person chose, then typed over and deleted in the name', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    act(() => { flow().controller.setRecurrence({ unit: 'Week', quantity: 1, days: ['Monday'], monthDays: [], flexible: false, intervalWeeks: 1 }) })
    say('water the plants every day')
    say('water the plants')
    await settle(() => { void flow().leavePhrase() })
    await arrive()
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
    await settle(() => { void flow().leavePhrase() })
    await arrive()
    expect(values()).toMatchObject({ itemType: 'task', emoji: '🪴' })
  })

  it('proposes no time over one the person chose, then typed over and deleted in the name', async () => {
    const arrive = holdRead()
    const { flow, values, say } = mount()
    act(() => { flow().readWhenWords('every day at 8') })
    say('water the plants at 9')
    say('water the plants')
    await settle(() => { void flow().leavePhrase() })
    await arrive()
    expect(values().dueTime).toBe('')
    expect(flow().proposals.time).toBe(false)
    expect(values().emoji).toBe('🪴')
  })
})
