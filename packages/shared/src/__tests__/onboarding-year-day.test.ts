import { describe, expect, it } from 'vitest'
import { formatOnboardingCadence, onboardingScheduleFromSaved } from '../utils/onboarding-guided'
import {
  buildOnboardingHabitInput,
  buildOnboardingProposal,
  buildOnboardingScheduleFromPhrase,
  changeOnboardingScheduleMode,
  getOnboardingScheduleMode,
  isOnboardingHabitDueToday,
  toggleOnboardingScheduleDay,
} from '../utils/onboarding'
import { onboardingSuggestionReducer, createOnboardingSuggestionState } from '../utils/onboarding-suggestion'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

// WHY: the first steps save a yearly bill ("todo dia 30 de janeiro pagar IPVA") once a year from its date, as the create flow does since #3221. https://github.com/orbit-habits/orbit-tickets/issues/3232
const TODAY = '2026-12-28'

function formatFor(words: typeof en, locale: string) {
  const translate = (key: string, values?: Record<string, string | number>) => {
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], words) as string
    return text.replace(/\{(\w+)\}/gu, (_, name: string) => String(values?.[name] ?? ''))
  }
  return { translate, locale, displayTime: (time: string | null | undefined) => time ?? '' }
}

describe('a yearly day in the first steps', () => {
  const ipva = buildOnboardingScheduleFromPhrase('todo dia 30 de janeiro pagar IPVA', 'pt-BR', TODAY)

  it('saves the name without the date, once a year from the next 30 January', () => {
    expect(buildOnboardingHabitInput({ sentence: 'todo dia 30 de janeiro pagar IPVA', locale: 'pt-BR', emoji: '', reminderEnabled: false, schedule: ipva }))
      .toMatchObject({ title: 'pagar IPVA', frequencyUnit: 'Year', frequencyQuantity: 1, dueDate: '2027-01-30' })
  })

  it('says the date in the sentence, with and without a time', () => {
    expect(formatOnboardingCadence(ipva, false, formatFor(ptBR, 'pt-BR'))).toBe('todo ano em 30 de janeiro')
    const timed = buildOnboardingScheduleFromPhrase('every January 30 at 9am renew the car tax', 'en', TODAY)
    expect(formatOnboardingCadence(timed, true, formatFor(en, 'en'))).toBe('every year on January 30 at 09:00')
  })

  it('opens as a repeat every so often, and keeps its date while it stays one', () => {
    expect(getOnboardingScheduleMode(ipva)).toBe('interval')
    expect(changeOnboardingScheduleMode(ipva, 'interval').dueDate).toBe('2027-01-30')
  })

  it('drops its date when the person picks another shape', () => {
    expect(changeOnboardingScheduleMode(ipva, 'fixed').dueDate).toBeUndefined()
    expect(changeOnboardingScheduleMode(ipva, 'flexible').dueDate).toBeUndefined()
    expect(changeOnboardingScheduleMode(ipva, 'oneTime').dueDate).toBeUndefined()
    expect(toggleOnboardingScheduleDay(ipva, 'Monday').dueDate).toBeUndefined()
    const state = createOnboardingSuggestionState(ipva)
    expect(onboardingSuggestionReducer(state, { type: 'edit', edit: { kind: 'frequencyUnit', frequencyUnit: 'Month' } }).schedule.dueDate).toBeUndefined()
    expect(onboardingSuggestionReducer(state, { type: 'edit', edit: { kind: 'frequencyUnit', frequencyUnit: 'Year' } }).schedule.dueDate).toBe('2027-01-30')
    expect(buildOnboardingHabitInput({ sentence: 'pagar IPVA', locale: 'pt-BR', emoji: '', reminderEnabled: false, schedule: changeOnboardingScheduleMode(ipva, 'oneTime') }).dueDate).toBeUndefined()
  })

  it('is due on its date only', () => {
    expect(isOnboardingHabitDueToday(ipva, new Date('2026-12-28T12:00:00Z'), 'UTC')).toBe(false)
    expect(isOnboardingHabitDueToday(ipva, new Date('2027-01-30T12:00:00Z'), 'UTC')).toBe(true)
  })

  it('keeps the typed date over a proposal of Orbit', () => {
    const proposal = buildOnboardingProposal({ emoji: '🚗', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }, 'todo dia 30 de janeiro pagar IPVA', 'pt-BR', TODAY)
    expect(proposal.schedule).toMatchObject({ frequencyUnit: 'Year', dueDate: '2027-01-30' })
  })

  it('reads its date back from a saved habit', () => {
    expect(onboardingScheduleFromSaved({ frequencyUnit: 'Year', frequencyQuantity: 1, dueDate: '2027-01-30' })).toMatchObject({ frequencyUnit: 'Year', dueDate: '2027-01-30' })
    expect(onboardingScheduleFromSaved({ frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2027-01-30' }).dueDate).toBeUndefined()
  })
})
