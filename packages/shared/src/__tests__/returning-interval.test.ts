import { describe, expect, it } from 'vitest'
import { getOpenReturn, getReturnBacklog, getReturningInterval } from '../utils/returning-interval'
import { createMockHabit } from './factories'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

const noon = new Date('2026-08-29T12:00:00Z')

describe('getReturningInterval', () => {
  it('names the last completion in the bounded sentence in both locales', () => {
    expect(en.todayAi.returningBounded).toContain('completed a habit')
    expect(ptBR.todayAi.returningBounded).toContain('concluiu um hábito')
  })
  it.each([['en', en.todayAi.returningElapsed], ['pt-BR', ptBR.todayAi.returningElapsed]])('keeps the %s sentence of a gap inside the window with its count of days', (_locale, sentence) => {
    expect(sentence).toMatch(/\{days, plural/u)
  })
  it.each([['en', en.todayAi.guided.returning], ['pt-BR', ptBR.todayAi.guided.returning]])('writes the %s sentence after a gap as one sentence with no count of days', (_locale, sentence) => {
    expect(sentence).not.toMatch(/\d|\{|#|plural/u)
    expect(sentence.match(/[.!?]/gu)).toEqual(['.'])
    expect(sentence).not.toMatch(/\b(days?|dias?|ago|há|missed|perdeu|faltou)\b/iu)
  })
  it.each([null, undefined])('hides an unavailable completion date: %s', (lastCompletionDate) => {
    expect(getReturningInterval(lastCompletionDate, 'UTC', noon)).toBeNull()
  })

  it.each([
    ['2026-08-30', null],
    ['2026-08-29', null],
    ['2026-08-27', null],
    ['2026-08-26', { kind: 'elapsed', days: 3 }],
    ['2026-07-30', { kind: 'elapsed', days: 30 }],
    ['2026-07-29', { kind: 'bounded' }],
  ] as const)('classifies %s against the account day', (lastCompletionDate, expected) => {
    expect(getReturningInterval(lastCompletionDate, 'UTC', noon)).toEqual(expected)
  })

  it('uses the account timezone at a day boundary', () => {
    const instant = new Date('2026-08-29T01:00:00Z')

    expect(getReturningInterval('2026-08-25', 'America/Sao_Paulo', instant))
      .toEqual({ kind: 'elapsed', days: 3 })
    expect(getReturningInterval('2026-08-25', 'UTC', instant))
      .toEqual({ kind: 'elapsed', days: 4 })
  })
})

describe('getOpenReturn', () => {
  const person = { lastCompletionDate: '2026-08-20', timeZone: 'UTC' }

  it.each([
    ['', { kind: 'elapsed', days: 9 }],
    ['2026-08-29', null],
    ['2026-08-27', null],
    ['2026-08-26', { kind: 'elapsed', days: 9 }],
  ] as const)('shows the page again only 3 days after its answer: %s', (answeredOn, expected) => {
    expect(getOpenReturn(person, answeredOn, noon)).toEqual(expected)
  })

  it('stays closed for a person with no completion or no profile', () => {
    expect(getOpenReturn({ lastCompletionDate: null, timeZone: 'UTC' }, '', noon)).toBeNull()
    expect(getOpenReturn(undefined, '', noon)).toBeNull()
  })
})

describe('getReturnBacklog', () => {
  const late = (id: string, more = {}) => createMockHabit({ id, frequencyUnit: null, isOverdue: true, ...more })
  const stopped = (id: string, more = {}) => createMockHabit({ id, frequencyUnit: 'Day', instances: [{ date: '2026-08-27', status: 'Overdue', logId: null }], ...more })
  const pro = { hasProAccess: true, resting: false }

  it('counts the late tasks and the habits that stopped, with no habit to avoid and nothing that is done', () => {
    expect(getReturnBacklog([
      late('a'), late('b'), late('done', { isCompleted: true }), late('today', { isOverdue: false }),
      stopped('c'), stopped('avoid', { isBadHabit: true }), createMockHabit({ id: 'fresh', frequencyUnit: 'Day', instances: [] }),
    ], pro)).toEqual({ lateTasks: 2, stoppedHabits: 1 })
  })

  it('offers no plan for one or two items', () => {
    expect(getReturnBacklog([late('a'), stopped('b')], pro)).toBeNull()
  })

  it.each([{ hasProAccess: false, resting: false }, { hasProAccess: true, resting: true }])('offers no plan when Orbit cannot make one: %o', (person) => {
    expect(getReturnBacklog([late('a'), late('b'), late('c')], person)).toBeNull()
  })
})
