import { describe, expect, it } from 'vitest'
import { habitSentenceInputFromForm } from '../utils/habit-sentence'

const context = { translate: (key: string) => key, displayTime: (time: string | null | undefined) => time ?? '', reminderTimes: [], tags: [], goals: [], subHabitCount: 0, today: '2026-12-24' }
const when = (dueDate: string, locale: string) => habitSentenceInputFromForm({ itemType: 'task', isGeneral: false, dueDate }, { ...context, locale }).when

describe('the date of a task in its sentence', () => {
  it('names the year only when it is another year', () => {
    expect(when('2028-03-31', 'pt-BR')).toBe('31 de março de 2028')
    expect(when('2028-03-31', 'en')).toBe('March 31, 2028')
    expect(when('2026-12-31', 'pt-BR')).toBe('31 de dezembro')
  })
})
