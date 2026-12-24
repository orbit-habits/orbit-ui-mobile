import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import {
  formatCalendarSyncRecurrenceLabel,
  formatCalendarSyncRecurrenceWords,
  type CalendarSyncTranslationAdapter,
} from '../utils/calendar-sync'

const adapter: CalendarSyncTranslationAdapter = {
  translate: (key) => key,
  pluralize: (text) => text,
}

describe('formatCalendarSyncRecurrenceLabel', () => {
  it('returns an empty label for no rule or an unknown frequency', () => {
    expect(formatCalendarSyncRecurrenceLabel(null, adapter)).toBe('')
    expect(formatCalendarSyncRecurrenceLabel('FREQ=HOURLY', adapter)).toBe('')
  })

  it('labels daily recurrences, singular and with an interval', () => {
    expect(formatCalendarSyncRecurrenceLabel('FREQ=DAILY', adapter)).toBe('calendar.recurrenceDaily')
    expect(formatCalendarSyncRecurrenceLabel('FREQ=DAILY;INTERVAL=3', adapter)).toBe(
      'calendar.recurrenceEveryNDays',
    )
  })

  it('labels weekly recurrences by day list and interval', () => {
    expect(formatCalendarSyncRecurrenceLabel('FREQ=WEEKLY', adapter)).toBe('calendar.recurrenceWeekly')
    expect(formatCalendarSyncRecurrenceLabel('FREQ=WEEKLY;BYDAY=MO,WE', adapter)).toBe(
      'calendar.recurrenceWeeklyDays',
    )
    expect(formatCalendarSyncRecurrenceLabel('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', adapter)).toBe(
      'calendar.recurrenceEveryNWeeks (dates.daysAbbreviated.monday)',
    )
    expect(formatCalendarSyncRecurrenceLabel('FREQ=WEEKLY;INTERVAL=2', adapter)).toBe(
      'calendar.recurrenceEveryNWeeks',
    )
  })

  it.each([
    ['pt-BR', ptBR, 'Semanal (ter., qui.)'],
    ['en', en, 'Weekly (Tue, Thu)'],
  ] as const)('names the days of the week in %s, never the codes of the rule', (_locale, messages, label) => {
    const translate = (key: string, values: Record<string, unknown> = {}) => {
      const text = key.split('.').reduce<unknown>((part, name) => (part as Record<string, unknown>)[name], messages) as string
      return text.replace('{days}', String(values.days))
    }
    expect(formatCalendarSyncRecurrenceLabel('RRULE:FREQ=WEEKLY;BYDAY=TU,TH', { ...adapter, translate })).toBe(label)
  })

  it('labels monthly and yearly recurrences', () => {
    expect(formatCalendarSyncRecurrenceLabel('FREQ=MONTHLY', adapter)).toBe('calendar.recurrenceMonthly')
    expect(formatCalendarSyncRecurrenceLabel('FREQ=MONTHLY;INTERVAL=4', adapter)).toBe(
      'calendar.recurrenceEveryNMonths',
    )
    expect(formatCalendarSyncRecurrenceLabel('FREQ=YEARLY', adapter)).toBe('calendar.recurrenceYearly')
  })
})

describe('formatCalendarSyncRecurrenceWords', () => {
  const wordsFor = (locale: string, messages: typeof en | typeof ptBR) => {
    const translate = (key: string, values: Record<string, unknown> = {}) => {
      const text = key.split('.').reduce<unknown>((part, name) => (part as Record<string, unknown>)[name], messages) as string
      return text
        .replace(/\{masculine, select, yes \{([^}]*)\} other \{([^}]*)\}\}/, (_, yes: string, other: string) => (values.masculine === 'yes' ? yes : other))
        .replace('{days}', String(values.days))
        .replace('{day}', String(values.day))
    }
    return (rule: string | null) => formatCalendarSyncRecurrenceWords(rule, { translate, pluralize: (text) => text, locale })
  }

  it('returns an empty text for no rule', () => {
    expect(wordsFor('en', en)(null)).toBe('')
  })

  it.each([
    ['en', en, 'FREQ=WEEKLY;BYDAY=MO', 'every Monday'],
    ['en', en, 'RRULE:FREQ=WEEKLY;BYDAY=SU', 'every Sunday'],
    ['en', en, 'FREQ=WEEKLY;BYDAY=TU,TH', 'Tuesday and Thursday'],
    ['en', en, 'FREQ=WEEKLY;BYDAY=MO,WE,FR', 'Monday, Wednesday, and Friday'],
    ['pt-BR', ptBR, 'FREQ=WEEKLY;BYDAY=TU', 'toda terça'],
    ['pt-BR', ptBR, 'FREQ=WEEKLY;BYDAY=SA', 'todo sábado'],
    ['pt-BR', ptBR, 'FREQ=WEEKLY;BYDAY=SU', 'todo domingo'],
    ['pt-BR', ptBR, 'FREQ=WEEKLY;BYDAY=TU,TH', 'terça e quinta'],
    ['pt-BR', ptBR, 'FREQ=WEEKLY;BYDAY=MO,WE,FR', 'segunda, quarta e sexta'],
  ] as const)('says %s rule %s in words', (locale, messages, rule, words) => {
    expect(wordsFor(locale, messages)(rule)).toBe(words)
  })

  it.each([
    ['a rule with no weekday', 'FREQ=WEEKLY', 'Weekly'],
    ['a rule with an interval above one', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', '{n, plural, one {Every # week} other {Every # weeks}} (Mon)'],
    ['a daily rule', 'FREQ=DAILY', 'Daily'],
    ['a monthly rule', 'FREQ=MONTHLY', 'Monthly'],
  ])('keeps the label of the rule for %s', (_name, rule, label) => {
    const words = wordsFor('en', en)(rule)
    expect(words).toBe(label)
    expect(words).toBe(formatCalendarSyncRecurrenceLabel(rule, { ...adapter, translate: (key, values = {}) => (key.split('.').reduce<unknown>((part, name) => (part as Record<string, unknown>)[name], en) as string).replace('{days}', String(values.days)).replace('{count}', String(values.count)) }))
  })
})
