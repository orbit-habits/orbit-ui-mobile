import { describe, expect, it } from 'vitest'
import cases from './fixtures/habit-turns.json'
import { parseAPIDate } from '../utils/dates'
import { habitTurnUnit, habitTurnsNewestFirst, type HabitScheduleSource } from '../utils/habit-turns'

interface TurnCase {
  name: string; unit: string | null; start: string; today: string; logs: string[]; turns: string
  quantity?: number; weekStart?: number; intervalWeeks?: number; monthDays?: number[]; days?: string[]
  flexible?: boolean; bad?: boolean; end?: string; legacyDue?: string; moved?: string; setAside?: string[]
}

const sourceOf = (turnCase: Partial<TurnCase>): HabitScheduleSource => ({
  createdAtUtc: `${turnCase.start ?? '2026-01-01'}T12:00:00Z`,
  dueDate: turnCase.legacyDue ?? turnCase.start ?? '2026-01-01',
  scheduledStartDate: turnCase.legacyDue ? null : turnCase.start ?? '2026-01-01',
  movedOccurrenceDate: turnCase.moved ?? null,
  setAsideDates: turnCase.setAside ?? [],
  endDate: turnCase.end ?? null,
  frequencyUnit: turnCase.unit === undefined ? 'Day' : turnCase.unit,
  frequencyQuantity: turnCase.quantity ?? 1,
  intervalWeeks: turnCase.intervalWeeks ?? null,
  monthDays: turnCase.monthDays ?? null,
  days: turnCase.days ?? [],
  isBadHabit: turnCase.bad ?? false,
  isFlexible: turnCase.flexible ?? false,
  isGeneral: false,
})
const logsOf = (dates: readonly string[]) => dates.map((date) => ({ date, value: 1 }))
const LETTER = { done: 'D', missed: 'M', open: 'O' } as const

describe('the turns of a habit, with the cases of the API', () => {
  it.each(cases as TurnCase[])('$name', (turnCase) => {
    const turns = habitTurnsNewestFirst(sourceOf(turnCase), logsOf(turnCase.logs), parseAPIDate(turnCase.today), turnCase.weekStart === 0 ? 0 : 1)
    expect(turns.map((turn) => LETTER[turn.state]).reverse().join('')).toBe(turnCase.turns)
  })

  it('keeps the history of a legacy weekly habit that was done on other days of the week', () => {
    const legacy = { ...sourceOf({ unit: 'Week' }), scheduledStartDate: null, createdAtUtc: '2026-12-04T12:00:00Z', dueDate: '2026-12-25' }
    const turns = (logs: string[]) => habitTurnsNewestFirst(legacy, logsOf(logs), parseAPIDate('2026-12-24'), 1)
    expect(turns(['2026-12-06', '2026-12-08', '2026-12-17']).map((turn) => turn.state)).toEqual(['open', 'done', 'done', 'done'])
    expect(turns(['2026-12-06'])).toEqual([])
  })
})

describe('the word for one turn', () => {
  it.each([
    [{ unit: 'Day' }, 'day', 1],
    [{ unit: 'Day', days: ['Monday'] }, 'scheduledDay', 1],
    [{ unit: 'Month', monthDays: [8, 15] }, 'scheduledDay', 1],
    [{ unit: 'Month', monthDays: [8] }, 'month', 1],
    [{ unit: 'Week' }, 'week', 1],
    [{ unit: 'Week', quantity: 3, flexible: true }, 'week', 1],
    [{ unit: 'Week', intervalWeeks: 2 }, 'weekBlock', 2],
    [{ unit: 'Day', quantity: 3 }, 'dayBlock', 3],
    [{ unit: 'Year' }, 'year', 1],
  ] as const)('%j is %s', (turnCase, unit, every) => {
    expect(habitTurnUnit(sourceOf(turnCase as Partial<TurnCase>))).toEqual({ unit, every })
  })
})
