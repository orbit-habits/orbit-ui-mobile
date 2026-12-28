import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildOnboardingScheduleFromPhrase } from '../utils/onboarding'
import { getHabitPhraseTitle } from '../utils/habit-phrase-title'
import { readHabitRecurrencePhrase } from '../utils/habit-recurrence-phrase'
import { readDateWeekday } from '../utils/date-phrase-parser'
import { isWeeklyRecurrencePhrase, readHabitPhrase as parseHabitPhrase, readTypedHabitPhrase, segmentHabitPhrase } from '../utils/habit-phrase-parser'

function readHabitPhrase(...[input, locale, options]: Parameters<typeof parseHabitPhrase>) {
  const read = parseHabitPhrase(input, locale, options)
  let cursor = 0
  for (const token of read.consumed) {
    expect(token.start).toBeGreaterThanOrEqual(cursor)
    expect(token.end).toBeGreaterThan(token.start)
    expect(token.end).toBeLessThanOrEqual(input.length)
    cursor = token.end
  }
  expect(segmentHabitPhrase(input, read.consumed).map((segment) => segment.text).join('')).toBe(input)
  return read
}

interface PhraseCase {
  input: string
  locale: 'en' | 'pt-BR'
  cadence: 'daily' | 'fixed' | 'flexible' | null
  quantity?: number
  days?: string[]
  interval?: number
  time?: string
}

const cases: PhraseCase[] = [
  { input: 'Correr 12 vezes na semana', locale: 'pt-BR', cadence: 'flexible', quantity: 12 },
  { input: 'Correr 3 vezes na semana', locale: 'pt-BR', cadence: 'flexible', quantity: 3 },
  { input: 'correr 3 VEZES POR SEMANA', locale: 'pt-BR', cadence: 'flexible', quantity: 3 },
  { input: 'Ler 1 vez por semana', locale: 'pt-BR', cadence: 'flexible', quantity: 1 },
  { input: 'Caminhar uma vez por semana', locale: 'pt-BR', cadence: 'flexible', quantity: 1 },
  { input: 'Beber agua duas vezes na semana', locale: 'pt-BR', cadence: 'flexible', quantity: 2 },
  { input: 'Alongar 20x semana', locale: 'pt-BR', cadence: 'flexible', quantity: 20 },
  { input: 'Ler terca e quinta as 8h30', locale: 'pt-BR', cadence: 'fixed', days: ['Tuesday', 'Thursday'], time: '08:30' },
  { input: 'Correr térça e quínta', locale: 'pt-BR', cadence: 'fixed', days: ['Tuesday', 'Thursday'] },
  { input: 'LER SEGUNDA-FEIRA', locale: 'pt-BR', cadence: null },
  { input: 'Meditar no domingo', locale: 'pt-BR', cadence: null },
  { input: 'Correr sabado e domingo', locale: 'pt-BR', cadence: 'fixed', days: ['Saturday', 'Sunday'] },
  { input: 'Meditar todos os dias às 7', locale: 'pt-BR', cadence: 'daily', time: '07:00' },
  { input: 'alongar diariamente 21:15', locale: 'pt-BR', cadence: 'daily', time: '21:15' },
  { input: 'terça, quarta e quinta a cada 2 semanas', locale: 'pt-BR', cadence: 'fixed', days: ['Tuesday', 'Wednesday', 'Thursday'], interval: 2 },
  { input: '3 vezes por semana a cada 3 semanas', locale: 'pt-BR', cadence: 'flexible', quantity: 3, interval: 3 },
  { input: 'Run 12 times a week', locale: 'en', cadence: 'flexible', quantity: 12 },
  { input: 'RUN 3 TIMES A WEEK', locale: 'en', cadence: 'flexible', quantity: 3 },
  { input: 'Read once a week', locale: 'en', cadence: 'flexible', quantity: 1 },
  { input: 'Stretch twice per week', locale: 'en', cadence: 'flexible', quantity: 2 },
  { input: 'Journal 15x a week', locale: 'en', cadence: 'flexible', quantity: 15 },
  { input: 'Read tuesdays and thursdays at 8:30', locale: 'en', cadence: 'fixed', days: ['Tuesday', 'Thursday'], time: '08:30' },
  { input: 'walk sat and sun at 7pm', locale: 'en', cadence: 'fixed', days: ['Saturday', 'Sunday'], time: '19:00' },
  { input: 'Meditate every day at 7', locale: 'en', cadence: 'daily', time: '07:00' },
  { input: 'tuesday wednesday thursday every 2 weeks', locale: 'en', cadence: 'fixed', days: ['Tuesday', 'Wednesday', 'Thursday'], interval: 2 },
  { input: '3 times a week every 3 weeks', locale: 'en', cadence: 'flexible', quantity: 3, interval: 3 },
  { input: 'Beber água quando der', locale: 'pt-BR', cadence: null },
  { input: 'Drink coffee without sugar every Monday at 8', locale: 'en', cadence: 'fixed', days: ['Monday'], time: '08:00' },
  { input: 'Ler sem celular na segunda às 8', locale: 'pt-BR', cadence: null, time: '08:00' },
  { input: 'Do not smoke on Monday at 8', locale: 'en', cadence: null, time: '08:00' },
  { input: 'Não fumar na segunda às 8', locale: 'pt-BR', cadence: null, time: '08:00' },
  { input: 'Ler sem celular toda segunda às 8', locale: 'pt-BR', cadence: 'fixed', days: ['Monday'], time: '08:00' },
  { input: 'Do not smoke on Mondays at 8', locale: 'en', cadence: 'fixed', days: ['Monday'], time: '08:00' },
]

it('preserves complete reads from the existing corpus across normalized variants', () => {
  const reads = cases.flatMap(({ input, locale }) => [
    input, input.toUpperCase(), input.toLowerCase(), input.normalize('NFD'),
    input.normalize('NFD').replace(/\p{M}/gu, ''), input.replaceAll(' ', '\t  '),
    `  ${input}  `, `🧘 ${input}`,
  ].map((variant) => ({ input: variant, locale, read: readHabitPhrase(variant, locale) })))
  expect(reads).toHaveLength(264)
  expect(createHash('sha256').update(JSON.stringify(reads)).digest('hex')).toMatchInlineSnapshot(`"d3a124977ff361e7c813bf0ff50fd614ed476c5453b633300c88668858fb850e"`)
})

it.each([
  ['Escolher aneis corretos', 'pt-BR'],
  ['Get ready for the run', 'en'],
  ['Ler todos os dias exceto segunda', 'pt-BR'],
  ['Run except Monday', 'en'],
  ['Read next Monday', 'en'],
] as const)('reads scheduling without guessing an emoji for %s', (phrase, locale) => {
  expect(readHabitPhrase(phrase, locale)).not.toHaveProperty('emoji')
})

describe('recurrence-only wording', () => {
  it.each(['toda semana', 'todas as semanas', 'semanalmente', 'every week', 'weekly'])('recognizes %s with safe casing, whitespace and punctuation', (phrase) => {
    for (const value of [phrase, `  ${phrase.toUpperCase().replaceAll(' ', '\t  ')}.  `, `! ${phrase} ?`]) {
      expect(isWeeklyRecurrencePhrase(value)).toBe(true)
      for (const locale of ['en', 'pt-BR'] as const) {
        const read = readHabitPhrase(value, locale)
        expect(read).toMatchObject({ cadence: null, dueTime: null, consumed: [] })
        expect(segmentHabitPhrase(value, read.consumed)).toEqual([{ text: value, consumed: false }])
      }
    }
  })

  it.each(['', 'week', 'biweekly', 'every 2 weeks', '3 times a week', 'every week tomorrow', 'tomorrow every week', 'toda semana segunda', 'toda semana às 8', 'weekly report', 'Read weekly', 'todas semanas', 'weekly\u200b', 'weekly '.repeat(1000)])('leaves unsupported or mixed wording unchanged: %s', (phrase) => {
    expect(isWeeklyRecurrencePhrase(phrase)).toBe(false)
  })
})

describe('readHabitPhrase', () => {
  it.each([
    { locale: 'en', invalid: 'at 1.5pm', valid: 'at 1pm', dueTime: '13:00' },
    { locale: 'en', invalid: 'at 13:30.5', valid: 'at 13:30', dueTime: '13:30' },
    { locale: 'en', invalid: '1.5pm', valid: '1pm', dueTime: '13:00' },
    { locale: 'en', invalid: '1.5:30', valid: '5:30', dueTime: '05:30' },
    { locale: 'en', invalid: '13:30.5', valid: '13:30', dueTime: '13:30' },
    { locale: 'en', invalid: '1.5h', valid: '5h', dueTime: '05:00' },
    { locale: 'en', invalid: '13h.5', valid: '13h', dueTime: '13:00' },
    { locale: 'en', invalid: '1pm.5', valid: '1pm', dueTime: '13:00' },
    { locale: 'pt-BR', invalid: 'às 1,5h', valid: 'às 13h', dueTime: '13:00' },
    { locale: 'pt-BR', invalid: 'às 13:30,5', valid: 'às 13:30', dueTime: '13:30' },
    { locale: 'pt-BR', invalid: '1,5h', valid: '5h', dueTime: '05:00' },
    { locale: 'pt-BR', invalid: '1,5:30', valid: '5:30', dueTime: '05:30' },
    { locale: 'pt-BR', invalid: '13:30,5', valid: '13:30', dueTime: '13:30' },
    { locale: 'pt-BR', invalid: '13h,5', valid: '13h', dueTime: '13:00' },
  ] as const)('keeps decimal clock $invalid unresolved and valid clock $valid intact', ({ locale, invalid, valid, dueTime }) => {
    for (const punctuation of ['', '.', ',']) {
      const input = `${valid}${punctuation}`
      const read = readHabitPhrase(input, locale)
      expect(read.dueTime).toBe(dueTime)
      expect(read.consumed).toEqual([{ start: 0, end: valid.length, kind: 'time' }])
    }
    for (const decimal of ['1.5 km', '1,5 km']) {
      expect(readHabitPhrase(decimal, locale)).toMatchObject({ dueTime: null, consumed: [] })
    }
    const read = readHabitPhrase(invalid, locale)
    expect(read).toMatchObject({ dueTime: null, consumed: [] })
    expect(segmentHabitPhrase(invalid, read.consumed)).toEqual([{ text: invalid, consumed: false }])
  })

  it.each([
    ['Read every day at 8h30', '08:30'],
    ['Read every day 08h30', '08:30'],
    ['Read every day at 8h', '08:00'],
    ['Read every day 21h', '21:00'],
  ])('consumes English h-clock forms: %s', (input, dueTime) => {
    for (const variant of [input.toUpperCase(), input.toLowerCase()]) {
      const read = readHabitPhrase(variant, 'en')
      expect(read).toMatchObject({ cadence: 'daily', dueTime })
      expect(read.consumed.filter((token) => token.kind === 'time')).toHaveLength(1)
    }
  })

  it.each([9, 12, 99, 999])('accepts a positive weekly count of %s in both locales', (quantity) => {
    expect(readHabitPhrase(`Run ${quantity} times a week`, 'en').frequencyQuantity).toBe(quantity)
    expect(readHabitPhrase(`Correr ${quantity} vezes na semana`, 'pt-BR').frequencyQuantity).toBe(quantity)
  })

  it.each(cases)('reads case and accent variants of $input', ({ input, locale, cadence, quantity, days, interval, time }) => {
    for (const variant of [input.toUpperCase(), input.toLowerCase(), input.normalize('NFD'), input.normalize('NFD').replace(/\p{M}/gu, '')]) {
      expect(readHabitPhrase(variant, locale)).toMatchObject({ cadence, frequencyQuantity: quantity ?? null, days: days ?? [], intervalWeeks: interval ?? null, dueTime: time ?? null })
    }
  })

  it.each(['Run 0 times a week', 'Run 000 times a week'])('leaves nonpositive counts unresolved: %s', (input) => {
    expect(readHabitPhrase(input, 'en')).toMatchObject({ cadence: null, frequencyQuantity: null, consumed: [] })
  })

  it.each([
    ['toda sexta às 3 da tarde', 'pt-BR', 'toda sexta às 3 da tarde'],
    ['academia toda sexta às 8 da noite', 'pt-BR', 'academia toda sexta às 8 da noite'],
    ['gym every friday at 3 in the afternoon', 'en', 'every friday at 3 in the afternoon'],
    ['Read every day at 9 in the morning', 'en', 'every day at 9 in the morning'],
    ['Academia toda sexta às 15h da tarde', 'pt-BR', 'toda sexta às 15h da tarde'],
  ] as const)('keeps the part of the day inside the time token: %s', (input, locale, consumedText) => {
    const consumed = readHabitPhrase(input, locale).consumed
    const time = consumed.find((token) => token.kind === 'time')!
    expect(input.slice(time.start, time.end)).toBe(consumedText.slice(consumedText.search(/(?:às|at) \d/u)))
  })

  it.each([
    ['at 15 in the morning', 'en'],
    ['at 0 in the afternoon', 'en'],
    ['at 00:30 in the evening', 'en'],
    ['at 15pm', 'en'],
    ['às 15h da manhã', 'pt-BR'],
    ['às 15:00 da madrugada', 'pt-BR'],
    ['às 0h da tarde', 'pt-BR'],
  ] as const)('leaves an hour that disagrees with the part of the day unresolved: %s', (input, locale) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ dueTime: null, consumed: [] })
  })

  it.each([
    ['às 15h da tarde', 'pt-BR', '15:00'],
    ['15h da tarde', 'pt-BR', '15:00'],
    ['às 20h da noite', 'pt-BR', '20:00'],
    ['às 21h30 da noite', 'pt-BR', '21:30'],
    ['às 15:00 da tarde', 'pt-BR', '15:00'],
    ['15:00 da tarde', 'pt-BR', '15:00'],
    ['às 0h30 da madrugada', 'pt-BR', '00:30'],
    ['às 0h30 da manhã', 'pt-BR', '00:30'],
    ['às 0h da noite', 'pt-BR', '00:00'],
    ['at 13 in the afternoon', 'en', '13:00'],
    ['at 15:00 in the afternoon', 'en', '15:00'],
    ['15:00 in the afternoon', 'en', '15:00'],
    ['at 19h in the evening', 'en', '19:00'],
    ['at 22:00 at night', 'en', '22:00'],
    ['at 0 in the morning', 'en', '00:00'],
    ['at 00:00 at night', 'en', '00:00'],
  ] as const)('keeps a 24-hour hour that agrees with the part of the day: %s', (input, locale, dueTime) => {
    const read = readHabitPhrase(input, locale)
    expect(read.dueTime).toBe(dueTime)
    expect(read.consumed).toEqual([{ start: 0, end: input.length, kind: 'time' }])
  })

  it.each([
    ['Almoço todo dia ao meio-dia e meia', 'ao meio-dia e meia'],
    ['Almoço todo dia meio-dia e meia', 'meio-dia e meia'],
    ['Almoço todo dia ao meio-dia e meio', 'ao meio-dia e meio'],
  ])('reads half past noon inside the time token: %s', (input, timeText) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read).toMatchObject({ cadence: 'daily', dueTime: '12:30' })
    const time = read.consumed.find((token) => token.kind === 'time')!
    expect(input.slice(time.start, time.end)).toBe(timeText)
  })

  it.each([
    ['ao meio-dia e quinze', 'pt-BR'],
    ['ao meio-dia e 15', 'pt-BR'],
    ['ao meio-dia e um quarto', 'pt-BR'],
    ['ao meio-dia menos quinze', 'pt-BR'],
    ['ao meio-dia menos meia hora', 'pt-BR'],
    ['quinze para o meio-dia', 'pt-BR'],
    ['dez pro meio-dia', 'pt-BR'],
    ['meia hora antes do meio-dia', 'pt-BR'],
    ['20 minutos depois do meio-dia', 'pt-BR'],
    ['at half past noon', 'en'],
    ['at quarter to noon', 'en'],
    ['10 minutes before noon', 'en'],
    ['an hour after noon', 'en'],
    ['at half-past noon', 'en'],
    ['fifteen past noon', 'en'],
    ['ten till noon', 'en'],
    ['5 mins until noon', 'en'],
  ] as const)('does not save noon for a time that is an offset from noon: %s', (input, locale) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ dueTime: null, consumed: [] })
  })

  it.each([
    ['dez para ao meio-dia', 'pt-BR'],
    ['quinze para as meio-dia', 'pt-BR'],
    ['meia hora antes ao meio-dia', 'pt-BR'],
  ] as const)('does not save noon for an offset before a noon word with an article: %s', (input, locale) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ dueTime: null, consumed: [] })
  })

  it.each([
    ['Ler todo dia ao meio-dia e meia-noite', 'pt-BR'],
    ['Ler todo dia ao meio-dia menos domingo', 'pt-BR'],
    ['Ler todo dia para o meio-dia', 'pt-BR'],
    ['Treinar rapidez para o meio-dia', 'pt-BR'],
    ['Walk to noon mass every day', 'en'],
  ] as const)('keeps plain noon when the next words are not an offset: %s', (input, locale) => {
    expect(readHabitPhrase(input, locale).dueTime).toBe('12:00')
  })

  it.each([
    { input: 'toda sexta às 3 da tarde', locale: 'pt-BR', cadence: 'fixed', days: ['Friday'], time: '15:00' },
    { input: 'toda sexta às 8 da noite', locale: 'pt-BR', cadence: 'fixed', days: ['Friday'], time: '20:00' },
    { input: 'academia toda sexta às 3 da tarde', locale: 'pt-BR', cadence: 'fixed', days: ['Friday'], time: '15:00' },
    { input: 'gym every friday at 3 in the afternoon', locale: 'en', cadence: 'fixed', days: ['Friday'], time: '15:00' },
    { input: 'Meditar todo dia às 9 da manhã', locale: 'pt-BR', cadence: 'daily', days: [], time: '09:00' },
    { input: 'Meditar todo dia às 5 da madrugada', locale: 'pt-BR', cadence: 'daily', days: [], time: '05:00' },
    { input: 'Ler todo dia às 9h30 da noite', locale: 'pt-BR', cadence: 'daily', days: [], time: '21:30' },
    { input: 'Ler todo dia às 12 da noite', locale: 'pt-BR', cadence: 'daily', days: [], time: '00:00' },
    { input: 'Ler todo dia ao meio-dia', locale: 'pt-BR', cadence: 'daily', days: [], time: '12:00' },
    { input: 'Ler todo dia às 15h', locale: 'pt-BR', cadence: 'daily', days: [], time: '15:00' },
    { input: 'Meditate every day at 9 in the morning', locale: 'en', cadence: 'daily', days: [], time: '09:00' },
    { input: 'Read every day at 7 in the evening', locale: 'en', cadence: 'daily', days: [], time: '19:00' },
    { input: 'Read every day at 10 at night', locale: 'en', cadence: 'daily', days: [], time: '22:00' },
    { input: 'Read every day at 8:30 in the evening', locale: 'en', cadence: 'daily', days: [], time: '20:30' },
    { input: 'Read every day at noon', locale: 'en', cadence: 'daily', days: [], time: '12:00' },
    { input: 'Read every day at 3 pm', locale: 'en', cadence: 'daily', days: [], time: '15:00' },
  ] as const)('reads the part of the day after the hour: $input', ({ input, locale, cadence, days, time }) => {
    for (const variant of [input, input.toUpperCase(), input.normalize('NFD').replace(/\p{M}/gu, '')]) {
      expect(readHabitPhrase(variant, locale)).toMatchObject({ cadence, days, dueTime: time })
    }
  })

  it.each([
    ['Ler às 6 da manhãzinha', 'pt-BR', '06:00', 'Ler da manhãzinha'],
    ['Caminhar todo dia às 5 da tardezinha', 'pt-BR', '05:00', 'Caminhar da tardezinha'],
    ['Ler todo dia às 8 da noitezinha', 'pt-BR', '08:00', 'Ler da noitezinha'],
    ['Ler 7:30 da madrugadinha', 'pt-BR', '07:30', 'Ler da madrugadinha'],
    ['Ler 7h da manhãs', 'pt-BR', '07:00', 'Ler da manhãs'],
  ] as const)('keeps a longer word after the hour out of the time token: %s', (input, locale, dueTime, title) => {
    expect(readHabitPhrase(input, locale).dueTime).toBe(dueTime)
    expect(getHabitPhraseTitle(input, locale)).toBe(title)
  })

  it.each([
    ['Remédio do meio-dia às 12h30', 'pt-BR', '12:30'],
    ['Remédio do meio-dia 12:30', 'pt-BR', '12:30'],
    ['Caminhar depois do meio-dia às 14h', 'pt-BR', '14:00'],
    ['Noon meds at 12:30', 'en', '12:30'],
    ['Walk after noon at 2pm', 'en', '14:00'],
    ['Ler todo dia ao meio-dia e 18h', 'pt-BR', '18:00'],
  ] as const)('reads an explicit clock time before a noon word: %s', (input, locale, dueTime) => {
    expect(readHabitPhrase(input, locale).dueTime).toBe(dueTime)
  })

  it.each([
    ['Remédio do meio-dia às 12h30', 'pt-BR', 'Remédio do meio-dia'],
    ['Noon meds at 12:30', 'en', 'Noon meds'],
  ] as const)('keeps the noon word in the title when a clock time exists: %s', (input, locale, title) => {
    expect(getHabitPhraseTitle(input, locale)).toBe(title)
  })

  it.each(['at 8:99', 'at 8:3', 'at 13pm', 'at 0am', 'at 7:30:20'])('does not consume part of an invalid clock: %s', (input) => {
    expect(readHabitPhrase(input, 'en')).toMatchObject({ dueTime: null, consumed: [] })
  })

  it.each(['às 8:99', 'às 8:3', 'às 8h99', '21:15:30'])('does not consume part of an invalid Portuguese clock: %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR')).toMatchObject({ dueTime: null, consumed: [] })
  })

  it.each(['segundas-feiras', 'terças-feiras', 'quartas-feiras', 'quintas-feiras', 'sextas-feiras'])('consumes the entire plural weekday: %s', (input) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.cadence).toBe('fixed')
    expect(segmentHabitPhrase(input, read.consumed)).toEqual([{ text: input, consumed: true }])
  })

  it('includes trailing decomposed accents in highlighted spans', () => {
    const input = 'LER SEGUNDA-FEIRÁ'.normalize('NFD')
    const segments = segmentHabitPhrase(input, readHabitPhrase(input, 'pt-BR', { loneWeekdayRepeats: true }).consumed)
    expect(segments).toEqual([{ text: 'LER ', consumed: false }, { text: 'SEGUNDA-FEIRÁ'.normalize('NFD'), consumed: true }])
  })

  it.each(cases)('reads $input', ({ input, locale, cadence, quantity, days, interval, time }) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({
      cadence,
      frequencyQuantity: quantity ?? null,
      days: days ?? [],
      intervalWeeks: interval ?? null,
      dueTime: time ?? null,
    })
  })

  it('gives weekdays precedence and leaves the count unconsumed', () => {
    const input = 'Correr terça e quinta 3 vezes na semana'
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read).toMatchObject({ cadence: 'fixed', days: ['Tuesday', 'Thursday'], frequencyQuantity: null })
    expect(read.consumed.map((token) => token.kind)).toEqual(['weekday', 'weekday'])
    expect(segmentHabitPhrase(input, read.consumed).filter((segment) => !segment.consumed).map((segment) => segment.text).join('')).toContain('3 vezes na semana')
  })

  it('does not mistake the Portuguese verb ter for Tuesday', () => {
    expect(readHabitPhrase('Ter foco 3 vezes por semana', 'pt-BR')).toMatchObject({
      cadence: 'flexible',
      days: [],
      frequencyQuantity: 3,
    })
  })

  it('keeps original indices after accent removal and whitespace collapse', () => {
    const input = '  TERÇA,   QUINTA às 8h30  '
    const segments = segmentHabitPhrase(input, readHabitPhrase(input, 'pt-BR').consumed)
    expect(segments.map((segment) => segment.text).join('')).toBe(input)
    expect(segments.filter((segment) => segment.consumed).map((segment) => segment.text)).toEqual(['TERÇA', 'QUINTA', 'às 8h30'])
  })

  it('keeps UTF-16 token offsets exact after a supplementary character', () => {
    const input = '🏃 Run Monday at 8'
    const read = readHabitPhrase(input, 'en', { loneWeekdayRepeats: true })
    expect(read.consumed).toEqual([
      { start: 7, end: 13, kind: 'weekday' },
      { start: 14, end: 18, kind: 'time' },
    ])
    expect(read.consumed.every((token) => Number.isFinite(token.start) && Number.isFinite(token.end))).toBe(true)
    const segments = segmentHabitPhrase(input, read.consumed)
    expect(segments.map((segment) => segment.text).join('')).toBe(input)
    expect(segments.filter((segment) => segment.consumed).map((segment) => segment.text)).toEqual(['Monday', 'at 8'])
  })

  it('does not treat a weekly count as a clock time', () => {
    expect(readHabitPhrase('Run 3 times a week', 'en').dueTime).toBeNull()
  })

  it('does not claim a cadence from an activity name alone', () => {
    expect(readHabitPhrase('Correr', 'pt-BR')).toMatchObject({
      cadence: null,
      days: [],
      frequencyQuantity: null,
      intervalWeeks: null,
      dueTime: null,
      consumed: [],
    })
  })

  it('leaves invalid clock times unresolved', () => {
    expect(readHabitPhrase('Drink water at 27:80', 'en')).toMatchObject({ cadence: null, dueTime: null, consumed: [] })
  })

  it('leaves a repeat interval above the API maximum unconsumed', () => {
    const input = 'Run Tuesday every 53 weeks'
    const read = readHabitPhrase(input, 'en')
    expect(read).toMatchObject({ cadence: 'fixed', intervalWeeks: null })
    expect(segmentHabitPhrase(input, read.consumed).filter((segment) => !segment.consumed).map((segment) => segment.text).join('')).toContain('every 53 weeks')
  })
})

const everyDay = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

describe('weekday negation', () => {
  it.each([
    ['en', 'Read every day except for Sunday'],
    ['en', 'Read not this Sunday'],
    ['en', 'Read but not next Saturday'],
    ['pt-BR', 'Ler todo dia exceto no próximo domingo'],
    ['pt-BR', 'Ler não no próximo domingo'],
    ['pt-BR', 'Ler menos neste sábado'],
  ] as const)('leaves qualified weekday negation unresolved across consumers: %s %s', (locale, input) => {
    const read = readHabitPhrase(input, locale)
    expect(read).toMatchObject({ cadence: null, days: [], intervalWeeks: null, consumed: [] })
    expect(segmentHabitPhrase(input, read.consumed)).toEqual([{ text: input, consumed: false }])
    expect(buildOnboardingScheduleFromPhrase(input, locale)).toMatchObject({ days: [], frequencyUnit: null, isGeneral: true })
    expect(readTypedHabitPhrase(input, locale, 'habit', false)).toMatchObject({ cadence: null, days: [], consumed: [] })
    expect(getHabitPhraseTitle(input, locale)).toBe(input)
    expect(readHabitRecurrencePhrase(input)).toBeNull()
    expect(readDateWeekday(input)).toBeNull()
  })

  it.each([
    { locale: 'en', activity: 'Read', negations: ['except', 'except for', 'but not', 'not', 'never', 'excluding', 'without', "don't", 'cannot'], weekdays: ['for Sunday', 'this Sunday', 'next Sunday', 'on this Sunday', 'on the next Sunday', 'in the coming Sundays', 'on the following Tuesdays'], clock: 'at 8' },
    { locale: 'pt-BR', activity: 'Ler', negations: ['menos', 'exceto', 'sem ser', 'não', 'nunca', 'tirando', 'salvo', 'sem'], weekdays: ['o próximo domingo', 'no próximo domingo', 'neste domingo', 'nesse domingo', 'em um próximo domingo', 'nas próximas terças-feiras'], clock: 'às 8' },
  ] as const)('retains qualified negated weekdays and an independent clock in $locale', ({ locale, activity, negations, weekdays, clock }) => {
    for (const negation of negations) {
      for (const weekday of weekdays) {
        const phrase = `${activity} ${negation} ${weekday} ${clock}`
        for (const input of [phrase, phrase.toUpperCase(), phrase.normalize('NFD'), phrase.replaceAll(' ', '\t  ')]) {
          const read = readHabitPhrase(input, locale)
          expect(read, input).toMatchObject({ cadence: null, days: [], intervalWeeks: null, dueTime: '08:00' })
          expect(read.consumed.map((token) => token.kind), input).toEqual(['time'])
          const unread = segmentHabitPhrase(input, read.consumed).filter((segment) => !segment.consumed).map((segment) => segment.text).join('')
          expect(unread.toLowerCase().normalize('NFD').replace(/\s+/gu, ' '), input).toContain(weekday.toLowerCase().normalize('NFD'))
          expect(buildOnboardingScheduleFromPhrase(input, locale), input).toMatchObject({ days: [], frequencyUnit: null, isGeneral: true, dueTime: '08:00' })
        }
      }
    }
  })

  it.each([
    ['en', 'Meditate every day except Sunday at 8 and Saturday'],
    ['pt-BR', 'Meditar todo dia menos domingo às 8 e sábado'],
  ] as const)('keeps clock and exclusion spans disjoint: %s %s', (locale, input) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: everyDay.slice(0, 5), dueTime: '08:00' })
  })

  it.each([
    ['en', 'Read not on Monday at 8'],
    ['pt-BR', 'Ler não na segunda às 8'],
  ] as const)('preserves an independent clock when the weekday is unresolved: %s %s', (locale, input) => {
    const read = readHabitPhrase(input, locale)
    expect(read).toMatchObject({ cadence: null, days: [], dueTime: '08:00' })
    expect(read.consumed.map((token) => token.kind)).toEqual(['time'])
    expect(buildOnboardingScheduleFromPhrase(input, locale)).toMatchObject({ days: [], isGeneral: true, dueTime: '08:00' })
    expect(readTypedHabitPhrase(input, locale, 'task', false)).toMatchObject({ cadence: null, days: [], dueTime: '08:00', consumed: read.consumed })
    expect(getHabitPhraseTitle(input, locale, { cadence: false, dueTime: false })).toBe(input)
  })

  it.each([
    ['en', 'Meditate without a phone every day except Sunday at 8'],
    ['pt-BR', 'Meditar sem celular todo dia menos domingo às 8'],
  ] as const)('keeps activity negation separate from an exclusion: %s %s', (locale, input) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: everyDay.slice(0, 6), dueTime: '08:00' })
  })

  it('keeps token spans sorted and disjoint and round-trips clock placements and normalized variants', () => {
    for (const [locale, activity, schedule, clocks, separator, lastDay] of [
      ['en', '🧘 Meditate', 'every day except Sunday', ['at 8', '08:30', '7pm'], 'and', 'Saturday'],
      ['pt-BR', '🧘 Meditar', 'todo dia menos domingo', ['às 8', '08:30', '21h'], 'e', 'sábado'],
    ] as const) {
      for (const clock of clocks) {
        for (const input of [
          `${activity} ${clock} ${schedule} ${separator} ${lastDay}`,
          `${activity} ${schedule} ${clock} ${separator} ${lastDay}`,
          `${activity} ${schedule} ${separator} ${clock} ${lastDay}`,
          `${activity} ${schedule} ${separator} ${lastDay} ${clock}`,
        ]) {
          for (const variant of [input, input.toUpperCase(), input.normalize('NFD'), input.replaceAll(' ', '\t  ')]) {
            expect(readHabitPhrase(variant, locale).cadence).toBe('fixed')
          }
        }
      }
    }
  })

  it.each([
    ['en', 'every day except Sunday', ['Sunday']],
    ['en', 'every day except Sundays', ['Sunday']],
    ['en', 'every day but not on Saturday', ['Saturday']],
    ['en', 'every day except Saturdays and Sundays', ['Saturday', 'Sunday']],
    ['en', 'except Sundays', ['Sunday']],
    ['en', 'but not on Saturday', ['Saturday']],
    ['pt-BR', 'todo dia menos domingo', ['Sunday']],
    ['pt-BR', 'todos os dias menos aos domingos', ['Sunday']],
    ['pt-BR', 'todo dia exceto sábado', ['Saturday']],
    ['pt-BR', 'todo dia sem ser domingo', ['Sunday']],
    ['pt-BR', 'todos os dias exceto sábados e domingos', ['Saturday', 'Sunday']],
    ['pt-BR', 'exceto sábado', ['Saturday']],
    ['pt-BR', 'sem ser domingo', ['Sunday']],
    ['pt-BR', 'menos às terças-feiras', ['Tuesday']],
  ] as const)('excludes weekdays across schedule readers: %s %s', (locale, phrase, excluded) => {
    const days = everyDay.filter((day) => !excluded.some((excludedDay) => excludedDay === day))
    for (const input of [phrase, phrase.toUpperCase(), phrase.normalize('NFD'), phrase.replaceAll(' ', '\t  ')]) {
      const read = readHabitPhrase(input, locale)
      expect(read).toMatchObject({ cadence: 'fixed', days })
      expect(readTypedHabitPhrase(input, locale, 'habit', false)).toMatchObject({ cadence: 'fixed', days })
      expect(segmentHabitPhrase(input, read.consumed).filter((segment) => !segment.consumed).map((segment) => segment.text).join('').trim()).toBe('')
      expect(buildOnboardingScheduleFromPhrase(input, locale)).toMatchObject({ days, isGeneral: false })
      expect(readHabitRecurrencePhrase(input)).toMatchObject({ schedule: { days, unit: 'Day' } })
      expect(readDateWeekday(input)).toBeNull()
    }
  })

  it.each([
    ['pt-BR', 'Meditar dez minutos depois do café, menos aos domingos'],
    ['pt-BR', 'Meditar todo dia menos domingo quando chover'],
    ['pt-BR', 'Correr três vezes por semana, exceto sábado'],
    ['pt-BR', 'segunda mas não domingo'],
    ['pt-BR', 'não aos domingos'],
    ['en', 'Run every other day except Sunday'],
    ['en', 'Run every day except Sunday when it rains'],
    ['en', 'Monday but not on Saturday'],
    ['en', 'not on Sundays'],
    ['en', 'no Sundays'],
    ['en', 'Do not run every day except Sunday'],
    ['pt-BR', 'Não meditar todo dia menos domingo'],
    ['en', 'weekends except Sundays'],
    ['en', 'every day except Sunday or Monday'],
    ['en', 'every day except Monday, Tuesday, Wednesday, Thursday, Friday, Saturday and Sunday'],
  ] as const)('leaves uncertain scope intact: %s %s', (locale, input) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: null, days: [], intervalWeeks: null, consumed: [] })
    expect(buildOnboardingScheduleFromPhrase(input, locale)).toMatchObject({ days: [], isGeneral: true })
    expect(readTypedHabitPhrase(input, locale, 'habit', false)).toMatchObject({ cadence: null, days: [], consumed: [] })
    expect(getHabitPhraseTitle(input, locale)).toBe(input)
    expect(readHabitRecurrencePhrase(input)).toBeNull()
    expect(readDateWeekday(input)).toBeNull()
  })

  it.each([
    ['pt-BR', 'Meditar todo dia menos aos domingos às 8h', 'Meditar'],
    ['en', 'Meditate every day except Sundays at 8', 'Meditate'],
  ] as const)('consumes the complete exclusion without leaving negation in the title: %s', (locale, input, title) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: everyDay.slice(0, 6), dueTime: '08:00' })
    expect(getHabitPhraseTitle(input, locale)).toBe(title)
  })
})


describe('weekday qualifiers', () => {
  const weeklySuffixes = [
    ['en', 'Read Friday every week at 8', 'Friday', 'Read'],
    ['en', 'Read Friday each week at 8', 'Friday', 'Read'],
    ['en', 'Read Friday per week at 8', 'Friday', 'Read'],
    ['en', 'Read Friday a week at 8', 'Friday', 'Read'],
    ['pt-BR', 'Ler sexta a cada semana às 8', 'Friday', 'Ler'],
    ['pt-BR', 'Ler sexta de cada semana às 8', 'Friday', 'Ler'],
    ['pt-BR', 'Ler toda segunda de cada semana às 8', 'Monday', 'Ler'],
    ['pt-BR', 'Ler sexta toda semana às 8', 'Friday', 'Ler'],
    ['pt-BR', 'Ler sexta todas as semanas às 8', 'Friday', 'Ler'],
    ['pt-BR', 'Ler sexta por semana às 8', 'Friday', 'Ler'],
  ] as const

  it.each(weeklySuffixes)('keeps a plain weekly suffix in the weekday read: %s %s', (locale, sentence, day) => {
    for (const input of [sentence, sentence.toUpperCase(), sentence.normalize('NFD'), sentence.replaceAll(' ', '\t  ')]) {
      const read = readHabitPhrase(input, locale)
      expect(read).toMatchObject({ cadence: 'fixed', days: [day], frequencyQuantity: null, intervalWeeks: null, dueTime: '08:00' })
      expect(read.consumed.map((token) => token.kind)).toEqual(['weekday', 'interval', 'time'])
      expect(readTypedHabitPhrase(input, locale, 'habit', false)).toEqual(read)
    }
  })

  it.each(weeklySuffixes)('keeps a plain weekly suffix in the onboarding schedule: %s %s', (locale, input, day) => {
    expect(buildOnboardingScheduleFromPhrase(input, locale)).toEqual({
      frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 1,
      days: [day], isGeneral: false, isFlexible: false, dueTime: '08:00',
    })
  })

  it.each(weeklySuffixes)('removes an applied plain weekly suffix from the title: %s %s', (locale, sentence, _day, title) => {
    for (const input of [sentence, sentence.toUpperCase(), sentence.normalize('NFD'), sentence.replaceAll(' ', '\t  ')]) {
      expect(getHabitPhraseTitle(input, locale).toLowerCase().normalize('NFC')).toBe(title.toLowerCase())
      expect(getHabitPhraseTitle(input, locale, { cadence: true, dueTime: true }).toLowerCase().normalize('NFC')).toBe(title.toLowerCase())
      expect(getHabitPhraseTitle(input, locale, { cadence: false, dueTime: false })).toBe(input)
    }
  })

  it.each([
    ['en', 'Read Friday every 2 weeks at 8'],
    ['pt-BR', 'Ler sexta a cada 2 semanas às 8'],
  ] as const)('keeps a numbered weekday interval across consumers: %s %s', (locale, input) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: ['Friday'], intervalWeeks: 2, dueTime: '08:00' })
    expect(buildOnboardingScheduleFromPhrase(input, locale)).toMatchObject({ days: ['Friday'], intervalWeeks: 2, dueTime: '08:00', isGeneral: false })
    expect(getHabitPhraseTitle(input, locale)).toBe(locale === 'en' ? 'Read' : 'Ler')
  })

  it.each([
    ['en', 'Read every other Friday and every Monday', 'at 8'],
    ['en', 'Read every Monday and every other Friday', 'at 8'],
    ['en', 'Read every other Friday and each Monday', 'at 8'],
    ['en', 'Read every other Friday and every Friday', 'at 8'],
    ['pt-BR', 'Ler sexta sim, sexta não e toda segunda', 'às 8'],
    ['pt-BR', 'Ler toda segunda e sexta sim, sexta não', 'às 8'],
    ['pt-BR', 'Ler sexta sim, sexta não e toda sexta', 'às 8'],
    ['pt-BR', 'Ler na sexta semana sim, semana não e toda segunda', 'às 8'],
    ['pt-BR', 'Ler toda segunda e semana sim, semana não na sexta', 'às 8'],
  ] as const)('leaves mixed weekly and alternating weekdays unresolved across consumers: %s %s', (locale, phrase, clock) => {
    const sentences = [`${phrase} ${clock}`, `${clock} ${phrase}`, phrase.replace(/ (and|e) /u, ` $1 ${clock} `)]
    for (const input of sentences.flatMap((sentence) => [sentence, sentence.toUpperCase(), sentence.normalize('NFD'), sentence.replaceAll(' ', '\t  ')])) {
      const read = readHabitPhrase(input, locale)
      expect(read).toMatchObject({ cadence: null, days: [], intervalWeeks: null, frequencyQuantity: null, dueTime: '08:00' })
      expect(read.consumed.map((token) => token.kind)).toEqual(['time'])
      expect(buildOnboardingScheduleFromPhrase(input, locale)).toEqual({
        frequencyUnit: null, frequencyQuantity: null, intervalWeeks: 1,
        days: [], isGeneral: true, isFlexible: false, dueTime: '08:00',
      })
      expect(readTypedHabitPhrase(input, locale, 'habit', false)).toEqual(read)
      const title = getHabitPhraseTitle(input, locale)
      expect(title.toLowerCase().normalize('NFC')).toBe(phrase.toLowerCase())
      expect(getHabitPhraseTitle(input, locale, { cadence: false, dueTime: false })).toBe(input)
    }
  })

  // WHY: a row with one weekday and no repeat word is a date in the create flow and a repeat where the item is a habit. https://github.com/orbit-habits/orbit-tickets/issues/3195
  it.each([
    ['pt-BR', 'Limpar o quarto toda sexta às 8', 'Friday', 'Limpar o quarto', true],
    ['pt-BR', 'Limpar o quarto na sexta às 8', 'Friday', 'Limpar o quarto', false],
    ['pt-BR', 'Ler no quarto na segunda às 8', 'Monday', 'Ler no quarto', false],
    ['pt-BR', 'Limpar o quarto todas as sextas às 8', 'Friday', 'Limpar o quarto', true],
    ['pt-BR', 'Ler sexta em quarto separado às 8', 'Friday', 'Ler em quarto separado', false],
    ['en', 'Clean the fourth room every Friday at 8', 'Friday', 'Clean the fourth room', true],
    ['en', 'Clean the fourth room on Friday at 8', 'Friday', 'Clean the fourth room', false],
    ['en', 'Read Friday in the last room at 8', 'Friday', 'Read in the last room', false],
    ['en', 'Read Friday for the first class at 8', 'Friday', 'Read for the first class', false],
  ] as const)('keeps activity words outside the weekday construction across consumers: %s %s', (locale, sentence, day, title, repeats) => {
    const habit = { loneWeekdayRepeats: true }
    for (const input of [sentence, sentence.toUpperCase(), sentence.normalize('NFD'), sentence.replaceAll(' ', '\t  ')]) {
      const read = readHabitPhrase(input, locale, habit)
      expect(read).toMatchObject({ cadence: 'fixed', days: [day], intervalWeeks: null, dueTime: '08:00' })
      expect(read.consumed.map((token) => token.kind)).toEqual(['weekday', 'time'])
      expect(readHabitPhrase(input, locale)).toMatchObject(repeats ? { cadence: 'fixed', days: [day] } : { cadence: null, days: [], dueTime: '08:00' })
      expect(buildOnboardingScheduleFromPhrase(input, locale)).toEqual({
        frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 1,
        days: [day], isGeneral: false, isFlexible: false, dueTime: '08:00',
      })
      expect(readTypedHabitPhrase(input, locale, 'habit', false, habit)).toEqual(read)
      expect(getHabitPhraseTitle(input, locale, undefined, habit).toLowerCase().normalize('NFC')).toBe(title.toLowerCase())
    }
  })

  it.each([
    ['en', 'Read every other Friday and every other Monday at 8', ['Friday', 'Monday']],
    ['en', 'Read every other Friday and Monday at 8', ['Friday', 'Monday']],
    ['pt-BR', 'Ler sexta sim, sexta não e segunda sim, segunda não às 8', ['Friday', 'Monday']],
    ['pt-BR', 'Ler semana sim, semana não na sexta e segunda às 8', ['Friday', 'Monday']],
    ['pt-BR', 'Ler na sexta e segunda semana sim, semana não às 8', ['Friday', 'Monday']],
  ] as const)('keeps alternation when it governs every named weekday: %s %s', (locale, input, days) => {
    const read = readHabitPhrase(input, locale)
    expect(read).toMatchObject({ cadence: 'fixed', days, intervalWeeks: 2, dueTime: '08:00' })
    expect(buildOnboardingScheduleFromPhrase(input, locale)).toMatchObject({ days, intervalWeeks: 2, dueTime: '08:00', isGeneral: false })
    expect(getHabitPhraseTitle(input, locale)).toBe(locale === 'en' ? 'Read' : 'Ler')
  })

  const unresolved: Array<[PhraseCase['locale'], string]> = [
    ['pt-BR', 'Ligar para minha mãe no primeiro domingo de cada mês'],
    ['en', 'Call mom on the first Sunday of every month'],
    ['pt-BR', 'Ir à feira no segundo sábado do mês'],
    ['en', 'Call grandma on the last Sunday of the month'],
    ['en', 'Read next Monday'],
    ['en', 'Read every third Friday'],
    ['en', 'Read alternate Fridays'],
    ['en', 'Read Friday monthly'],
    ['en', 'Read Friday of every month'],
    ['en', 'Read Friday every month'],
    ['en', 'Read Friday in odd weeks'],
    ['en', 'Read Friday odd weeks'],
    ['en', 'Read Friday even weeks'],
    ['en', 'Read Friday in even weeks'],
    ['en', 'Read Friday every odd week'],
    ['en', 'Read Friday each even week'],
    ['pt-BR', 'Ler na próxima segunda'],
    ['pt-BR', 'Ler nas sextas alternadas'],
    ['pt-BR', 'Ler sexta mensalmente'],
    ['pt-BR', 'Ler sexta de cada mês'],
    ['pt-BR', 'Ler sexta em semanas pares'],
    ['pt-BR', 'Ler sexta semanas pares'],
    ['pt-BR', 'Ler sexta semanas ímpares'],
    ['pt-BR', 'Ler sexta em semanas ímpares'],
    ['pt-BR', 'Ler sexta em semanas alternadas'],
    ['pt-BR', 'Ler sexta sim, sábado não'],
    ['en', 'Read every other Friday every 3 weeks'],
    ['pt-BR', 'Ler sexta sim, sexta não a cada 3 semanas'],
  ]

  it.each(unresolved)('retains unsupported weekday qualifiers across consumers: %s %s', (locale, phrase) => {
    for (const input of [phrase, phrase.toUpperCase(), phrase.normalize('NFD'), phrase.replaceAll(' ', '\t  ')]) {
      const read = readHabitPhrase(input, locale)
      expect(read).toMatchObject({ cadence: null, days: [], frequencyQuantity: null, intervalWeeks: null, consumed: [] })
      expect(buildOnboardingScheduleFromPhrase(input, locale)).toMatchObject({ days: [], frequencyUnit: null, isGeneral: true })
      expect(readTypedHabitPhrase(input, locale, 'habit', false)).toEqual(read)
      expect(getHabitPhraseTitle(input, locale)).toBe(input)
    }
  })

  it.each([
    { locale: 'en', ordinals: ['first', 'second', 'third', 'fourth', 'last', 'fifth', '1st'], endings: ['of the month', 'of every month', 'each month'] },
    { locale: 'pt-BR', ordinals: ['primeiro', 'segundo', 'terceiro', 'quarto', 'último', 'quinto', '1º'], endings: ['de cada mês', 'do mês'] },
  ] as const)('leaves monthly ordinals unresolved and preserves an independent clock in $locale', ({ locale, ordinals, endings }) => {
    const weekday = locale === 'en' ? 'Sunday' : 'domingo'
    const clock = locale === 'en' ? 'at 8' : 'às 8'
    for (const ordinal of ordinals) {
      for (const ending of endings) {
        const input = `🧘 ${ordinal} ${weekday} ${ending} ${clock}`
        const read = readHabitPhrase(input, locale)
        expect(read).toMatchObject({ cadence: null, days: [], intervalWeeks: null, dueTime: '08:00' })
        expect(read.consumed.map((token) => token.kind)).toEqual(['time'])
      }
    }
  })

  it.each([
    ['en', 'Review finances every other Friday', 'Friday', 'Review finances'],
    ['pt-BR', 'Revisar as finanças sexta sim, sexta não', 'Friday', 'Revisar as finanças'],
    ['pt-BR', 'Revisar as finanças semana sim, semana não na sexta', 'Friday', 'Revisar as finanças'],
    ['pt-BR', 'Revisar as finanças na sexta semana sim, semana não', 'Friday', 'Revisar as finanças'],
    ['pt-BR', 'Ler segunda-feira sim, segunda-feira não', 'Monday', 'Ler'],
    ['pt-BR', 'Ler terça sim terça não', 'Tuesday', 'Ler'],
    ['en', 'Read every other Sunday', 'Sunday', 'Read'],
  ] as const)('reads alternating weekdays as every two weeks: %s %s', (locale, phrase, day, title) => {
    const ptDay: Readonly<Record<string, string>> = { Friday: 'sexta', Monday: 'segunda', Tuesday: 'terça' }
    const equivalent = locale === 'en' ? `every 2 weeks on ${day}` : `a cada duas semanas na ${ptDay[day]}`
    for (const input of [phrase, phrase.toUpperCase(), phrase.normalize('NFD'), phrase.replaceAll(' ', '\t  ')]) {
      const read = readHabitPhrase(input, locale)
      expect(read).toMatchObject({ cadence: 'fixed', days: [day], intervalWeeks: 2, frequencyQuantity: null })
      expect(buildOnboardingScheduleFromPhrase(input, locale)).toEqual(buildOnboardingScheduleFromPhrase(equivalent, locale))
      expect(readTypedHabitPhrase(input, locale, 'habit', false)).toEqual(read)
      expect(getHabitPhraseTitle(input, locale).toLowerCase().normalize('NFC')).toBe(title.toLowerCase())
      expect(read.consumed.some((token) => token.kind === 'interval')).toBe(true)
    }
  })

  it('keeps adjacent Portuguese weekday names as weekly lists', () => {
    const weekdays = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo']
    for (const first of weekdays) {
      for (const second of weekdays) {
        const expected = [...new Set([
          ...readHabitPhrase(first, 'pt-BR', { loneWeekdayRepeats: true }).days, ...readHabitPhrase(second, 'pt-BR', { loneWeekdayRepeats: true }).days,
        ])]
        expect(readHabitPhrase(`Ler ${first} ${second}`, 'pt-BR')).toMatchObject({ cadence: 'fixed', days: expected, intervalWeeks: null })
      }
    }
  })

  it.each([
    ['en', '🧘 Read every other Friday at 8', 'Friday'],
    ['pt-BR', '🧘 Ler sexta sim, sexta não às 8', 'Friday'],
    ['pt-BR', '🧘 Ler semana sim, semana não na terça às 8', 'Tuesday'],
  ] as const)('keeps alternating cadence and clock tokens disjoint: %s %s', (locale, input, day) => {
    const read = readHabitPhrase(input, locale)
    expect(read).toMatchObject({ cadence: 'fixed', days: [day], intervalWeeks: 2, dueTime: '08:00' })
    expect(read.consumed.map((token) => token.kind).sort((left, right) => left.localeCompare(right))).toEqual(['interval', 'time', 'weekday'])
  })
})

describe('weekday ranges', () => {
  const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const workWeek = WEEK.slice(0, 5)

  it.each([
    ['pt-BR', 'segunda a sexta'],
    ['pt-BR', 'de segunda-feira a sexta-feira'],
    ['pt-BR', 'segunda à sexta'],
    ['pt-BR', 'academia de segunda a sexta'],
    ['pt-BR', 'segunda até sexta'],
    ['pt-BR', 'seg a sex'],
    ['en', 'monday to friday'],
    ['en', 'monday through friday'],
    ['en', 'monday-friday'],
    ['en', 'monday \u2013 friday'],
    ['en', 'gym from monday until friday'],
  ] as const)('reads %s "%s" as every day of the range', (locale, input) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: workWeek, intervalWeeks: null })
  })

  it('wraps a range across the end of the week', () => {
    expect(readHabitPhrase('sexta a segunda', 'pt-BR').days).toEqual(['Friday', 'Saturday', 'Sunday', 'Monday'])
    expect(readHabitPhrase('saturday to sunday', 'en').days).toEqual(['Saturday', 'Sunday'])
  })

  it.each([
    ['pt-BR', 'academia de segunda a segunda', 'Monday'],
    ['pt-BR', 'trabalhar de domingo a domingo', 'Sunday'],
    ['en', 'gym monday to monday', 'Monday'],
  ] as const)('reads %s "%s" as all seven days', (locale, input, firstDay) => {
    const week = [...WEEK, ...WEEK].slice(WEEK.indexOf(firstDay), WEEK.indexOf(firstDay) + 7)
    const read = readHabitPhrase(input, locale)
    expect(read).toMatchObject({ cadence: 'fixed' })
    expect(read.days).toEqual(week)
  })

  it('keeps the title of a same-day range clean', () => {
    expect(getHabitPhraseTitle('gym monday to monday', 'en', { cadence: true, dueTime: true })).toBe('gym')
  })

  it('keeps a range next to a list and a time', () => {
    expect(readHabitPhrase('academia segunda a quarta e sábado às 7', 'pt-BR')).toMatchObject({
      days: ['Monday', 'Tuesday', 'Wednesday', 'Saturday'], dueTime: '07:00',
    })
    expect(readHabitPhrase('gym monday through friday at 7am', 'en')).toMatchObject({ days: workWeek, dueTime: '07:00' })
  })

  it('consumes the whole range as one weekday token', () => {
    const input = 'academia segunda a sexta'
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.consumed).toEqual([{ start: 9, end: input.length, kind: 'weekday' }])
    expect(getHabitPhraseTitle(input, 'pt-BR', { cadence: true, dueTime: true })).toMatch(/^academia(?: |$)/u)
    expect(getHabitPhraseTitle(input, 'pt-BR', { cadence: true, dueTime: true })).not.toMatch(DAY_OR_TIME_WORD)
  })

  it.each([
    ['en', 'gym monday at 7am through friday'],
    ['pt-BR', 'academia segunda às 7 a sexta'],
  ] as const)('keeps the range and its time as tokens that do not overlap in %s "%s"', (locale, input) => {
    const read = parseHabitPhrase(input, locale)
    expect(read).toMatchObject({ days: workWeek, dueTime: '07:00' })
    read.consumed.slice(1).forEach((token, index) => {
      expect(token.start).toBeGreaterThanOrEqual(read.consumed[index]!.end)
    })
    expect(segmentHabitPhrase(input, read.consumed).map((segment) => segment.text).join('')).toBe(input)
  })

  it.each([
    ['pt-BR', 'academia seg-qua-sex', ['Monday', 'Wednesday', 'Friday']],
    ['pt-BR', 'academia seg.-qua.-sex.', ['Monday', 'Wednesday', 'Friday']],
    ['pt-BR', 'academia segunda-quarta-sexta', ['Monday', 'Wednesday', 'Friday']],
    ['pt-BR', 'academia seg - qua - sex', ['Monday', 'Wednesday', 'Friday']],
    ['pt-BR', 'academia terça-quinta-sábado', ['Tuesday', 'Thursday', 'Saturday']],
    ['en', 'gym mon-wed-fri', ['Monday', 'Wednesday', 'Friday']],
    ['en', 'gym monday-wednesday-friday', ['Monday', 'Wednesday', 'Friday']],
    ['en', 'gym tue-thu-sat', ['Tuesday', 'Thursday', 'Saturday']],
  ] as const)('reads a dash list of three days in %s "%s" as only the named days', (locale, input, days) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days })
  })

  it.each([
    ['pt-BR', 'academia de segunda ao sábado', WEEK.slice(0, 6)],
    ['pt-BR', 'academia de segunda ao domingo', WEEK],
    ['pt-BR', 'academia de segunda até ao domingo', WEEK],
    ['pt-BR', 'academia seg. a sex.', workWeek],
    ['pt-BR', 'academia seg. à sex.', workWeek],
    ['en', 'gym mon.-fri.', workWeek],
    ['en', 'gym mon. to fri.', workWeek],
  ] as const)('reads a range with ao or a dotted short name in %s "%s"', (locale, input, days) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days })
  })

  it.each([
    ['pt-BR', 'segunda feira a sexta feira', workWeek],
    ['pt-BR', 'de segunda feira à sexta feira', workWeek],
    ['pt-BR', 'segunda feira até sexta feira', workWeek],
    ['pt-BR', 'terça feira a quinta feira', WEEK.slice(1, 4)],
    ['pt-BR', 'academia das segundas às sextas', workWeek],
    ['pt-BR', 'academia de segunda às sexta', workWeek],
    ['en', 'gym monday til friday', workWeek],
    ['en', "gym monday 'til friday", workWeek],
    ['en', 'gym monday through to friday', workWeek],
  ] as const)('reads a range with feira, às, til or through to in %s "%s"', (locale, input, days) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days })
  })

  const DAY_OR_TIME_WORD = /segunda|terça|quarta|quinta|sexta|sábado|domingo|19/iu
  it.each([
    ['academia às terças às quintas', ['Tuesday', 'Thursday'], null, 'academia'],
    ['inglês às terças às quintas às 19h', ['Tuesday', 'Thursday'], '19:00', 'inglês'],
    ['academia às segundas às quartas e às sextas', ['Monday', 'Wednesday', 'Friday'], null, 'academia'],
    ['academia às segundas às sextas', ['Monday', 'Friday'], null, 'academia'],
    ['academia aos domingos aos sábados', ['Sunday', 'Saturday'], null, 'academia'],
  ] as const)('reads a list that repeats the article as only the named days in "%s"', (input, days, dueTime, title) => {
    expect(readHabitPhrase(input, 'pt-BR')).toMatchObject({ cadence: 'fixed', days, dueTime })
    expect(getHabitPhraseTitle(input, 'pt-BR', { cadence: true, dueTime: true })).toMatch(new RegExp('^' + title + '(?: |$)', 'u'))
    expect(getHabitPhraseTitle(input, 'pt-BR', { cadence: true, dueTime: true })).not.toMatch(DAY_OR_TIME_WORD)
  })

  it.each([
    ['academia das segundas até as sextas', workWeek],
    ['academia de segunda até às sextas', workWeek],
    ['academia das segundas aos sábados', WEEK.slice(0, 6)],
    ['academia de segunda aos sábados', WEEK.slice(0, 6)],
  ] as const)('reads a range with até as, até às or aos in "%s" as every day of the range', (input, days) => {
    expect(readHabitPhrase(input, 'pt-BR')).toMatchObject({ cadence: 'fixed', days })
    expect(getHabitPhraseTitle(input, 'pt-BR', { cadence: true, dueTime: true })).toMatch(/^academia(?: |$)/u)
    expect(getHabitPhraseTitle(input, 'pt-BR', { cadence: true, dueTime: true })).not.toMatch(DAY_OR_TIME_WORD)
  })

  it('keeps a weekly suffix after a range', () => {
    const read = readHabitPhrase('monday to friday every 2 weeks', 'en')
    expect(read).toMatchObject({ days: workWeek, intervalWeeks: 2 })
  })

  it('does not read a range in a typed task', () => {
    expect(readTypedHabitPhrase('segunda a sexta', 'pt-BR', 'task', false)).toMatchObject({ cadence: null, days: [] })
  })
})

describe('spoken part of the day', () => {
  it.each([
    ['pt-BR', 'toda sexta às 3 da tarde', '15:00'],
    ['pt-BR', 'academia toda sexta às 3 da tarde', '15:00'],
    ['pt-BR', 'toda sexta às 8 da noite', '20:00'],
    ['pt-BR', 'sextas, às 9 da noite', '21:00'],
    ['pt-BR', 'toda sexta às 9 da manhã', '09:00'],
    ['pt-BR', 'toda sexta às 12 da noite', '00:00'],
    ['pt-BR', 'toda sexta às 12 da tarde', '12:00'],
    ['pt-BR', 'toda sexta às 4 da madrugada', '04:00'],
    ['pt-BR', 'toda sexta às 3:30 da tarde', '15:30'],
    ['pt-BR', 'toda sexta às 3h30 da tarde', '15:30'],
    ['pt-BR', 'toda sexta 3 da tarde', '15:00'],
    ['en', 'gym every friday at 3 in the afternoon', '15:00'],
    ['en', 'every friday at 8 at night', '20:00'],
    ['en', 'every friday at 8 in the evening', '20:00'],
    ['en', 'every friday at 9 in the morning', '09:00'],
    ['en', 'every friday at 3:15 in the afternoon', '15:15'],
    ['en', 'every friday at 12 at night', '00:00'],
  ] as const)('reads %s "%s" as %s', (locale, input, time) => {
    const read = readHabitPhrase(input, locale)
    expect(read).toMatchObject({ cadence: 'fixed', days: ['Friday'], dueTime: time })
    expect(getHabitPhraseTitle(`Read ${input}`, locale, { cadence: true, dueTime: true })).toMatch(/^Read(?: academia| gym)?$/u)
  })

  it.each([
    ['pt-BR', 'toda sexta às 13 da tarde', '13:00'],
    ['pt-BR', 'academia toda sexta às 14h da tarde', '14:00'],
    ['pt-BR', 'toda sexta às 20h da noite', '20:00'],
    ['pt-BR', 'toda sexta às 20:00 da noite', '20:00'],
    ['pt-BR', 'toda sexta às 0h30 da madrugada', '00:30'],
    ['en', 'every friday at 13 in the afternoon', '13:00'],
    ['en', 'gym every friday at 15:30 in the afternoon', '15:30'],
    ['en', 'every friday at 20:00 in the evening', '20:00'],
  ] as const)('keeps a 24-hour time that its part of the day agrees with in %s "%s"', (locale, input, time) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ days: ['Friday'], dueTime: time })
    expect(getHabitPhraseTitle(`Read ${input}`, locale, { cadence: true, dueTime: true })).toMatch(/^Read(?: academia| gym)?$/u)
  })

  it.each([
    ['pt-BR', 'toda sexta às 12 da manhã'],
    ['pt-BR', 'toda sexta às 14h da manhã'],
    ['pt-BR', 'toda sexta às 14h da noite'],
    ['en', 'every friday at 14:00 in the morning'],
    ['en', 'every friday at 14:00 at night'],
  ] as const)('reads no time from the contradicting words in %s "%s"', (locale, input) => {
    expect(readHabitPhrase(input, locale).dueTime).toBeNull()
  })

  it.each([
    ['pt-BR', 'academia toda sexta às 6 da manhãzinha', '06:00', 'academia da manhãzinha'],
    ['en', 'gym every friday at 7 in the mornings', '07:00', 'gym in the mornings'],
  ] as const)('keeps a longer word that starts with a period word in %s "%s"', (locale, input, time, title) => {
    expect(readHabitPhrase(input, locale).dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, locale, { cadence: true, dueTime: true })).toBe(title)
  })

  it.each([
    ['pt-BR', 'toda sexta às 9 horas da noite', '21:00'],
    ['pt-BR', 'toda sexta às 9 à noite', '21:00'],
    ['pt-BR', 'toda sexta às 3 horas da tarde', '15:00'],
    ['pt-BR', 'toda sexta às 3 à tarde', '15:00'],
    ['en', 'every friday at 3 o\'clock in the afternoon', '15:00'],
    ['en', 'every friday at 9 o\'clock at night', '21:00'],
    ['en', 'every friday at 3 o’clock in the afternoon', '15:00'],
    ['en', 'every friday at 9 o’clock at night', '21:00'],
  ] as const)('reads the part of the day after horas, à or o\'clock in %s "%s" as %s', (locale, input, time) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: ['Friday'], dueTime: time })
    expect(getHabitPhraseTitle(`Read ${input}`, locale, { cadence: true, dueTime: true })).toBe('Read')
  })

  it.each([
    ['pt-BR', 'toda sexta às 9 hrs da noite'],
    ['pt-BR', 'toda sexta às 9 hs da noite'],
    ['pt-BR', 'toda sexta às 9 h da noite'],
    ['en', 'every friday at 9 oclock at night'],
  ] as const)('reads the part of the day after a short hour word in %s "%s"', (locale, input) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: ['Friday'], dueTime: '21:00' })
    expect(getHabitPhraseTitle(`Read ${input}`, locale, { cadence: true, dueTime: true })).toBe('Read')
  })

  it.each([
    ['pt-BR', 'toda sexta às 3 pela tarde', '15:00'],
    ['pt-BR', 'toda sexta às 8 pela noite', '20:00'],
    ['pt-BR', 'toda sexta às 3:30 pela tarde', '15:30'],
    ['en', 'every friday at 9 in the night', '21:00'],
    ['en', 'every friday at 3 of the afternoon', '15:00'],
    ['en', 'every friday 9h at night', '21:00'],
    ['en', 'every friday at 3pm in the afternoon', '15:00'],
  ] as const)('reads the wording of the part of the day in %s "%s" as %s', (locale, input, time) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: ['Friday'], dueTime: time })
    expect(getHabitPhraseTitle(`Read ${input}`, locale, { cadence: true, dueTime: true })).toBe('Read')
  })

  it('lets am and pm win over a part of the day', () => {
    expect(readHabitPhrase('every friday at 3pm in the afternoon', 'en').dueTime).toBe('15:00')
  })
})

describe('a bare number before a part of the day', () => {
  it.each([
    ['tomar remédio toda segunda 1 pela manhã', 'tomar remédio 1 pela manhã'],
    ['vitamina 2 de manhã', 'vitamina 2 de manhã'],
    ['tomar 1 de manhã e 1 à noite', 'tomar 1 de manhã e 1 à noite'],
  ])('reads no time and keeps the words of the dose in "%s"', (input, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBeNull()
    expect(getHabitPhraseTitle(input, 'pt-BR', { cadence: true, dueTime: true })).toBe(title)
  })

  it.each([
    ['toda sexta 3 da tarde', '15:00'],
    ['dormir 11 da noite', '23:00'],
  ])('reads the clock hour in "%s" as %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('weekday range tokens', () => {
  const workWeek = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

  it.each([
    { input: 'Correr segunda a sexta', locale: 'pt-BR' },
    { input: 'Correr de segunda-feira a sexta-feira', locale: 'pt-BR' },
    { input: 'Correr segunda à sexta', locale: 'pt-BR' },
    { input: 'Correr segunda até sexta', locale: 'pt-BR' },
    { input: 'Correr segunda-sexta', locale: 'pt-BR' },
    { input: 'Run monday to friday', locale: 'en' },
    { input: 'Run monday through friday', locale: 'en' },
    { input: 'Run monday-friday', locale: 'en' },
    { input: 'Run Mon - Fri', locale: 'en' },
  ] as const)('reads $input as every day from Monday to Friday', ({ input, locale }) => {
    for (const read of [readHabitPhrase(input, locale), readTypedHabitPhrase(input, locale, 'habit', false)]) {
      expect(read.cadence).toBe('fixed')
      expect(read.days).toEqual(workWeek)
    }
  })

  it.each([
    { input: 'Meditar todo dia útil às 7h', locale: 'pt-BR', words: ['todo dia útil', 'às 7h'], title: 'Meditar', dueTime: '07:00' },
    { input: 'Correr nos dias úteis', locale: 'pt-BR', words: ['nos dias úteis'], title: 'Correr', dueTime: null },
    { input: 'Ler todos os dias úteis às 21h', locale: 'pt-BR', words: ['todos os dias úteis', 'às 21h'], title: 'Ler', dueTime: '21:00' },
    { input: 'Estudar em dias úteis', locale: 'pt-BR', words: ['em dias úteis'], title: 'Estudar', dueTime: null },
    { input: 'Meditate every weekday at 7am', locale: 'en', words: ['every weekday', 'at 7am'], title: 'Meditate', dueTime: '07:00' },
    { input: 'Run on weekdays', locale: 'en', words: ['on weekdays'], title: 'Run', dueTime: null },
    { input: 'Read weekdays at 9pm', locale: 'en', words: ['weekdays', 'at 9pm'], title: 'Read', dueTime: '21:00' },
    { input: 'Stretch every workday', locale: 'en', words: ['every workday'], title: 'Stretch', dueTime: null },
  ] as const)('reads $input as Monday to Friday and leaves the title alone', ({ input, locale, words, title, dueTime }) => {
    const read = readHabitPhrase(input, locale)
    expect(read.cadence).toBe('fixed')
    expect(read.days).toEqual(workWeek)
    expect(read.dueTime).toBe(dueTime)
    expect(read.consumed.map((token) => input.slice(token.start, token.end))).toEqual(words)
    expect(getHabitPhraseTitle(input, locale)).toBe(title)
  })

  it.each([
    { input: 'Run weekdays and saturday', locale: 'en' },
    { input: 'Correr nos dias úteis e no sábado', locale: 'pt-BR' },
  ] as const)('adds a named day to the work week in $input', ({ input, locale }) => {
    expect(readHabitPhrase(input, locale).days).toEqual([...workWeek, 'Saturday'])
  })

  it.each([
    { input: 'Run every day except weekdays', locale: 'en' },
    { input: 'Correr todo dia menos nos dias úteis', locale: 'pt-BR' },
  ] as const)('leaves a work week after an exception unread in $input', ({ input, locale }) => {
    const read = readHabitPhrase(input, locale)
    expect(read.cadence).toBeNull()
    expect(read.days).toEqual([])
  })

  it.each([
    { input: 'Correr todo fim de semana às 8h', locale: 'pt-BR', words: ['todo fim de semana', 'às 8h'], title: 'Correr', dueTime: '08:00' },
    { input: 'Correr nos fins de semana', locale: 'pt-BR', words: ['nos fins de semana'], title: 'Correr', dueTime: null },
    { input: 'Ler aos finais de semana às 21h', locale: 'pt-BR', words: ['aos finais de semana', 'às 21h'], title: 'Ler', dueTime: '21:00' },
    { input: 'Faxina todos os fins de semana', locale: 'pt-BR', words: ['todos os fins de semana'], title: 'Faxina', dueTime: null },
    { input: 'Run every weekend at 8am', locale: 'en', words: ['every weekend', 'at 8am'], title: 'Run', dueTime: '08:00' },
    { input: 'Hike on weekends', locale: 'en', words: ['on weekends'], title: 'Hike', dueTime: null },
    { input: 'Call mom on the weekend', locale: 'en', words: ['on the weekend'], title: 'Call mom', dueTime: null },
    { input: 'Read weekends at 9pm', locale: 'en', words: ['weekends', 'at 9pm'], title: 'Read', dueTime: '21:00' },
  ] as const)('reads $input as Saturday and Sunday and leaves the title alone', ({ input, locale, words, title, dueTime }) => {
    const read = readHabitPhrase(input, locale)
    expect(read.cadence).toBe('fixed')
    expect(read.days).toEqual(['Saturday', 'Sunday'])
    expect(read.dueTime).toBe(dueTime)
    expect(read.consumed.map((token) => input.slice(token.start, token.end))).toEqual(words)
    expect(getHabitPhraseTitle(input, locale)).toBe(title)
  })

  it.each([
    { input: 'Run weekdays and weekends', locale: 'en' },
    { input: 'Correr nos dias úteis e nos fins de semana', locale: 'pt-BR' },
  ] as const)('reads the work week and the weekend together as the whole week in $input', ({ input, locale }) => {
    expect(readHabitPhrase(input, locale)).toMatchObject({ cadence: 'fixed', days: [...workWeek, 'Saturday', 'Sunday'] })
  })

  it.each([
    { input: 'Hike this weekend', locale: 'en' },
    { input: 'Run every day except weekends', locale: 'en' },
    { input: 'Correr todo dia menos nos fins de semana', locale: 'pt-BR' },
  ] as const)('reads no weekend repeat in $input', ({ input, locale }) => {
    const read = readHabitPhrase(input, locale)
    expect(read.cadence).toBeNull()
    expect(read.days).toEqual([])
  })

  it('keeps a work week every other week', () => {
    const read = readHabitPhrase('Trabalhar em dias úteis a cada 2 semanas', 'pt-BR')
    expect(read.days).toEqual(workWeek)
    expect(read.intervalWeeks).toBe(2)
  })

  it.each([
    { input: 'Correr segunda e sexta', locale: 'pt-BR' },
    { input: 'Correr segunda, sexta', locale: 'pt-BR' },
    { input: 'Run monday and friday', locale: 'en' },
  ] as const)('keeps $input as a list of two days', ({ input, locale }) => {
    expect(readTypedHabitPhrase(input, locale, 'habit', false).days).toEqual(['Monday', 'Friday'])
  })

  it.each([
    { input: 'Run mon-wed-fri', locale: 'en', words: ['mon', 'wed', 'fri'] },
    { input: 'Run Mon - Wed - Fri', locale: 'en', words: ['Mon', 'Wed', 'Fri'] },
    { input: 'Run monday to wednesday to friday', locale: 'en', words: ['monday', 'wednesday', 'friday'] },
    { input: 'Correr seg-qua-sex', locale: 'pt-BR', words: ['seg', 'qua', 'sex'] },
    { input: 'Correr segunda a quarta a sexta', locale: 'pt-BR', words: ['segunda', 'quarta', 'sexta'] },
  ] as const)('reads the chain $input as a list and consumes each weekday', ({ input, locale, words }) => {
    const read = readHabitPhrase(input, locale)
    expect(read.days).toEqual(['Monday', 'Wednesday', 'Friday'])
    expect(read.consumed.map((token) => input.slice(token.start, token.end))).toEqual(words)
  })

  it('reads a chain of four weekdays as a list', () => {
    expect(readHabitPhrase('Run mon-tue-thu-fri', 'en').days).toEqual(['Monday', 'Tuesday', 'Thursday', 'Friday'])
  })

  it('wraps a range past Sunday and mixes a range with a list', () => {
    expect(readHabitPhrase('Correr sexta a segunda', 'pt-BR').days).toEqual(['Friday', 'Saturday', 'Sunday', 'Monday'])
    expect(readHabitPhrase('Run monday to wednesday and saturday', 'en').days).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Saturday'])
  })

  it('consumes the whole range and keeps the title words outside it', () => {
    const read = readHabitPhrase('Correr segunda a sexta às 7', 'pt-BR')
    expect(segmentHabitPhrase('Correr segunda a sexta às 7', read.consumed).filter((segment) => !segment.consumed).map((segment) => segment.text)).toEqual(['Correr ', ' '])
    expect(read.dueTime).toBe('07:00')
  })

  it.each([
    { input: 'Correr seg 6h a sex', locale: 'pt-BR', dueTime: '06:00' },
    { input: 'Correr seg às 6h a sex', locale: 'pt-BR', dueTime: '06:00' },
    { input: 'Run mon 7am - fri', locale: 'en', dueTime: '07:00' },
    { input: 'Run monday 7am to friday', locale: 'en', dueTime: '07:00' },
    { input: 'Run mon 7am - fri every week', locale: 'en', dueTime: '07:00' },
  ] as const)('keeps a time inside the range out of the weekday token: $input', ({ input, locale, dueTime }) => {
    const read = readHabitPhrase(input, locale)
    expect(read.days).toEqual(workWeek)
    expect(read.dueTime).toBe(dueTime)
    for (const [index, token] of read.consumed.entries()) {
      expect(token.start).toBeLessThan(token.end)
      if (index > 0) expect(token.start).toBeGreaterThanOrEqual(read.consumed[index - 1]!.end)
    }
    expect(segmentHabitPhrase(input, read.consumed).map((segment) => segment.text).join('')).toBe(input)
  })
})

describe('a daily word that names a part of the day', () => {
  it.each([
    ['toda noite às 10', 'pt-BR', '22:00'],
    ['ler às 9 toda noite', 'pt-BR', '21:00'],
    ['toda tarde às 3', 'pt-BR', '15:00'],
    ['toda manhã às 7', 'pt-BR', '07:00'],
    ['toda noite às 22', 'pt-BR', '22:00'],
    ['toda manhã às 12', 'pt-BR', '12:00'],
    ['every evening at 8', 'en', '20:00'],
    ['read at 9 every night', 'en', '21:00'],
    ['every afternoon at 3', 'en', '15:00'],
    ['every morning at 8', 'en', '08:00'],
  ] as const)('reads the hour of %s inside that part of the day', (input, locale, time) => {
    const read = readHabitPhrase(input, locale)
    expect(read.cadence).toBe('daily')
    expect(read.dueTime).toBe(time)
  })

  it.each([
    ['toda noite menos sexta às 10', 'pt-BR', '22:00'],
    ['toda tarde exceto sexta às 3', 'pt-BR', '15:00'],
    ['every evening except friday at 8', 'en', '20:00'],
    ['every night except friday at 10', 'en', '22:00'],
    ['every morning except friday at 8', 'en', '08:00'],
  ] as const)('reads the hour of %s inside that part of the day with a day left out', (input, locale, time) => {
    const read = readHabitPhrase(input, locale)
    expect(read.cadence).toBe('fixed')
    expect(read.days).toHaveLength(6)
    expect(read.dueTime).toBe(time)
  })

  it('keeps an explicit part of the day over the daily word', () => {
    expect(readHabitPhrase('toda noite às 8 da manhã', 'pt-BR').dueTime).toBe('08:00')
    expect(readHabitPhrase('every evening at 8am', 'en').dueTime).toBe('08:00')
  })
})

describe('the pt-BR abbreviation ter', () => {
  it.each([
    ['academia seg, ter e qui', ['Monday', 'Tuesday', 'Thursday']],
    ['academia ter a sex', ['Tuesday', 'Wednesday', 'Thursday', 'Friday']],
    ['academia ter. e qui.', ['Tuesday', 'Thursday']],
  ] as const)('reads ter beside another day: %s', (input, days) => {
    expect(readHabitPhrase(input, 'pt-BR').days).toEqual(days)
  })

  it.each([
    ['Ter a segunda de folga', ['Monday']],
    ['Ter a sexta livre', ['Friday']],
    ['Ter às sextas uma folga', ['Friday']],
    ['Ter aos domingos um tempo pra mim', ['Sunday']],
    ['Todo domingo ter um tempo pra mim', ['Sunday']],
    ['Toda segunda ter aula de inglês', ['Monday']],
    ['Toda sexta, ter uma noite de jogos', ['Friday']],
    ['Quero ter sexta e sábado livres', ['Friday', 'Saturday']],
    ['Na segunda e ter calma', ['Monday']],
    ['academia segunda e ter', ['Monday']],
    ['academia ter e quinta', ['Thursday']],
    ['Parar de ter domingo ocupado', ['Sunday']],
    ['Gostaria de ter sábado livre', ['Saturday']],
    ['Antes de ter segunda livre', ['Monday']],
    ['Treino de sexta e ter descanso no sábado', ['Friday', 'Saturday']],
    ['Treino das sextas e ter calma', ['Friday']],
  ] as const)('keeps ter as a verb beside a full day name: %s', (input, days) => {
    expect(readHabitPhrase(input, 'pt-BR', { loneWeekdayRepeats: true }).days).toEqual(days)
  })

  it.each([
    ['academia de ter a sexta', ['Tuesday', 'Wednesday', 'Thursday', 'Friday']],
    ['academia das ter às sex', ['Tuesday', 'Wednesday', 'Thursday', 'Friday']],
    ['academia ter até sex', ['Tuesday', 'Wednesday', 'Thursday', 'Friday']],
    ['academia seg e ter', ['Monday', 'Tuesday']],
  ] as const)('reads ter in a range with a range opener or a short form: %s', (input, days) => {
    expect(readHabitPhrase(input, 'pt-BR').days).toEqual(days)
  })

  it.each([
    ['Pilates ter/qui', ['Tuesday', 'Thursday']],
    ['academia seg/ter/qui', ['Monday', 'Tuesday', 'Thursday']],
    ['academia às ter e às qui', ['Tuesday', 'Thursday']],
    ['academia ter e aos sáb', ['Tuesday', 'Saturday']],
  ] as const)('reads ter beside a day with a slash or a repeated article: %s', (input, days) => {
    expect(readHabitPhrase(input, 'pt-BR').days).toEqual(days)
  })

  it.each(['Ter calma', 'Quero ter mais foco', 'ter que ler todo dia'])('keeps ter as a verb when no day stands beside it: %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR').days).toEqual([])
  })
})

describe('minutes and dotted meridiem words', () => {
  it.each([
    ['toda sexta às 3 e meia da tarde', 'pt-BR', '15:30'],
    ['toda sexta às 3 e meia', 'pt-BR', '03:30'],
    ['toda sexta às 15 e meia', 'pt-BR', '15:30'],
    ['every friday at 3 p.m.', 'en', '15:00'],
    ['every friday at 3 p.m', 'en', '15:00'],
    ['every friday at 9 a.m.', 'en', '09:00'],
    ['every friday at 3:30 p.m.', 'en', '15:30'],
    ['every friday 3 p.m.', 'en', '15:00'],
  ] as const)('reads the time of %s', (input, locale, time) => {
    expect(readHabitPhrase(input, locale).dueTime).toBe(time)
  })

  it('keeps the noon with half an hour', () => {
    expect(readHabitPhrase('toda sexta ao meio-dia e meia', 'pt-BR').dueTime).toBe('12:30')
  })
})

describe('the dot and the feira word of a day name', () => {
  it.each([
    ['academia toda seg.', 'pt-BR', ['Monday']],
    ['academia seg., qua. e sex.', 'pt-BR', ['Monday', 'Wednesday', 'Friday']],
    ['academia toda sexta feira', 'pt-BR', ['Friday']],
    ['academia toda segunda feira', 'pt-BR', ['Monday']],
    ['gym every mon.', 'en', ['Monday']],
    ['gym mon-wed-fri', 'en', ['Monday', 'Wednesday', 'Friday']],
  ] as const)('reads %s', (input, locale, days) => {
    expect(readHabitPhrase(input, locale).days).toEqual(days)
  })
})

describe('the one-character ellipsis as an end mark', () => {
  it.each([
    ['Pagar todo dia 5…', 'pt-BR'],
    ['Pay rent every 5th…', 'en'],
  ] as const)('ends a list of month days: %s', (input, locale) => {
    expect(readHabitPhrase(input, locale).monthDays).toEqual([5])
  })

  it.each([
    ['every day except friday…', 'en'],
    ['todo dia menos sexta …', 'pt-BR'],
  ] as const)('ends a weekday exclusion: %s', (input, locale) => {
    expect(readHabitPhrase(input, locale).days).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday'])
  })

  it.each([
    'Run next… friday',
    'Run friday next…',
  ])('keeps a weekday qualifier beside the mark: %s', (input) => {
    expect(readHabitPhrase(input, 'en').cadence).toBeNull()
  })

  it.each(['weekly…', '…toda semana'])('reads a weekly phrase beside the mark: %s', (input) => {
    expect(isWeeklyRecurrencePhrase(input)).toBe(true)
  })
})

describe('a bare das hour range', () => {
  it.each([
    ['Estudar das 9 às 11 toda segunda', '09:00', ['Monday']],
    ['Aula de segunda a sexta das 8 às 12', '08:00', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']],
    ['Trabalhar das 8 até 17h de segunda a sexta', '08:00', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']],
    ['Estudar das 9h até 11h', '09:00', []],
    ['Ler 20 páginas das 9 às 10 toda segunda', '09:00', ['Monday']],
    ['Estudar das 9 a 11 toda segunda', '09:00', ['Monday']],
    ['Estudar das 9:30 até as 11:45 todo dia', '09:30', []],
    ['Estudar das 9h30 às 11h toda segunda', '09:30', ['Monday']],
    ['Estudar das 9 a 11 às segundas', '09:00', ['Monday']],
    ['Estudar das 9 a 11 as segundas', '09:00', ['Monday']],
    ['Estudar das 9 a 11 na segunda', '09:00', []],
    ['Estudar das 9 a 11 cada segunda', '09:00', ['Monday']],
    ['Estudar das 9 a 11 a cada 2 semanas', '09:00', []],
    ['Estudar das 9 a 11 3 vezes por semana', '09:00', []],
    ['Estudar das 9 a 11 duas vezes por semana', '09:00', []],
    ['Estudar das 9 a 11 em todo dia', '09:00', []],
    ['Estudar das 9 a 11 dia 5 de cada mês', '09:00', []],
  ] as const)('reads the start hour of %s', (input, time, days) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.dueTime).toBe(time)
    expect(read.days).toEqual(days)
  })

  it.each([
    ['Academia de 2 a 3 vezes por semana', '03:00'],
    ['Academia de 2 até 3 vezes por semana', null],
    ['Curso de 3 horas às 19h toda quarta', '19:00'],
    ['Andar das 3 a 5 quadras', '05:00'],
    ['Correr das 3 a 5 dias por semana', '05:00'],
    ['Estudar das 9 até 11 ao meio-dia', '12:00'],
  ] as const)('reads a phrase outside the form as before: %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('a das hour range that ends at noon', () => {
  it.each([
    ['Almoçar das 11 ao meio-dia', '11:00'],
    ['Almoçar das 11 às meio-dia', '11:00'],
    ['Almoçar das 11 até meio-dia', '11:00'],
    ['Almoçar das 11 até o meio-dia', '11:00'],
    ['Almoçar das 11 ao meio-dia e meia', '11:00'],
    ['Estudar das 9 ao meio-dia e meia da tarde', '09:00'],
    ['Estudar das 9h30 ao meio-dia', '09:30'],
    ['Estudar das 9 e meia ao meio-dia', '09:30'],
    ['Estudar das 10 da manhã ao meio-dia', '10:00'],
    ['Almoçar das 11 ao meio-dia e meio', '11:00'],
    ['Estudar das 9 ao meio-dia e meia de tarde', '09:00'],
    ['Estudar das 9 ao meio-dia à tarde', '09:00'],
    ['Estudar das 9 ao meio-dia pela tarde', '09:00'],
  ] as const)('reads the start hour of %s', (input, time) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.dueTime).toBe(time)
    expect(read.days).toEqual([])
  })

  it('reads the start hour of a noon end on a weekday', () => {
    const read = readHabitPhrase('Almoçar das 11 ao meio-dia toda segunda', 'pt-BR')
    expect(read.dueTime).toBe('11:00')
    expect(read.days).toEqual(['Monday'])
  })

  it.each([
    'Almoçar das 11 ao meio-dia e quinze',
    'Almoçar das 11 ao meio-dia e 15',
    'Almoçar das 11 ao meio-dia e um quarto',
    'Almoçar das 11 ao meio-dia menos quinze',
    'Almoçar das 11 ao meio-dia menos meia hora',
  ] as const)('refuses a noon end before an offset from noon: %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBeNull()
  })

  it('does not read the start hour of a range before meia hora', () => {
    expect(readHabitPhrase('Almoçar das 11 ao meio-dia e meia hora', 'pt-BR').dueTime).not.toBe('11:00')
  })

  it.each([
    ['Ler todo dia ao meio-dia', '12:00'],
    ['Almoçar ao meio-dia e meia', '12:30'],
    ['Almoçar das 11 e ao meio-dia', '12:00'],
  ] as const)('reads a single noon as before: %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('a das hour range that ends before a minute tail', () => {
  it.each([
    ['Estudar das 9 às 11 e quinze', '09:00'],
    ['Estudar das 9 às 11 e 15', '09:00'],
    ['Estudar das 9 às 11 menos quinze', '09:00'],
    ['Estudar das 9 às 11 e um quarto', '09:00'],
    ['Estudar das 9 às 11 e quinze minutos', '09:00'],
    ['Estudar das 9 às 11 e quinze da manhã', '09:00'],
    ['Estudar das 9 às 11 e 2 vezes por semana', '09:00'],
    ['Estudar das 9 às 11 e 2x por semana', '09:00'],
  ] as const)('reads the start hour of %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })

  it('keeps the count that follows a range end', () => {
    const read = readHabitPhrase('Estudar das 9 às 11 e 2 vezes por semana', 'pt-BR')
    expect(read.cadence).toBe('flexible')
    expect(read.frequencyQuantity).toBe(2)
  })
})

describe('a das hour range with the a connector before a minute tail', () => {
  it.each([
    ['Estudar das 9 a 11 e quinze', '09:00'],
    ['Estudar das 9 a 11 e 15', '09:00'],
    ['Estudar das 9 a 11 e 15 toda segunda', '09:00'],
    ['Estudar das 9 a 11 menos quinze', '09:00'],
    ['Estudar das 9 a 11 e quinze minutos', '09:00'],
    ['Estudar das 9 a 11 e quinze da noite', '21:00'],
    ['Estudar das 9 a 11 e quinze, toda segunda', '09:00'],
    ['Estudar das 9 a 11 e 2 vezes por semana', '09:00'],
  ] as const)('reads the start hour of %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('a das hour range before a quantity with its own unit', () => {
  it.each([
    ['Tomar remédio das 8 às 20 e 2 comprimidos', '08:00'],
    ['Fazer das 6 às 7 e dez flexões', '06:00'],
    ['Correr das 6 às 7 e 5 km toda segunda', '06:00'],
    ['Beber água das 8 às 20 e 2 litros', '08:00'],
  ] as const)('reads the start hour of %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })

  it.each([
    ['Estudar das 9 às 11 e quinze às segundas', '09:00'],
    ['Estudar das 9 às 11 e 15 toda segunda', '09:00'],
    ['Estudar das 9 às 11 e quinze da noite', '21:00'],
    ['Estudar das 9 às 11 e quinze, toda segunda', '09:00'],
  ] as const)('still reads the minute tail of %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('a noon before a count', () => {
  it.each([
    'Almoçar ao meio-dia e 2 vezes por semana',
    'Almoçar ao meio-dia e 2x por semana',
    'Almoçar ao meio-dia e 2 x por semana',
    'Almoçar ao meio-dia e cinco vezes por semana',
  ] as const)('reads noon and the count of %s', (input) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.dueTime).toBe('12:00')
    expect(read.cadence).toBe('flexible')
  })

  it('reads the start hour of a noon end before a count', () => {
    const read = readHabitPhrase('Almoçar das 11 ao meio-dia e 2 vezes por semana', 'pt-BR')
    expect(read.dueTime).toBe('11:00')
    expect(read.frequencyQuantity).toBe(2)
  })

  it.each([
    'Almoçar ao meio-dia e quinze',
    'Almoçar ao meio-dia e 15',
    'Almoçar ao meio-dia e 2 minutos',
  ] as const)('still refuses noon before an offset: %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBeNull()
  })
})

describe('a das hour range with a day part, e meia or an hour unit', () => {
  it.each([
    ['Estudar das 2 às 4 da tarde', '14:00'],
    ['Estudar das 11 às 2 da tarde', '11:00'],
    ['Estudar das 11 às 12 da tarde', '11:00'],
    ['Estudar das 8 às 12 da noite', '20:00'],
    ['Estudar das 5 às 7 da noite', '17:00'],
    ['Estudar das 11 às 2 da madrugada', '23:00'],
    ['Estudar das 10 às 2 da manhã', '22:00'],
    ['Estudar das 12 às 2 da madrugada', '00:00'],
    ['Estudar das 22 às 2 da madrugada', '22:00'],
    ['Estudar das 10 da manhã às 2 da tarde', '10:00'],
    ['Estudar das 9 e meia às 11', '09:30'],
    ['Estudar das 9 às 11 e meia', '09:00'],
  ] as const)('reads the start hour of %s', (input, time) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.dueTime).toBe(time)
    expect(read.days).toEqual([])
  })

  it.each([
    ['Ler das 9 as 11 horas toda segunda', '09:00'],
    ['Ler das 9 horas às 11 horas toda segunda', '09:00'],
    ['Ler das 9h às 11h toda segunda', '09:00'],
    ['Ler das 9 a 11 horas toda segunda', '09:00'],
    ['Ler das 2 a 4 da tarde toda segunda', '14:00'],
    ['Ler das 2 às 4 horas da tarde toda segunda', '14:00'],
    ['Ler das 9 e meia a 11 e meia toda segunda', '09:30'],
    ['Ler das 9 às 11 da manhã toda segunda', '09:00'],
    ['Ler das 9 da noite às 11 toda segunda', '21:00'],
  ] as const)('reads the start hour of %s on a weekday', (input, time) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.dueTime).toBe(time)
    expect(read.days).toEqual(['Monday'])
  })

  it.each([
    ['Estudar das 4 às 6 da noite', '16:00'],
    ['Estudar das 5 às 9 da noite', '17:00'],
    ['Estudar das 5 às 12 da noite', '17:00'],
    ['Estudar das 12 às 7 da noite', '12:00'],
    ['Estudar das 5 da noite às 7', '17:00'],
    ['Estudar das 5 da noite às 7 da noite', '17:00'],
    ['Estudar das 5 da noite às 2 da madrugada', '17:00'],
    ['Estudar toda noite das 5 às 7', '17:00'],
    ['Estudar das 4 às 2 da madrugada', '16:00'],
    ['Estudar das 5 às 3 da manhã', '17:00'],
    ['Estudar das 5 e meia às 7 da noite', '17:30'],
  ] as const)('reads the evening start of the night range %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })

  it.each([
    ['Estudar das 1 às 3 da noite', '01:00'],
    ['Estudar das 1 às 5 da noite', '01:00'],
    ['Estudar das 3 às 5 da noite', '03:00'],
    ['Estudar das 0 às 7 da noite', '00:00'],
    ['Estudar das 12 às 3 da manhã', '00:00'],
    ['Estudar das 12 às 2 da madrugada', '00:00'],
    ['Estudar das 6 às 7 da noite', '18:00'],
    ['Estudar toda noite das 8 às 10', '20:00'],
  ] as const)('keeps the small hours of the night range %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('a das hour range whose end day part has a connector other than da', () => {
  it.each([
    ['Estudar das 7 às 9 à noite', '19:00', 'das 7 às 9 à noite'],
    ['Estudar das 2 às 4 de tarde', '14:00', 'das 2 às 4 de tarde'],
    ['Estudar das 2 a 4 de tarde', '14:00', 'das 2 a 4 de tarde'],
    ['Estudar das 2 às 5 à tarde', '14:00', 'das 2 às 5 à tarde'],
    ['Estudar das 8 às 10 pela manhã', '08:00', 'das 8 às 10 pela manhã'],
    ['Estudar das 2 a 5h à tarde', '14:00', 'das 2 a 5h à tarde'],
    ['Estudar das 2 às 5:30 a tarde', '14:00', 'das 2 às 5:30 a tarde'],
    ['Estudar das 7 às 9 de noite', '19:00', 'das 7 às 9 de noite'],
    ['Estudar das 7 às 9 pela noite', '19:00', 'das 7 às 9 pela noite'],
    ['Estudar das 6 às 8 de manhã', '06:00', 'das 6 às 8 de manhã'],
  ] as const)('reads the start hour and consumes the whole range of %s', (input, time, range) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.dueTime).toBe(time)
    expect(segmentHabitPhrase(input, read.consumed).filter((segment) => segment.consumed).map((segment) => segment.text)).toEqual([range])
  })

  it('keeps a weekday after the range', () => {
    const read = readHabitPhrase('Ler das 2 a 4 de tarde toda segunda', 'pt-BR')
    expect(read.dueTime).toBe('14:00')
    expect(read.days).toEqual(['Monday'])
  })
})

describe('a de hour range', () => {
  it.each([
    ['Estudar de 9 às 11', '09:00'],
    ['Estudar de 9 até as 11', '09:00'],
    ['Estudar de 9 horas às 11 horas', '09:00'],
    ['Estudar de 9:30 às 11:30', '09:30'],
    ['Estudar de 9 às 11 toda segunda', '09:00'],
  ] as const)('reads the start hour and leaves the title bare in %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe('Estudar')
  })

  it.each([
    ['Academia de 2 a 3 vezes por semana', '03:00', 'Academia'],
    ['Academia de 2 até 3 vezes por semana', null, 'Academia de 2 até'],
    ['Academia de 2 às 3 vezes por semana', '03:00', 'Academia'],
    ['Meditar de 10 até 20 minutos', null, 'Meditar de 10 até 20 minutos'],
    ['Correr de 5 até 10 km toda segunda', null, 'Correr de 5 até 10 km'],
    ['Estudar de 9 a 11', '09:00', 'Estudar'],
    ['Estudar de 9 até 11', null, 'Estudar de 9 até 11'],
    ['Curso de 3 horas às 19h toda quarta', '19:00', 'Curso de 3 horas'],
    ['Corrida de 1 hora às 7 da manhã', '07:00', 'Corrida de 1 hora'],
    ['Aula de 2 hrs às 9', '09:00', 'Aula de 2 hrs'],
  ] as const)('does not read a count or a duration as a range in %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })

  it.each([
    ['Academia de 2 a 3 vezes por semana', 2],
    ['Academia de 2 até 3 vezes por semana', 3],
  ] as const)('keeps the flexible cadence of the weekly count in %s', (input, quantity) => {
    const read = readHabitPhrase(input, 'pt-BR')
    expect(read.cadence).toBe('flexible')
    expect(read.frequencyQuantity).toBe(quantity)
  })
})

describe('a de hour range with an h suffix, a day part, e meia or a noon end', () => {
  it.each([
    ['Estudar de 9h às 11h', '09:00'],
    ['Estudar de 9h30 às 11h30', '09:30'],
    ['Estudar de 9 da manhã às 11', '09:00'],
    ['Estudar de 9 e meia às 11', '09:30'],
    ['Estudar de 9 ao meio-dia', '09:00'],
    ['Estudar de 9 até o meio-dia', '09:00'],
    ['Curso de 3h às 19h', '03:00'],
  ] as const)('reads the start hour and leaves the title bare in %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(input.split(' de ')[0])
  })
})

describe('an hour that a measure unit follows', () => {
  it.each([
    'Meditar às 20 minutos',
    'Meditar de 10 às 20 minutos',
    'Correr de 5 às 10 km',
    'Correr das 5 às 10 km',
  ])('reads no due time in %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBeNull()
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(input)
  })

  it.each([
    ['Tomar remédio às 8 segundo a receita', '08:00', 'Tomar remédio segundo a receita'],
    ['Tomar remédio das 8 às 20 segundo a receita', '08:00', 'Tomar remédio segundo a receita'],
    ['Treinar de 6 às 7 segundo o plano', '06:00', 'Treinar segundo o plano'],
    ['Ir à feira às 8 segundo sábado do mês', '08:00', null],
  ] as const)('reads the hour before the word segundo in %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    if (title) expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })
})

describe('a range end that a minute tail follows', () => {
  it.each([
    'Estudar de 9 às 11 e quinze',
    'Estudar das 9 às 11 e quinze',
  ])('reads the start hour and leaves the title bare in %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe('09:00')
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe('Estudar')
  })
})

describe('a de range whose start has an h suffix or a day part', () => {
  it.each([
    ['Estudar de 9h às 11', '09:00'],
    ['Estudar de 9h30 às 11', '09:30'],
    ['Curso de 3h às 19', '03:00'],
    ['Estudar de 9h às 11 horas', '09:00'],
    ['Estudar de 9h às 11 da noite', '21:00'],
    ['Estudar de 9h da noite às 11h', '21:00'],
    ['Estudar de 9h e meia às 11', '09:30'],
  ] as const)('reads the start hour and leaves the title bare in %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(input.split(' de ')[0])
  })

  it.each([
    ['Corrida de 1 hora às 7 da manhã', '07:00', 'Corrida de 1 hora'],
    ['Curso de 3 horas às 19h', '19:00', 'Curso de 3 horas'],
  ] as const)('keeps a spaced duration out of the range in %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })
})

describe('a marked range start beside an end that a minute tail follows', () => {
  it.each([
    ['Estudar das 9h às 11 e quinze', '09:00'],
    ['Estudar das 9:30 às 11 e quinze', '09:30'],
    ['Estudar das 9 da manhã às 11 menos dez', '09:00'],
    ['Estudar de 9:30 às 11 e quinze', '09:30'],
    ['Estudar de 9h às 11 e quinze', '09:00'],
    ['Estudar das 9 às 11 e 15 minutos', '09:00'],
  ] as const)('reads the start hour and leaves the title bare in %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe('Estudar')
  })
})

describe('a range end that a quantity follows', () => {
  it.each([
    ['Ler das 9 às 11 e 20 páginas', '09:00', 'Ler e 20 páginas'],
    ['Correr das 6 às 7 e 5 km', '06:00', 'Correr e 5 km'],
    ['Correr de 6 às 7 e 5 km', '06:00', 'Correr e 5 km'],
    ['Beber das 8 às 10 e 2 copos', '08:00', 'Beber e 2 copos'],
    ['Estudar das 9 às 10 e cinco vezes por semana', '09:00', 'Estudar'],
    ['Estudar de 9 às 11 e dez páginas', '09:00', 'Estudar e dez páginas'],
    ['Estudar das 9 às 11 e 2 vezes', '09:00', 'Estudar e 2 vezes'],
  ] as const)('keeps the range and leaves the quantity in the title in %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })

  it.each([
    ['Correr ao meio-dia e 5 km', '12:00'],
    ['Ler ao meio-dia e 20 páginas', '12:00'],
    ['Estudar das 9 ao meio-dia e 5 km', '09:00'],
  ] as const)('reads the noon hour before a quantity in %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('a pt-BR a N before a measure unit', () => {
  it.each([
    'Correr a 10 km',
    'Pedalar a 20 km por hora',
    'Correr das 5 a 8 quilômetros',
    'Ler das 5 a 7 páginas',
    'Meditar das 5 a 10 segundos',
  ] as const)('reads no due time in %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBeNull()
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(input)
  })

  it('still reads a due time after a', () => {
    expect(readHabitPhrase('Correr a 10', 'pt-BR').dueTime).toBe('10:00')
  })
})

describe('a range start with a day part connector', () => {
  it.each([
    ['Estudar das 9 de manhã às 11', '09:00'],
    ['Estudar das 9 pela manhã às 11', '09:00'],
    ['Estudar de 9 de manhã às 11', '09:00'],
    ['Estudar de 9 pela manhã às 11', '09:00'],
    ['Estudar das 9 da noite às 11', '21:00'],
    ['Estudar das 9 de manhã a 11', '09:00'],
  ] as const)('reads the start hour and leaves the title bare in %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe('Estudar')
  })
})

describe('a range with the a joiner before an ordinary word', () => {
  it.each([
    ['Estudar das 9 a 11 na biblioteca', '09:00', 'Estudar na biblioteca'],
    ['Estudar das 9h a 11 na biblioteca', '09:00', 'Estudar na biblioteca'],
    ['Estudar das 9 a 11 com a Ana', '09:00', 'Estudar com a Ana'],
    ['Estudar de 10 a 12', '10:00', 'Estudar'],
    ['Estudar de 9h a 11h', '09:00', 'Estudar'],
    ['Estudar de 10 a 12 na biblioteca', '10:00', 'Estudar na biblioteca'],
    ['Estudar de 9 a 11 toda segunda', '09:00', 'Estudar'],
  ] as const)('reads the start hour and keeps the words of %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })

  it.each([
    ['Academia de 2 a 3 vezes por semana', '03:00'],
    ['Academia de 2 até 3 vezes por semana', null],
    ['Andar das 3 a 5 quadras', '05:00'],
    ['Correr das 3 a 5 dias por semana', '05:00'],
  ] as const)('reads a phrase outside the form as before: %s', (input, time) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
  })
})

describe('a range with or without a minute tail before an ordinary follower', () => {
  it.each([
    ['Estudar das 9 a 11 e 30 na biblioteca', '09:00', 'Estudar na biblioteca'],
    ['Estudar de 9 a 11 e 30 na biblioteca', '09:00', 'Estudar na biblioteca'],
    ['Estudar das 9 às 11 e 30 na biblioteca', '09:00', 'Estudar na biblioteca'],
    ['Estudar das 9 a 11 e 30 com Ana', '09:00', 'Estudar com Ana'],
    ['Estudar das 9 às 11 e 30 hoje', '09:00', 'Estudar hoje'],
    ['Estudar das 9 a 11 hoje', '09:00', 'Estudar hoje'],
    ['Estudar das 9 às 11 e trinta na biblioteca', '09:00', 'Estudar na biblioteca'],
    ['Estudar das 9 às 11 menos quinze na biblioteca', '09:00', 'Estudar na biblioteca'],
  ] as const)('reads the start hour and removes the range and tail in %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })

  const endShapes = ['11 e 30', '11 e trinta', '11 e quinze', '11 e um quarto', '11 menos quinze', '11 e 30 minutos', '11'] as const
  const followers = [
    ['', 'Estudar', 'Estudar'],
    [' na biblioteca', 'Estudar na biblioteca', 'Estudar na biblioteca'],
    [' com Ana', 'Estudar com Ana', 'Estudar com Ana'],
    [' de matemática', 'Estudar de matemática', 'Estudar de matemática'],
    [' por semana', 'Estudar por semana', 'Estudar por semana'],
    [' hoje', 'Estudar hoje', 'Estudar hoje'],
    [' amanhã', 'Estudar amanhã', 'Estudar amanhã'],
    [' aqui', 'Estudar aqui', 'Estudar aqui'],
    [' lá', 'Estudar lá', 'Estudar lá'],
    [' pelo centro', 'Estudar pelo centro', 'Estudar pelo centro'],
    [' pela internet', 'Estudar pela internet', 'Estudar pela internet'],
    [' antes do almoço', 'Estudar antes do almoço', 'Estudar antes do almoço'],
    [' toda segunda', 'Estudar', 'Estudar toda segunda'],
  ] as const

  it.each(['das 9 a', 'das 9 às', 'de 9 a', 'de 9 às'] as const)('reads every end shape and follower after %s', (joiner) => {
    for (const endShape of endShapes) {
      for (const [follower, savedTitle, timeOnlyTitle] of followers) {
        const phrase = `Estudar ${joiner} ${endShape}${follower}`
        expect(readHabitPhrase(phrase, 'pt-BR').dueTime, phrase).toBe('09:00')
        expect(getHabitPhraseTitle(phrase, 'pt-BR'), phrase).toBe(savedTitle)
        expect(getHabitPhraseTitle(phrase, 'pt-BR', { cadence: false, dueTime: true }), phrase).toBe(timeOnlyTitle)
      }
    }
  })

  it.each([
    ['Estudar das 9 às 11 e 2 comprimidos', '09:00', 'Estudar e 2 comprimidos'],
    ['Fazer das 6 às 7 e dez flexões', '06:00', 'Fazer e dez flexões'],
    ['Ler das 9 às 11 e 20 páginas', '09:00', 'Ler e 20 páginas'],
    ['Correr das 6 às 7 e 5 km', '06:00', 'Correr e 5 km'],
    ['Estudar das 9 às 11 e 2 vezes por semana', '09:00', 'Estudar'],
  ] as const)('keeps a quantity after the range in %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })

  it.each([
    ['Estudar das 9 a 11 e 7', '09:00', 'Estudar'],
    ['Estudar de 9 a 11 e 2', '09:00', 'Estudar'],
    ['Estudar das 9 a 11 e 2 toda segunda', '09:00', 'Estudar'],
    ['Estudar das 9 a 11 e 7 de manhã', '09:00', 'Estudar'],
    ['Estudar das 9 a 11 e 8, com foco', '09:00', 'Estudar , com foco'],
    ['Estudar das 9 às 11 e 7', '09:00', 'Estudar'],
    ['Estudar de 9 às 11 e 7', '09:00', 'Estudar'],
    ['Estudar das 9 até 11 e 7', '09:00', 'Estudar'],
    ['Estudar das 9 a 11 e 7 minutos na biblioteca', '09:00', 'Estudar na biblioteca'],
  ] as const)('keeps bare minute numbers before a schedule boundary or minute unit in %s', (input, time, title) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBe(time)
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(title)
  })

  it.each([
    'Almoçar ao meio-dia e 7',
    'Almoçar ao meio-dia e 7 hoje',
    'Almoçar das 11 ao meio-dia e 7',
    'Almoçar das 11 ao meio-dia e 7 hoje',
    'Estudar de 9 ao meio-dia e 7',
  ] as const)('refuses noon and noon range ends before a bare numeric offset in %s', (input) => {
    expect(readHabitPhrase(input, 'pt-BR').dueTime).toBeNull()
    expect(getHabitPhraseTitle(input, 'pt-BR')).toBe(input)
  })
})
