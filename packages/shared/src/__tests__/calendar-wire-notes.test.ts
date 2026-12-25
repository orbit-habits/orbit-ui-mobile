import { describe, expect, it } from 'vitest'
import { calendarWireNotes } from '../utils/calendar-redesign'

const entry = (habitId: string, dueTime: string | null, done = false) => ({ habitId, dueTime, status: done ? 'completed' as const : 'upcoming' as const })

describe('calendarWireNotes', () => {
  it('draws one note for a thousand habits at one hour, and the last one is on top', () => {
    const entries = Array.from({ length: 1000 }, (_, index) => entry(`h-${index}`, '08:00', index === 999))
    expect(calendarWireNotes(entries)).toEqual([{ habitId: 'h-999', part: expect.any(Number), done: true }])
  })

  it('keeps a note for each hour and none for a habit with no hour', () => {
    expect(calendarWireNotes([entry('a', '08:00'), entry('b', null), entry('c', '20:00', true)]).map((note) => note.habitId)).toEqual(['a', 'c'])
  })
})
