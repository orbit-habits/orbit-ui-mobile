import { describe, expect, it } from 'vitest'
import { calendarDayPageTitle, eventsByDay, isQuietCalendarMonth, resolveCalendarEventsDisplayState, sunRayAt, sunRayShape } from '../utils'

const january = new Date(2027, 0, 1)

describe('a month that has only its sentence', () => {
  it.each([
    { state: 'future' as const, hasEntries: false, events: [], quiet: true },
    { state: 'future' as const, hasEntries: true, events: [], quiet: false },
    { state: 'empty' as const, hasEntries: false, events: [{ startDate: '2027-01-08' }], quiet: false },
    { state: 'empty' as const, hasEntries: false, events: [{ startDate: '2027-02-08' }, { startDate: null }], quiet: true },
    { state: 'ready' as const, hasEntries: true, events: [], quiet: false },
    { state: 'loading' as const, hasEntries: false, events: [], quiet: false },
  ])('is quiet=$quiet when it is $state with habits=$hasEntries and $events.length events', ({ quiet, ...month }) => {
    expect(isQuietCalendarMonth({ ...month, currentMonth: january })).toBe(quiet)
  })
})

describe('the parts of a day', () => {
  it('groups the events by the day that they start', () => {
    const [first, second, undated] = [{ startDate: '2027-01-08' }, { startDate: '2027-01-08' }, { startDate: null }]
    expect([...eventsByDay([first!, second!, undated!])]).toEqual([['2027-01-08', [first, second]]])
  })

  it('says only the date while the habits of the day are not known', () => {
    const day = { dateKey: '2026-09-10', todayKey: '2026-09-12', locale: 'en', completed: 0, total: 0, labels: { done: 'all done', progress: '', nothing: 'nothing due' } }
    expect(calendarDayPageTitle({ ...day, known: false })).toBe('September 10')
    expect(calendarDayPageTitle(day)).toBe('September 10|nothing due')
  })

  it('keeps the saved events when a later read of them fails', () => {
    const read = { profileReady: true, enabled: true, isPending: false, error: new Error('Unavailable') }
    expect(resolveCalendarEventsDisplayState({ ...read, resultStatus: 'connected' })).toBe('ready')
    expect(resolveCalendarEventsDisplayState({ ...read, resultStatus: undefined })).toBe('failed')
  })
})

describe('a touch on the sun', () => {
  it('finds each ray at its end and along its body', () => {
    for (let index = 0; index < 30; index += 1) {
      const { from, to } = sunRayShape(index, 30, index % 2, 300, 60)
      expect(sunRayAt(to[0], to[1], 30, 300, 60)).toBe(index)
      expect(sunRayAt((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 30, 300, 60)).toBe(index)
    }
  })

  it('reads no day in the hub', () => {
    expect(sunRayAt(150, 152, 30, 300, 60)).toBeNull()
  })
})
