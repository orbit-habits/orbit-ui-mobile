import { describe, expect, it } from 'vitest'
import { agendaDayHeight, agendaHourHeight, choiceRowHeight, dayHabitHeight, goalLaneHeight, noticeRowHeight } from '@/lib/row-heights'

const room = { width: 0, rem: 16 }
const wide = { width: 1000, rem: 16 }

describe('the expected height of a row', () => {
  it.each([room, wide])('is the height that the browser draws for one line, at $width px', (size) => {
    expect(Math.round(choiceRowHeight({ title: 'Run', notes: ['3'], marked: true }, size))).toBe(50)
    expect(Math.round(noticeRowHeight({ title: 'Run', body: 'It is time', isRead: true }, size))).toBe(90)
    expect(Math.round(dayHabitHeight({ title: 'Run', timed: true }, size))).toBe(56)
  })

  it('gives the first goal the room of its flag, and each next goal the space above it', () => {
    const heights = [0, 1].map((index) => Math.round(goalLaneHeight({ title: 'Run', index, abandoned: false }, wide)))
    expect(heights).toEqual([110, 120])
    expect(Math.round(goalLaneHeight({ title: 'Run', index: 1, abandoned: true }, wide))).toBe(102)
  })

  it('gives a day of the agenda the space that its screen has above it, and an hour its smallest row', () => {
    expect([false, true].map((wideScreen) => Math.round(agendaDayHeight({ empty: false, wide: wideScreen })))).toEqual([49, 67])
    expect(Math.round(agendaDayHeight({ empty: true, wide: false }))).toBe(68)
    expect(agendaHourHeight({ title: 'Run', note: 'Google Calendar' }, wide)).toBe(58)
  })

  it('grows with the lines of the words of a person and with the size of the text', () => {
    const body = 'First\nSecond\nThird'
    expect(noticeRowHeight({ title: 'Run', body, isRead: true }, wide) - noticeRowHeight({ title: 'Run', body: 'First', isRead: true }, wide)).toBeCloseTo(36.4)
    expect(noticeRowHeight({ title: 'Run', body, isRead: true }, { ...wide, rem: 32 })).toBeGreaterThan(noticeRowHeight({ title: 'Run', body, isRead: true }, wide))
  })
})
