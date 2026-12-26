import { expect, it } from 'vitest'
import { buildHabitSentence, habitSentenceInputFromForm, habitSentenceStep, type HabitSentencePiece } from '../utils/habit-sentence'

const words: Record<string, string> = { 'habits.sentence.want': 'I want to {word}', 'habits.sentence.every': '{word}' }
const translate = (key: string, values?: Record<string, unknown>) => words[key]?.replace('{word}', String(values?.word)) ?? key
const read = (pieces: HabitSentencePiece[]) => pieces.map((piece) => (piece.kind === 'text' ? piece.text : piece.text + piece.end)).join('')

it('ends the sentence with the full stop right after its last word, and names no empty piece', () => {
  const input = { title: 'Drink water', itemType: 'habit', isGeneral: false, isBadHabit: false, when: 'every day', whenIsDate: false, time: '', reminders: '', description: '', checklistCount: 0, subHabitCount: 0, tags: '', tagCount: 0, goals: '', goalCount: 0, endDate: '', endTime: '', slipAlert: false, upTo: 'all' } as Parameters<typeof buildHabitSentence>[0]
  const sentence = buildHabitSentence(input, translate)

  expect(read(sentence)).toBe('I want to drink water every day.')
  expect(sentence.some((piece) => piece.kind === 'word' && piece.end === '.')).toBe(true)
})

it('says "stop" after a title that starts with an -ing verb, and "avoid:" after any other title', () => {
  const say = (title: string) => {
    const input = { title, itemType: 'habit', isGeneral: false, isBadHabit: true, when: '', whenIsDate: false, time: '', reminders: '', description: '', checklistCount: 0, subHabitCount: 0, tags: '', tagCount: 0, goals: '', goalCount: 0, endDate: '', endTime: '', slipAlert: false, upTo: 'what' } as Parameters<typeof buildHabitSentence>[0]
    const forms: Record<string, string> = { gerund: 'I want to stop {word}', other: 'I want to avoid: {word}' }
    return read(buildHabitSentence(input, (key, values) => (key === 'habits.sentence.wantStop' ? forms[String(values?.form)]!.replace('{word}', String(values?.word)) : key)))
  }
  expect(say('Eating sweets')).toBe('I want to stop eating sweets.')
  expect(say('Go for a run')).toBe('I want to avoid: go for a run.')
  expect(say('Ring')).toBe('I want to avoid: ring.')
})

it.each([['TV off', 'TV off'], ['HIIT', 'HIIT'], ['YouTube less', 'YouTube less'], ['X-ray', 'x-ray'], ['Read TV news', 'read TV news'], ['Água', 'água']])('writes the title "%s" as "%s"', (title, written) => {
  const input = { title, itemType: 'habit', isGeneral: false, isBadHabit: false, when: '', whenIsDate: false, time: '', reminders: '', upTo: 'what' } as unknown as Parameters<typeof buildHabitSentence>[0]
  expect(read(buildHabitSentence(input, translate))).toBe(`I want to ${written}.`)
})

const context = { translate: (key: string) => key, locale: 'en', today: '2026-12-24', displayTime: (time: string | null | undefined) => time ?? '', reminderTimes: [0], tags: [], goals: [], subHabitCount: 0 }
const untimed = { title: 'Stretch', itemType: 'habit' as const, isGeneral: false, dueDate: '2026-11-13', reminderEnabled: true }
const names = (values: Parameters<typeof habitSentenceInputFromForm>[0]) => buildHabitSentence(habitSentenceInputFromForm(values, context), (key, args) => (key === 'habits.sentence.remind' ? `remind ${String(args?.word)}` : key)).filter((piece) => piece.kind === 'word' && piece.id === 'remind').map((piece) => piece.text)

it('names a repeat or a clock reminder of an item with no hour, and never an offset without an hour', () => {
  expect(names({ ...untimed, repeatReminder: { intervalMinutes: 30 } })).toEqual(['habits.flow.reminderkind.repeat'])
  expect(names({ ...untimed, scheduledReminders: [{ when: 'same_day', time: '09:00' }] })).toEqual(['habits.flow.reminderkind.scheduled'])
  expect(names({ ...untimed, isGeneral: true, dueDate: '', repeatReminder: { intervalMinutes: 30 } })).toEqual(['habits.flow.reminderkind.repeat'])
  expect(names(untimed)).toEqual([])
})

it('opens the reminder kinds from the reminder word when an offset cannot hold the reminder', () => {
  const item = { itemType: 'habit' as const, isGeneral: false }
  expect(habitSentenceStep('remind', { ...item, dueTime: '18:00' })).toBe('reminder')
  expect(habitSentenceStep('remind', { ...item, dueTime: '' })).toBe('reminderKind')
  expect(habitSentenceStep('remind', { ...item, dueTime: '18:00', repeatReminder: { intervalMinutes: 30 } })).toBe('reminderKind')
  expect(habitSentenceStep('remind', { ...item, dueTime: '18:00', scheduledReminders: [{}] })).toBe('reminderKind')
})

it('keeps each reminder whole on its line, so a list of reminders breaks only between them', () => {
  const translate = (key: string, values?: Record<string, string | number>) => (values ? `${values.count ?? values.n ?? ''} minutes before` : 'at the time')
  const { reminders } = habitSentenceInputFromForm({ ...untimed, dueTime: '18:00' } as Parameters<typeof habitSentenceInputFromForm>[0], { ...context, translate, reminderTimes: [0, 15] } as Parameters<typeof habitSentenceInputFromForm>[1])
  expect(reminders.split(' ')).toHaveLength(3)
  expect(reminders.split(' ')[1]).toBe('and')
})
