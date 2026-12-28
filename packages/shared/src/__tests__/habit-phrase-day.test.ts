import { describe, expect, it } from 'vitest'
import { readHabitPhraseDate, readHabitWhenWords } from '../utils/habit-flow-details'
import { phraseSettlesTime } from '../utils/habit-flow'
import { readHabitPhrase } from '../utils/habit-phrase-parser'
import { getHabitPhraseTitle } from '../utils/habit-phrase-title'
import { buildOnboardingScheduleFromPhrase } from '../utils/onboarding'

// WHY: 2026-12-28 is a Monday, so the next Friday is 2027-01-01. https://github.com/orbit-habits/orbit-tickets/issues/3195
const REFERENCE = '2026-12-28'
const NEXT_FRIDAY = '2027-01-01'

type Locale = 'en' | 'pt-BR'
interface Expected {
  name: string
  repeat: { cadence: 'daily' | 'fixed' | 'monthly' | null; days?: string[]; monthDays?: number[] }
  date: string | null
  time: string | null
  timeStep?: boolean
  otherTimes?: string[]
}

function readNewItem(phrase: string, locale: Locale) {
  const read = readHabitPhrase(phrase, locale)
  const date = readHabitPhraseDate(phrase, read, { referenceDate: REFERENCE, locale, timeZone: 'America/Sao_Paulo' })
  return {
    name: getHabitPhraseTitle(phrase, locale, { cadence: true, dueTime: true, date: date?.span ?? null }),
    repeat: { cadence: read.cadence, days: read.days, monthDays: read.monthDays },
    date: date?.date ?? null,
    time: read.dueTime,
    timeStep: !phraseSettlesTime(read),
    otherTimes: read.otherTimes,
  }
}

const NO_REPEAT: Expected['repeat'] = { cadence: null, days: [], monthDays: [] }
const CASES: Array<[Locale, string, Expected]> = [
  ['pt-BR', 'todo dia 30 pagar conta', { name: 'pagar conta', repeat: { cadence: 'monthly', monthDays: [30] }, date: null, time: null }],
  ['pt-BR', 'dentista sexta às 15h', { name: 'dentista', repeat: NO_REPEAT, date: NEXT_FRIDAY, time: '15:00', timeStep: false }],
  ['en', 'dentist on Friday at 3', { name: 'dentist', repeat: NO_REPEAT, date: NEXT_FRIDAY, time: '03:00', timeStep: true }],
  ['pt-BR', 'última sexta do mês pagar conta', { name: 'última sexta do mês pagar conta', repeat: NO_REPEAT, date: null, time: null }],
  ['en', 'second monday of the month pay bill', { name: 'second monday of the month pay bill', repeat: NO_REPEAT, date: null, time: null }],
  ['pt-BR', 'segunda via do boleto', { name: 'segunda via do boleto', repeat: NO_REPEAT, date: null, time: null }],
  ['pt-BR', 'tomar remédio às 8h e às 20h', { name: 'tomar remédio', repeat: NO_REPEAT, date: null, time: '08:00', timeStep: true, otherTimes: ['20:00'] }],
  ['en', 'walk the dog at 7am and 7pm', { name: 'walk the dog', repeat: NO_REPEAT, date: null, time: '07:00', timeStep: true, otherTimes: ['19:00'] }],
  ['en', 'every 30th pay the bill', { name: 'pay the bill', repeat: { cadence: 'monthly', monthDays: [30] }, date: null, time: null }],
  ['pt-BR', 'pagar conta todo dia 5', { name: 'pagar conta', repeat: { cadence: 'monthly', monthDays: [5] }, date: null, time: null }],
  ['en', 'pay the bill every 5th', { name: 'pay the bill', repeat: { cadence: 'monthly', monthDays: [5] }, date: null, time: null }],
  ['pt-BR', 'todo dia 5 e 20 pagar as contas', { name: 'pagar as contas', repeat: { cadence: 'monthly', monthDays: [5, 20] }, date: null, time: null }],
  ['pt-BR', 'todo dia 30 minutos de leitura', { name: '30 minutos de leitura', repeat: { cadence: 'daily' }, date: null, time: null }],
  ['pt-BR', 'todo dia 2 copos de água', { name: '2 copos de água', repeat: { cadence: 'daily' }, date: null, time: null }],
  ['pt-BR', 'todo dia 10 páginas', { name: '10 páginas', repeat: { cadence: 'daily' }, date: null, time: null }],
  ['en', 'every day 30 minutes of reading', { name: '30 minutes of reading', repeat: { cadence: 'daily' }, date: null, time: null }],
  ['en', 'dentist on Friday at 3pm', { name: 'dentist', repeat: NO_REPEAT, date: NEXT_FRIDAY, time: '15:00', timeStep: false }],
  ['pt-BR', 'dentista toda sexta', { name: 'dentista', repeat: { cadence: 'fixed', days: ['Friday'] }, date: null, time: null }],
  ['pt-BR', 'dentista às sextas', { name: 'dentista', repeat: { cadence: 'fixed', days: ['Friday'] }, date: null, time: null }],
  ['pt-BR', 'dentista sextas', { name: 'dentista', repeat: { cadence: 'fixed', days: ['Friday'] }, date: null, time: null }],
  ['en', 'dentist every Friday', { name: 'dentist', repeat: { cadence: 'fixed', days: ['Friday'] }, date: null, time: null }],
  ['en', 'dentist Fridays', { name: 'dentist', repeat: { cadence: 'fixed', days: ['Friday'] }, date: null, time: null }],
  ['pt-BR', 'academia segunda e quarta', { name: 'academia', repeat: { cadence: 'fixed', days: ['Monday', 'Wednesday'] }, date: null, time: null }],
  ['en', 'gym monday and wednesday', { name: 'gym', repeat: { cadence: 'fixed', days: ['Monday', 'Wednesday'] }, date: null, time: null }],
  ['pt-BR', 'Limpar o quarto na sexta às 8', { name: 'Limpar o quarto', repeat: NO_REPEAT, date: NEXT_FRIDAY, time: '08:00', timeStep: false }],
  ['pt-BR', 'segunda opinião', { name: 'segunda opinião', repeat: NO_REPEAT, date: null, time: null }],
  ['pt-BR', 'quinta sinfonia', { name: 'quinta sinfonia', repeat: NO_REPEAT, date: null, time: null }],
  ['pt-BR', 'terça parte', { name: 'terça parte', repeat: NO_REPEAT, date: null, time: null }],
  ['pt-BR', 'sexta série', { name: 'sexta série', repeat: NO_REPEAT, date: null, time: null }],
  ['pt-BR', 'acordar às 5', { name: 'acordar', repeat: NO_REPEAT, date: null, time: '05:00', timeStep: true }],
  ['pt-BR', 'acordar às 5 da manhã', { name: 'acordar', repeat: NO_REPEAT, date: null, time: '05:00', timeStep: false }],
  ['pt-BR', 'ler das 19h às 21h', { name: 'ler', repeat: NO_REPEAT, date: null, time: '19:00', timeStep: false }],
  ['pt-BR', 'correr sexta sim, sexta não', { name: 'correr', repeat: { cadence: 'fixed', days: ['Friday'] }, date: null, time: null }],
  ['pt-BR', 'meditar todo dia menos domingo', { name: 'meditar', repeat: { cadence: 'fixed', days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] }, date: null, time: null }],
]

describe('the first phrase of a new item', () => {
  it.each(CASES)('%s "%s"', (locale, phrase, expected) => {
    const item = readNewItem(phrase, locale)
    expect(item.name).toBe(expected.name)
    expect(item.repeat).toMatchObject(expected.repeat)
    expect(item.date).toBe(expected.date)
    expect(item.time).toBe(expected.time)
    if (expected.timeStep !== undefined) expect(item.timeStep).toBe(expected.timeStep)
    expect(item.otherTimes).toEqual(expected.otherTimes ?? [])
  })

  it.each(['segunda via', 'segunda opinião', 'quinta sinfonia', 'terça parte', 'sexta série', 'todo dia 30 minutos de leitura', 'todo dia 2 copos de água', 'todo dia 10 páginas'])(
    'reads no repeat, date or hour from the name "%s"', (phrase) => {
      const read = readHabitPhrase(phrase, 'pt-BR')
      const name = phrase.replace(/^todo dia /u, '')
      expect(read.dueTime).toBeNull()
      expect(read.monthDays).toEqual([])
      expect(read.days).toEqual([])
      expect(readHabitPhraseDate(phrase, read, { referenceDate: REFERENCE, locale: 'pt-BR', timeZone: 'America/Sao_Paulo' })).toBeNull()
      expect(getHabitPhraseTitle(phrase, 'pt-BR', { cadence: true, dueTime: true })).toBe(name)
    },
  )

  it('keeps a lone weekday as a repeat in the first steps, which always make a habit', () => {
    expect(buildOnboardingScheduleFromPhrase('academia sexta', 'pt-BR')).toMatchObject({ frequencyUnit: 'Day', days: ['Friday'], isGeneral: false })
    expect(buildOnboardingScheduleFromPhrase('todo dia 30 pagar conta', 'pt-BR')).toMatchObject({ frequencyUnit: 'Month', monthDays: [30] })
  })

  it('keeps the answers of the When step: a lone weekday is the next date for a task and a repeat for a habit', () => {
    const context = { referenceDate: REFERENCE, locale: 'pt-BR', timeZone: 'America/Sao_Paulo', language: 'pt-BR' as const, allowPast: false }
    expect(readHabitWhenWords('sexta', { ...context, itemType: 'task' })).toEqual({ kind: 'date', date: NEXT_FRIDAY })
    expect(readHabitWhenWords('sexta', { ...context, itemType: 'habit' })).toMatchObject({ kind: 'repeat', read: { cadence: 'fixed', days: ['Friday'] } })
  })
})
