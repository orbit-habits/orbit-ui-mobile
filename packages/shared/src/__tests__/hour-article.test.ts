import { expect, it } from 'vitest'
import ptBR from '../i18n/pt-BR.json'
import { buildHabitSentence, habitSentenceInputFromForm } from '../utils/habit-sentence'
import { agreeHourArticle } from '../utils/hour-article'

it('says the hour and the set reminder as a Brazilian person does', () => {
  const portuguese = (key: string, values?: Record<string, unknown>) => {
    const text = key.split('.').reduce<unknown>((group, name) => (group as Record<string, unknown>)[name], ptBR) as string
    return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name]))
  }
  const say = (dueTime: string) => buildHabitSentence(habitSentenceInputFromForm(
    { title: 'Ler', itemType: 'task', isGeneral: false, dueDate: '2026-12-24', dueTime, reminderEnabled: true, scheduledReminders: [{}] },
    { translate: portuguese, locale: 'pt-BR', displayTime: (time) => time ?? '', today: null, reminderTimes: [], tags: [], goals: [], subHabitCount: 0 },
  ), portuguese).map((piece) => (piece.kind === 'text' ? piece.text : piece.text + piece.end)).join('')
  expect(say('1:00')).toBe('Quero ler no dia 24 de dezembro, à 1:00. Me avise em horário fixo.')
  expect(say('01:30')).toBe('Quero ler no dia 24 de dezembro, à 01:30. Me avise em horário fixo.')
  expect(say('13:00')).toBe('Quero ler no dia 24 de dezembro, às 13:00. Me avise em horário fixo.')
})

it('makes the article agree with one o\'clock only', () => {
  expect(['Próximo às 1:00', 'todo dia às 01:15', 'às 1:00 PM', 'às 11:00', 'às 21:00', 'às 10:00', 'at 1:00 AM'].map(agreeHourArticle))
    .toEqual(['Próximo à 1:00', 'todo dia à 01:15', 'à 1:00 PM', 'às 11:00', 'às 21:00', 'às 10:00', 'at 1:00 AM'])
})

it('says one hour in the singular at the start of a text too', () => {
  expect(agreeHourArticle('Às 01:00')).toBe('À 01:00')
  expect(agreeHourArticle('Às 02:00')).toBe('Às 02:00')
})
