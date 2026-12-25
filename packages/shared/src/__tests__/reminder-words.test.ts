import { createTranslator } from 'use-intl/core'
import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { formatHabitReminderLabel } from '../utils/habit-form-helpers'
import { describeReminderTimes } from '../utils/habit-sentence'

const translators = {
  en: createTranslator({ locale: 'en', messages: en }),
  'pt-BR': createTranslator({ locale: 'pt-BR', messages: ptBR }),
}
const translatorOf = (locale: keyof typeof translators) => (key: string, values?: Record<string, string | number>) => translators[locale](key as never, values as never)

describe('the words of a reminder time', () => {
  it.each([
    ['en', -15, '15 minutes after'], ['en', -1, '1 minute after'], ['en', -60, '1 hour after'], ['en', -2880, '2 days after'], ['en', 15, '15 minutes before'],
    ['pt-BR', -15, '15 minutos depois'], ['pt-BR', -60, '1 hora depois'], ['pt-BR', -1440, '1 dia depois'], ['pt-BR', 60, '1 hora antes'],
  ] as const)('says in the sentence, in %s, for %i minutes: %s', (locale, minutes, words) => {
    expect(describeReminderTimes([minutes], translatorOf(locale), (items) => items.join(', '))).toBe(words)
  })

  it.each([
    ['en', 90, '90 min before'], ['en', 180, '3 hours before'], ['en', -20, '20 min after'], ['en', -120, '2 hours after'], ['en', 1500, '25 hours before'], ['en', -1440, '1 day after'],
    ['pt-BR', 90, '90 min antes'], ['pt-BR', -20, '20 min depois'], ['pt-BR', -120, '2 horas depois'], ['pt-BR', 2880, '2 dias antes'],
  ] as const)('says on the form chip, in %s, for %i minutes: %s', (locale, minutes, words) => {
    expect(formatHabitReminderLabel(minutes, translatorOf(locale))).toBe(words)
  })
})
