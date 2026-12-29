import { describe, expect, it } from 'vitest'
import { describeHabitFlowSummary } from '../utils/habit-flow'
import { readHabitPhraseDate } from '../utils/habit-flow-details'
import { nextHabitPhraseYearDate, readHabitPhrase } from '../utils/habit-phrase-parser'
import { getHabitPhraseTitle } from '../utils/habit-phrase-title'
import { readHabitRecurrencePhrase } from '../utils/habit-recurrence-phrase'
import { buildOnboardingScheduleFromPhrase } from '../utils/onboarding'
import en from '../i18n/en.json'

// WHY: a repeat word before a day and a month names one date of each year, so "todo dia 30 de janeiro" is a yearly habit. https://github.com/orbit-habits/orbit-tickets/issues/3221
const REFERENCE = '2026-12-28'

type Locale = 'en' | 'pt-BR'

function readNewItem(phrase: string, locale: Locale) {
  const read = readHabitPhrase(phrase, locale)
  return {
    cadence: read.cadence,
    yearDay: read.yearDay ?? null,
    name: getHabitPhraseTitle(phrase, locale, { cadence: true, dueTime: true }),
    date: readHabitPhraseDate(phrase, read, { referenceDate: REFERENCE, locale, timeZone: 'America/Sao_Paulo' })?.date ?? null,
  }
}

describe('a yearly date in the phrase', () => {
  it.each<[string, Locale, string, { month: number; day: number }]>([
    ['todo dia 30 de janeiro pagar IPVA', 'pt-BR', 'pagar IPVA', { month: 1, day: 30 }],
    ['todo 25 de dezembro ligar pra vó', 'pt-BR', 'ligar pra vó', { month: 12, day: 25 }],
    ['pagar IPVA todo ano em 30 de janeiro', 'pt-BR', 'pagar IPVA', { month: 1, day: 30 }],
    ['pagar IPVA em 30 de janeiro de todo ano', 'pt-BR', 'pagar IPVA', { month: 1, day: 30 }],
    ['dia 7 de março todo ano revisar o carro', 'pt-BR', 'revisar o carro', { month: 3, day: 7 }],
    ['todo dia 30 de janeiro às 9h pagar IPVA', 'pt-BR', 'pagar IPVA', { month: 1, day: 30 }],
    ['todo dia 29 de fevereiro festa', 'pt-BR', 'festa', { month: 2, day: 29 }],
    ['every January 30 renew the car tax', 'en', 'renew the car tax', { month: 1, day: 30 }],
    ['every 30th of January renew the car tax', 'en', 'renew the car tax', { month: 1, day: 30 }],
    ['renew the car tax every year on January 30', 'en', 'renew the car tax', { month: 1, day: 30 }],
    ['renew the car tax on January 30 every year', 'en', 'renew the car tax', { month: 1, day: 30 }],
    ['annually on March 5 visit mom', 'en', 'visit mom', { month: 3, day: 5 }],
  ])('"%s" repeats once a year with the date out of the name', (phrase, locale, name, yearDay) => {
    expect(readNewItem(phrase, locale)).toEqual({ cadence: 'yearly', yearDay, name, date: null })
  })

  it.each<[string, Locale]>([
    ['todo dia 31 de fevereiro pagar', 'pt-BR'],
    ['todo dia 30 de janeiro e toda segunda pagar', 'pt-BR'],
    ['every February 30 pay', 'en'],
  ])('"%s" names no date that repeats, so the name keeps the words and When asks', (phrase, locale) => {
    expect(readNewItem(phrase, locale)).toMatchObject({ cadence: null, yearDay: null, name: phrase })
  })

  it.each<[string, Locale, ReturnType<typeof readNewItem>]>([
    ['pagar IPVA 30 de janeiro', 'pt-BR', { cadence: null, yearDay: null, name: 'pagar IPVA 30 de janeiro', date: '2027-01-30' }],
    ['pay tax January 30', 'en', { cadence: null, yearDay: null, name: 'pay tax January 30', date: '2027-01-30' }],
    ['todo dia 30 pagar conta', 'pt-BR', { cadence: 'monthly', yearDay: null, name: 'pagar conta', date: null }],
    ['todo dia 30 minutos de leitura', 'pt-BR', { cadence: 'daily', yearDay: null, name: '30 minutos de leitura', date: null }],
  ])('"%s" keeps its read with no repeat word before a day and a month', (phrase, locale, expected) => {
    expect(readNewItem(phrase, locale)).toEqual(expected)
  })

  it('starts on the next date of the day, today or later, and waits for a leap year for 29 February', () => {
    expect(nextHabitPhraseYearDate({ month: 1, day: 30 }, REFERENCE)).toBe('2027-01-30')
    expect(nextHabitPhraseYearDate({ month: 12, day: 28 }, REFERENCE)).toBe('2026-12-28')
    expect(nextHabitPhraseYearDate({ month: 12, day: 31 }, REFERENCE)).toBe('2026-12-31')
    expect(nextHabitPhraseYearDate({ month: 2, day: 29 }, REFERENCE)).toBe('2028-02-29')
  })

  it('repeats once a year in the first steps, from the next such date of the account', () => {
    expect(buildOnboardingScheduleFromPhrase('every January 30 renew the car tax', 'en', REFERENCE)).toMatchObject({ frequencyUnit: 'Year', frequencyQuantity: 1, days: [], dueDate: '2027-01-30', isGeneral: false })
    expect(buildOnboardingScheduleFromPhrase('todo dia 30 de janeiro pagar IPVA', 'pt-BR', '2027-01-30')).toMatchObject({ frequencyUnit: 'Year', dueDate: '2027-01-30' })
    expect(buildOnboardingScheduleFromPhrase('todo dia 31 de fevereiro pagar IPVA', 'pt-BR', REFERENCE)).toMatchObject({ frequencyUnit: null, isGeneral: true })
    expect(buildOnboardingScheduleFromPhrase('todo dia 31 de fevereiro pagar IPVA', 'pt-BR', REFERENCE).dueDate).toBeUndefined()
  })

  it('is no repeat for the recurrence words of a chat reply', () => {
    expect(readHabitRecurrencePhrase('todo dia 30 de janeiro')).toBeNull()
  })

  it('names its date in the When row of the summary', () => {
    const translate = (key: string, values?: Record<string, string | number>) => {
      const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], en) as string
      return text.replace('{date}', String(values?.date ?? ''))
    }
    const summary = describeHabitFlowSummary(
      { itemType: 'habit', frequencyUnit: 'Year', frequencyQuantity: 1, dueDate: '2027-01-30', isGeneral: false },
      { translate, locale: 'en', displayTime: (time) => time ?? '' },
    )
    expect(summary.when).toBe('every year on January 30')
  })
})
