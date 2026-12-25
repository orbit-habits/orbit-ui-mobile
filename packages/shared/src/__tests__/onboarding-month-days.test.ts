import { createTranslator } from 'use-intl/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { createOnboardingDraftState, type OnboardingDraftState } from '../stores/onboarding-draft'
import { buildOnboardingHabitInput, buildOnboardingScheduleFromPhrase, changeOnboardingScheduleMode, isOnboardingHabitDueToday } from '../utils/onboarding'
import { formatOnboardingCadence, resumeOnboardingFromDraft } from '../utils/onboarding-guided'

const PHRASE = 'Pagar aluguel todo dia 5'
const schedule = buildOnboardingScheduleFromPhrase(PHRASE, 'pt-BR', true)
const input = buildOnboardingHabitInput({ sentence: PHRASE, locale: 'pt-BR', emoji: '', reminderEnabled: false, schedule })
const pt = createTranslator({ locale: 'pt-BR', messages: ptBR })
const english = createTranslator({ locale: 'en', messages: en })

describe('a first habit on a day of the month', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 24, 12)) })
  afterEach(() => { vi.useRealTimers() })

  it('sends the day to the API, so the habit does not repeat on the day it was made', () => {
    expect(input).toMatchObject({ frequencyUnit: 'Month', frequencyQuantity: 1, monthDays: [5] })
  })

  it('says the day in the sentence, with and without the time', () => {
    const format = { translate: (key: string, values?: Record<string, string | number>) => pt(key as never, values as never), locale: 'pt-BR', displayTime: (time: string | null | undefined) => time ?? '' }
    expect(formatOnboardingCadence(schedule, false, format)).toBe('todo dia 5')
    expect(formatOnboardingCadence({ ...schedule, dueTime: '09:00' }, true, format)).toBe('todo dia 5 às 09:00')
    expect(formatOnboardingCadence(schedule, false, { ...format, locale: 'en', translate: (key, values) => english(key as never, values as never) })).toBe('on the 5th')
  })

  it('is due only on that day of the account', () => {
    expect(isOnboardingHabitDueToday(schedule, new Date('2026-12-24T12:00:00Z'), 'America/Sao_Paulo')).toBe(false)
    expect(isOnboardingHabitDueToday(schedule, new Date('2027-01-05T12:00:00Z'), 'America/Sao_Paulo')).toBe(true)
  })

  it('loses the day when the person chooses another repeat', () => {
    expect(changeOnboardingScheduleMode(schedule, 'flexible').monthDays).toBeUndefined()
    expect(changeOnboardingScheduleMode(schedule, 'oneTime').monthDays).toBeUndefined()
    expect(changeOnboardingScheduleMode(schedule, 'interval').monthDays).toEqual([5])
  })

  it('starts on the next day 5 for a person with no account, because that request takes no days of the month', () => {
    const store = createStore<OnboardingDraftState>()((set, get) => createOnboardingDraftState(set, get))
    store.getState().bufferHabit(input)
    const [habit] = store.getState().buildApplyPayload().habits
    expect(habit).toMatchObject({ frequencyUnit: 'Month', dueDate: '2027-01-05' })
    expect(habit).not.toHaveProperty('monthDays')
    expect(resumeOnboardingFromDraft(habit, new Date('2026-12-24T12:00:00Z'), 'America/Sao_Paulo')?.dueToday).toBe(false)
    store.getState().replaceHabit(0, { ...input, title: 'Aluguel' })
    expect(store.getState().habits[0]).toMatchObject({ title: 'Aluguel', dueDate: '2027-01-05' })
  })
})
