import { afterEach, describe, expect, it, vi } from 'vitest'
import { skipWithQuestion, writeSkipGroup } from '../hooks/skip-question-core'
import { askWhatToSkip, skipQuestionStore } from '../stores/skip-question-store'
import type { NormalizedHabit } from '../types/habit'
import { chooseSkipItem, dialFrontAfterSkip, habitsThatLeave, isSkipItemChosen, skipQuestionItems } from '../utils'
import { createMockHabit } from './factories'

const day = { date: '2026-09-12', today: '2026-09-12' }
const due = (id: string, parentId: string | null, change: Partial<NormalizedHabit> = {}) =>
  createMockHabit({ id, title: id, parentId, dueDate: day.date, scheduledDates: [day.date], ...change })
const home = due('home', null)
const kitchen = due('kitchen', 'home')
const tree = [home, kitchen, due('dishes', 'kitchen'), due('stove', 'kitchen'), due('bath', 'home', { isCompleted: true, isLoggedInRange: true }), due('towels', 'bath'), due('floor', 'home', { isCompleted: true, isLoggedInRange: true })]
const childrenIn = (habits: readonly NormalizedHabit[]) => (id: string) => habits.filter((habit) => habit.parentId === id)
const items = skipQuestionItems(home, childrenIn(tree), day)

afterEach(() => skipQuestionStore.get()?.answer(null))

describe('the lines of the question', () => {
  it('lists the open sub-habits of all levels, and keeps a done one only when it holds an open one', () => {
    expect(items.map(({ id, depth, skips }) => [id, depth, skips])).toEqual([
      ['home', 0, true], ['kitchen', 1, true], ['dishes', 2, true], ['stove', 2, true], ['bath', 1, false], ['towels', 2, true],
    ])
  })

  it.each([
    ['is done', { isCompleted: true, isLoggedInRange: true }],
    ['is skipped', { isSkippedOnDate: true }],
    ['has no day', { isGeneral: true }],
    ['is due on another day', { dueDate: '2026-09-14', scheduledDates: ['2026-09-14'] }],
  ])('leaves out a sub-habit that %s', (_name, change) => {
    expect(skipQuestionItems(home, childrenIn([due('child', 'home', change)]), day)).toHaveLength(1)
  })

  it('takes a whole group with one press, and one line alone', () => {
    const group = chooseSkipItem(items, new Set(), 1, true)
    expect([...group]).toEqual(['kitchen', 'dishes', 'stove'])
    expect([...chooseSkipItem(items, group, 2, false)]).toEqual(['kitchen', 'stove'])
    expect([...chooseSkipItem(items, new Set(), 0, true)]).toEqual(['home', 'kitchen', 'dishes', 'stove', 'towels'])
  })

  it('shows a done group as chosen when all its open sub-habits are, and never skips it', () => {
    const chosen = chooseSkipItem(items, new Set(), 4, true)
    expect([...chosen]).toEqual(['towels'])
    expect(isSkipItemChosen(items, chosen, 4)).toBe(true)
    expect(isSkipItemChosen(items, new Set(), 4)).toBe(false)
  })

  it('lets a habit leave the day only when no open sub-habit stays inside', () => {
    expect(habitsThatLeave(items, new Set(['home']))).toEqual([])
    expect(habitsThatLeave(items, new Set(['home', 'kitchen', 'dishes', 'stove']))).toEqual(['kitchen', 'dishes', 'stove'])
    expect(habitsThatLeave(items, new Set(['home', 'kitchen', 'dishes', 'stove', 'towels']))).toHaveLength(5)
  })
})

describe('the way from the press to the write', () => {
  const run = (habits: readonly NormalizedHabit[]) => {
    const calls = { onAsk: vi.fn(), onStart: vi.fn(), skipOne: vi.fn(async () => undefined), skipGroup: vi.fn(async () => undefined) }
    return { calls, done: skipWithQuestion({ habit: home, getChildren: childrenIn(habits), ...day, ...calls }) }
  }

  it('skips a habit with no open sub-habit at once', async () => {
    const { calls, done } = run([])
    expect(await done).toBe(true)
    expect(calls.onAsk).not.toHaveBeenCalled()
    expect(calls.skipOne).toHaveBeenCalledWith('home')
    expect(calls.onStart).toHaveBeenCalledWith({ ids: ['home'], leaving: ['home'] })
  })

  it('writes nothing before the answer, and nothing after a close', async () => {
    const { calls, done } = run(tree)
    expect(skipQuestionStore.get()?.items).toEqual(items)
    expect(calls.onStart).not.toHaveBeenCalled()
    skipQuestionStore.get()?.answer(null)
    expect(await done).toBe(false)
    expect(calls.skipOne).not.toHaveBeenCalled()
    expect(calls.skipGroup).not.toHaveBeenCalled()
    expect(skipQuestionStore.get()).toBeNull()
  })

  it('writes the chosen habits as one group', async () => {
    const { calls, done } = run(tree)
    skipQuestionStore.get()?.answer(['kitchen', 'dishes', 'stove'])
    expect(await done).toBe(true)
    expect(calls.skipGroup).toHaveBeenCalledWith(['kitchen', 'dishes', 'stove'])
    expect(calls.onStart).toHaveBeenCalledWith({ ids: ['kitchen', 'dishes', 'stove'], leaving: ['kitchen', 'dishes', 'stove'] })
  })

  it('closes the first question when a second one opens', async () => {
    const first = askWhatToSkip(items)
    const second = askWhatToSkip(items)
    expect(await first).toBeNull()
    skipQuestionStore.get()?.answer(['home'])
    expect(await second).toEqual(['home'])
  })

  it('says how many habits were not skipped, and gives their ids', async () => {
    const showError = vi.fn()
    const input = { items: [{ habitId: 'a', date: day.date }, { habitId: 'b', date: day.date }], showError, t: (key: string, values?: Record<string, string | number | Date>) => values?.count === undefined ? key : `${key} ${String(values.count)}` }
    expect(await writeSkipGroup({ ...input, write: async () => ({ results: [{ habitId: 'a', status: 'Success' }, { habitId: 'b', status: 'Failed' }] }) })).toEqual(['b'])
    expect(showError).toHaveBeenLastCalledWith('habits.skipQuestion.failed 1')
    expect(await writeSkipGroup({ ...input, write: () => Promise.reject(new Error('down')) })).toEqual(['a', 'b'])
    expect(showError).toHaveBeenCalledTimes(2)
  })
})

it('keeps the asked habit in front when only its sub-habits were skipped', () => {
  const dial = [{ id: 'home', done: false }, { id: 'walk', done: false }, { id: 'read', done: false }]
  expect(dialFrontAfterSkip(dial, 'home', ['kitchen'])).toBe('home')
  expect(dialFrontAfterSkip(dial, 'home', ['home', 'walk'])).toBe('read')
})
