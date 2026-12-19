import { describe, expect, it, vi } from 'vitest'
import { runHabitSetupStages } from '../hooks/habit-setup-stages-core'
import type { HabitSetupSuggestion, HabitSetupSuggestionRequest } from '../types/habit'

const schedule: HabitSetupSuggestion = {
  emoji: '📖', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false,
  flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [], isComplete: false,
}
const details: HabitSetupSuggestion = {
  ...schedule, emoji: '🏃', frequencyUnit: 'Week', dueTime: null, subHabits: ['Open the book'], isComplete: true,
}

function answers(...list: (HabitSetupSuggestion | Error)[]) {
  return vi.fn(async (_request: HabitSetupSuggestionRequest) => {
    const next = list.shift()
    if (!next || next instanceof Error) throw next ?? new Error('Unexpected call')
    return next
  })
}

describe('runHabitSetupStages', () => {
  it('hands over the first answer before the second call and takes only the lists from it', async () => {
    const order: string[] = []
    const ask = vi.fn(async (request: HabitSetupSuggestionRequest) => {
      order.push(`ask ${request.stage}`)
      return request.stage === 'schedule' ? schedule : details
    })
    const onSchedule = vi.fn(() => { order.push('first answer') })

    const run = await runHabitSetupStages({ title: 'Read', language: 'en', onSchedule }, ask)

    expect(order).toEqual(['ask schedule', 'first answer', 'ask details'])
    expect(onSchedule).toHaveBeenCalledWith(schedule)
    expect(ask.mock.calls[0]?.[0]).toEqual({ title: 'Read', language: 'en', stage: 'schedule' })
    expect(ask.mock.calls[1]?.[0]).toEqual({ title: 'Read', language: 'en', stage: 'details' })
    expect(run).toEqual({ ...schedule, subHabits: ['Open the book'], isComplete: true })
  })

  it.each([
    ['a cached title', { ...details, isComplete: true }],
    ['an API without stages', { ...details, isComplete: undefined }],
  ])('makes one call for %s', async (_case, answer) => {
    const ask = answers(answer)
    const run = await runHabitSetupStages({ title: 'Read' }, ask)
    expect(ask).toHaveBeenCalledOnce()
    expect(run).toEqual(answer)
  })

  it('keeps the first answer when the second call fails, unless the error ends the run', async () => {
    expect(await runHabitSetupStages({ title: 'Read' }, answers(schedule, new Error('offline')))).toEqual({ ...schedule, detailsFailed: true })
    await expect(runHabitSetupStages({ title: 'Read' }, answers(schedule, new Error('refused')), () => true)).rejects.toThrow('refused')
  })

  it('rejects when the first call fails', async () => {
    const ask = answers(new Error('limit'))
    await expect(runHabitSetupStages({ title: 'Read' }, ask)).rejects.toThrow('limit')
    expect(ask).toHaveBeenCalledOnce()
  })

  it.each([
    ['schedule-only', { title: 'Read', stage: 'schedule' }],
    ['one-call', { title: 'Read' }],
  ] as const)('makes one call with the %s plan', async (plan, request) => {
    const ask = answers(schedule)
    await runHabitSetupStages({ title: 'Read', plan }, ask)
    expect(ask.mock.calls).toEqual([[request]])
  })
})
