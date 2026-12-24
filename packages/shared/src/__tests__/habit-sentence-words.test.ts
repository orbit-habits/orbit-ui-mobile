import { expect, it } from 'vitest'
import { buildHabitSentence, type HabitSentencePiece } from '../utils/habit-sentence'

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
