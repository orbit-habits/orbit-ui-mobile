import { describe, expect, it, vi } from 'vitest'
import { IntlMessageFormat } from 'intl-messageformat'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { readHabitPhrase, readTypedHabitPhrase } from '../utils/habit-phrase-parser'
import { buildCreateHabitRequest, buildUpdateHabitRequest } from '../utils/habit-request-builders'
import {
  EMPTY_HABIT_FORM_PROPOSAL,
  HABIT_REMINDER_PRESETS,
  applyHabitDayCorrection,
  applyHabitPhraseRead,
  applyHabitQuantityCorrection,
  buildHabitAstraFallbackCopy,
  buildHabitDaysList,
  buildHabitFrequencyUnits,
  buildHabitUnderstandingLabels,
  buildHabitUnderstandingSentence,
  clearHabitFormProposalSection,
  createHabitFormController,
  createHabitPhraseOwnershipStore,
  createHabitFormSuggestionRevision,
  formatHabitReminderLabel,
  formatHabitTimeInput,
  getHabitDisplayStartDate,
  getHabitFormFlags,
  habitFeaturePlan,
  hasHabitFormProposal,
  isHabitAstraLimitReached,
  normalizeHabitFormData,
  releaseHabitPhraseOwnership,
  reportRefusedHabitSave,
  requestHabitFormProposal,
  shouldShowHabitAstraFallback,
  validateHabitFormInput,
} from '../utils/habit-form-helpers'
import {
  filterHabitEmojiCategories,
  HABIT_EMOJI_CATEGORIES,
  HABIT_EMOJI_OPTIONS,
} from '../utils/habit-emoji-options'

describe('habit form helpers', () => {
  it('states a refused save on the guided summary, and in a toast on the full form unless a field already shows it', () => {
    const refusalTarget = (guided: boolean, invalidField: 'itemType' | 'datePhrase' | null = null) => ({
      guided,
      showSaveError: vi.fn<(message: string) => void>(),
      getFieldState: (field: 'itemType' | 'datePhrase') => ({ invalid: field === invalidField }),
      showError: vi.fn<(message: string) => void>(),
    })
    const guided = refusalTarget(true, 'itemType')
    reportRefusedHabitSave('Pick a start day', guided)
    expect(guided.showSaveError).toHaveBeenCalledExactlyOnceWith('Pick a start day')
    expect(guided.showError).not.toHaveBeenCalled()

    const fullForm = refusalTarget(false)
    reportRefusedHabitSave('Pick a start day', fullForm)
    expect(fullForm.showError).toHaveBeenCalledExactlyOnceWith('Pick a start day')
    expect(fullForm.showSaveError).not.toHaveBeenCalled()

    for (const field of ['itemType', 'datePhrase'] as const) {
      const fieldShowsIt = refusalTarget(false, field)
      reportRefusedHabitSave('Pick a start day', fieldShowsIt)
      expect(fieldShowsIt.showError).not.toHaveBeenCalled()
      expect(fieldShowsIt.showSaveError).not.toHaveBeenCalled()
    }
  })

  it('tells a subscriber about each ownership write until it leaves', () => {
    const store = createHabitPhraseOwnershipStore()
    const listener = vi.fn()
    const leave = store.subscribe(listener)
    store.write({ cadence: false, dueTime: false, chose: { emoji: true } })
    expect(store.read().chose).toEqual({ emoji: true })
    leave()
    store.write({ cadence: false, dueTime: false })
    expect(listener).toHaveBeenCalledOnce()
  })

  it.each([false, true])('routes weekly recurrence through cadence ownership with General lock %s', (lockedGeneral) => {
    const values = normalizeHabitFormData({ itemType: 'habit', title: 'Read', description: 'Retain this', dueDate: '2026-10-20', endDate: '2026-12-01', dueTime: '08:00', frequencyUnit: 'Month', frequencyQuantity: 3, intervalWeeks: 4, days: ['Monday'], isFlexible: true })
    let ownership = { cadence: true, dueTime: true }
    const controller = createHabitFormController({ action: undefined, atLimit: true, lockedGeneral, target: {
      getOwnership: () => ownership,
      setOwnership: (next) => { ownership = next },
      updateProposal: () => {},
      setOneTime: () => {}, setFlexible: () => {}, setGeneral: () => {}, toggleDay: () => {},
      setRecurring: () => { values.isFlexible = false },
      setField: (field, value) => { Object.assign(values, { [field]: value }) },
    } })
    controller.setRecurrence({ unit: 'Week', quantity: 1, days: [], flexible: false, intervalWeeks: 1, monthDays: [] })
    expect(values).toMatchObject({ title: 'Read', description: 'Retain this', dueDate: '2026-10-20', endDate: '2026-12-01', dueTime: '08:00' })
    if (lockedGeneral) {
      expect(values).toMatchObject({ frequencyUnit: 'Month', frequencyQuantity: 3, intervalWeeks: 4, days: ['Monday'], isFlexible: true })
      expect(ownership.cadence).toBe(true)
    } else {
      expect(values).toMatchObject({ frequencyUnit: 'Week', frequencyQuantity: 1, intervalWeeks: 1, days: [], isFlexible: false })
      expect(ownership).toEqual({ cadence: false, dueTime: true, chose: { cadence: true } })
      expect(buildCreateHabitRequest(values, [], [], [], [])).toMatchObject({ frequencyUnit: 'Week', frequencyQuantity: 1, startDate: '2026-10-20', endDate: '2026-12-01' })
      expect(buildHabitUnderstandingSentence([], [], false, 'Week', 1, '', 'en', (key) => key)).toBe('habits.form.understoodEveryWeek')
    }
  })

  it.each([
    ['2026-08-20', '2026-08-20'],
    ['2026-08-28', '2026-08-28'],
    [undefined, '2026-08-29T00:30:00Z'],
  ])('resolves display start date %s without converting the API calendar day', (startDate, expected) => {
    expect(getHabitDisplayStartDate({
      startDate,
      createdAtUtc: '2026-08-29T00:30:00Z',
    })).toBe(expected)
  })

  it.each([
    ['Escolher aneis corretos', 'pt-BR'],
    ['Get ready for the run', 'en'],
  ] as const)('leaves an empty emoji empty through phrase application and creation for %s', (title, locale) => {
    const values = normalizeHabitFormData({ title })
    applyHabitPhraseRead(true, readHabitPhrase(title, locale), false, { cadence: false, dueTime: false }, {
      setOneTime: vi.fn(), setRecurring: vi.fn(), setFlexible: vi.fn(), setGeneral: vi.fn(),
      setField: (field, value) => { Object.assign(values, { [field]: value }) },
    })
    expect(values.emoji).toBe('')
    expect(buildCreateHabitRequest(values, [], [], [], [])).not.toHaveProperty('emoji')
  })

  it.each([
    ['Escolher aneis corretos', 'pt-BR'],
    ['Get ready for the run', 'en'],
  ] as const)('preserves a stored emoji and its explicit removal while parsing %s', (title, locale) => {
    const values = normalizeHabitFormData({ title, emoji: '🌱' })
    const target = {
      setOneTime: vi.fn(), setRecurring: vi.fn(), setFlexible: vi.fn(), setGeneral: vi.fn(),
      setField: (field: string, value: string | number | string[] | number[]) => { Object.assign(values, { [field]: value }) },
    }
    const read = readHabitPhrase(title, locale)
    applyHabitPhraseRead(true, read, false, { cadence: false, dueTime: false }, target)
    expect(buildCreateHabitRequest(values, [], [], [], []).emoji).toBe('🌱')
    expect(buildUpdateHabitRequest(values, true, '', [], []).emoji).toBe('🌱')

    values.emoji = ''
    applyHabitPhraseRead(true, read, false, { cadence: false, dueTime: false }, target)
    expect(values.emoji).toBe('')
    expect(buildCreateHabitRequest(values, [], [], [], [])).not.toHaveProperty('emoji')
    expect(buildUpdateHabitRequest(values, true, '', [], []).emoji).toBeNull()
  })

  it('normalizes missing habit form values', () => {
    expect(normalizeHabitFormData({ title: 'Exercise' })).toMatchObject({
      title: 'Exercise',
      description: '',
      emoji: '',
      frequencyUnit: null,
      frequencyQuantity: null,
      days: [],
      dueDate: '',
      dueTime: '',
      dueEndTime: '',
      endDate: '',
      reminderEnabled: false,
      scheduledReminders: [],
      slipAlertEnabled: false,
      checklistItems: [],
    })
  })

  it('filters habit emoji categories by habit-focused keywords', () => {
    const results = filterHabitEmojiCategories('run')
    const emojis = results.flatMap((category) => category.emojis)

    expect(HABIT_EMOJI_OPTIONS.length).toBeGreaterThan(100)
    expect(emojis).toContain('🏃')
    expect(emojis).toContain('🏃‍♀️')
  })

  it('filters habit emojis by Portuguese names without accents', () => {
    const runResults = filterHabitEmojiCategories('corrida')
    const dogResults = filterHabitEmojiCategories('cão')

    expect(runResults.flatMap((category) => category.emojis)).toContain('🏃')
    expect(dogResults.flatMap((category) => category.emojis)).toContain('🐶')
  })

  it('keeps animal emojis out of the nature category', () => {
    const natureCategory = HABIT_EMOJI_CATEGORIES.find((category) => category.id === 'nature')
    const animalsCategory = HABIT_EMOJI_CATEGORIES.find((category) => category.id === 'animals')

    expect(natureCategory?.emojis).not.toContain('🐶')
    expect(animalsCategory?.emojis).toContain('🐶')
  })

  it('derives display flags for one-time, recurring, and general habits', () => {
    expect(
      getHabitFormFlags(
        normalizeHabitFormData({
          title: 'One-time',
        }),
      ),
    ).toMatchObject({
      isOneTime: true,
      isRecurring: false,
      showDayPicker: false,
      showEndDate: false,
    })

    expect(
      getHabitFormFlags(
        normalizeHabitFormData({
          title: 'Recurring',
          frequencyUnit: 'Day',
          frequencyQuantity: 1,
        }),
      ),
    ).toMatchObject({
      isOneTime: false,
      isRecurring: true,
      showDayPicker: true,
      showEndDate: true,
    })

    expect(
      getHabitFormFlags(
        normalizeHabitFormData({
          title: 'General',
          isGeneral: true,
          frequencyUnit: 'Week',
        }),
      ),
    ).toMatchObject({
      isGeneral: true,
      isRecurring: false,
      showEndDate: false,
    })
  })

  it('builds localized day lists and frequency units', () => {
    const translations = {
      monday: 'Mon',
      tuesday: 'Tue',
      wednesday: 'Wed',
      thursday: 'Thu',
      friday: 'Fri',
      saturday: 'Sat',
      sunday: 'Sun',
      mondayLong: 'Monday',
      tuesdayLong: 'Tuesday',
      wednesdayLong: 'Wednesday',
      thursdayLong: 'Thursday',
      fridayLong: 'Friday',
      saturdayLong: 'Saturday',
      sundayLong: 'Sunday',
      unitDay: 'Day',
      unitWeek: 'Week',
      unitMonth: 'Month',
      unitYear: 'Year',
    }

    expect(buildHabitDaysList(translations).map((day) => day.value)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ])
    expect(buildHabitDaysList(translations)[0]).toEqual({
      value: 'Monday',
      label: 'Mon',
      accessibleLabel: 'Monday',
    })
    expect(buildHabitDaysList({
      ...translations,
      monday: 'Seg',
      mondayLong: 'Segunda-feira',
    })[0]).toEqual({
      value: 'Monday',
      label: 'Seg',
      accessibleLabel: 'Segunda-feira',
    })
    expect(buildHabitDaysList(translations, 0).map((day) => day.value)).toEqual([
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ])
    expect(buildHabitFrequencyUnits(translations)).toEqual([
      { value: 'Day', label: 'Day' },
      { value: 'Week', label: 'Week' },
      { value: 'Month', label: 'Month' },
      { value: 'Year', label: 'Year' },
    ])
  })

  it('formats time input into hh:mm', () => {
    expect(formatHabitTimeInput('1234')).toBe('12:34')
    expect(formatHabitTimeInput('12a3b4')).toBe('12:34')
    expect(formatHabitTimeInput('12345')).toBe('12:34')
  })

  it('exports the expected reminder presets', () => {
    expect(HABIT_REMINDER_PRESETS[0]).toEqual({
      value: 0,
      key: 'habits.form.reminderAtTime',
    })
    expect(HABIT_REMINDER_PRESETS.at(-1)).toEqual({
      value: 1440,
      key: 'habits.form.reminder1day',
    })
  })

  it('applies a time-only phrase as a one-time schedule', () => {
    const calls: string[] = []
    const fields: Record<string, string | number | string[] | number[]> = {}

    const ownership = applyHabitPhraseRead(true, {
      cadence: null,
      days: [],
      monthDays: [],
      frequencyQuantity: null,
      intervalWeeks: null,
      dueTime: '15:00',
      consumed: [],
    }, false, { cadence: false, dueTime: false }, {
      setOneTime: () => calls.push('one-time'),
      setRecurring: () => calls.push('recurring'),
      setFlexible: () => calls.push('flexible'),
      setGeneral: () => calls.push('general'),
      setField: (field, value) => { fields[field] = value },
    })

    expect(calls).toEqual([])
    expect(fields).toEqual({ dueTime: '15:00' })
    expect(ownership).toEqual({ cadence: false, dueTime: true })
  })

  it('preserves a locked General schedule during phrase application', () => {
    const calls: string[] = []
    const fields: Record<string, string | number | string[] | number[]> = {}

    const ownership = applyHabitPhraseRead(true, {
      cadence: 'fixed',
      days: ['Monday'],
      monthDays: [],
      frequencyQuantity: null,
      intervalWeeks: null,
      dueTime: '08:00',
      consumed: [],
    }, true, { cadence: false, dueTime: false }, {
      setOneTime: () => calls.push('one-time'),
      setRecurring: () => calls.push('recurring'),
      setFlexible: () => calls.push('flexible'),
      setGeneral: () => calls.push('general'),
      setField: (field, value) => { fields[field] = value },
    })

    expect(calls).toEqual(['general'])
    expect(fields).toEqual({})
    expect(ownership).toEqual({ cadence: true, dueTime: true })
  })

  it('builds truthful daily, fixed-day, flexible, and time-only summaries', () => {
    const translate = (key: string, values?: Record<string, string | number>) =>
      key === 'dates.weekdaySchedule.single.monday' ? 'Monday' : `${key}:${JSON.stringify(values ?? {})}`
    const days = [{ value: 'Monday', label: 'Monday' }]

    expect(buildHabitUnderstandingSentence([], days, false, 'Day', 1, '', 'en', translate))
      .toBe('habits.form.understoodDaily:{}')
    expect(buildHabitUnderstandingSentence(['Monday'], days, false, 'Day', 1, '08:00', 'en', translate))
      .toBe('habits.form.understoodDayAt:{"days":"Monday","time":"08:00"}')
    expect(buildHabitUnderstandingSentence([], days, true, 'Week', 3, '09:00', 'en', translate))
      .toBe('habits.form.understoodCountAt:{"count":3,"time":"09:00"}')
    expect(buildHabitUnderstandingSentence([], days, false, null, 3, '15:00', 'en', translate))
      .toBe('habits.form.understoodTime:{"time":"15:00"}')
  })

  it.each([
    ['Sunday', 'todo domingo'], ['Monday', 'toda segunda'],
    ['Tuesday', 'toda terça'], ['Wednesday', 'toda quarta'],
    ['Thursday', 'toda quinta'], ['Friday', 'toda sexta'],
    ['Saturday', 'todo sábado'], ['Saturday,Sunday', 'aos sábados e domingos'],
  ])('uses the weekday article in the habit summary for %s', (selected, expected) => {
    const translate = (key: string, values?: Record<string, string | number>) => {
      const message = key.split('.').reduce<unknown>((current, part) => Reflect.get(current as object, part), ptBR) as string
      return String(new IntlMessageFormat(message, 'pt-BR').format(values))
    }
    const days = selected.split(',')
    const options = days.map((value) => ({ value, label: value }))
    const sentence = buildHabitUnderstandingSentence(days, options, false, 'Day', 1, '', 'pt-BR', translate)
    expect(sentence).not.toMatch(/toda (sábado|domingo)|todo (segunda|terça|quarta|quinta|sexta)/)
    expect(sentence).toBe(expected)
  })

  it('formats singular and multi-day pt-BR schedules naturally', () => {
    const translate = (key: string, values?: Record<string, string | number>) => {
      const message = key.split('.').reduce<unknown>((current, part) => Reflect.get(current as object, part), ptBR) as string
      return String(new IntlMessageFormat(message, 'pt-BR').format(values))
    }
    const days = [
      { value: 'Monday', label: 'Seg' },
      { value: 'Wednesday', label: 'Qua' },
      { value: 'Friday', label: 'Sex' },
    ]

    expect(buildHabitUnderstandingSentence(['Monday'], days, false, 'Day', 1, '', 'pt-BR', translate))
      .toBe('toda segunda')
    expect(buildHabitUnderstandingSentence(['Monday'], days, false, 'Day', 1, '08:00', 'pt-BR', translate))
      .toBe('toda segunda às 08:00')
    expect(buildHabitUnderstandingSentence(['Monday', 'Wednesday', 'Friday'], days, false, 'Day', 1, '', 'pt-BR', translate))
      .toBe('às segundas, quartas e sextas')
    expect(buildHabitUnderstandingSentence(['Monday', 'Wednesday', 'Friday'], days, false, 'Day', 1, '08:00', 'pt-BR', translate))
      .toBe('às segundas, quartas e sextas às 08:00')
  })

  it.each([
    {
      locale: 'en',
      messages: en.habits.form,
      month: 'Every month',
      monthAt: 'Every month at 08:00',
      year: 'Every year',
      yearAt: 'Every year at 08:00',
      pluralMonth: 'Every 2 months',
      pluralMonthAt: 'Every 2 months at 08:00',
      pluralYear: 'Every 2 years',
      pluralYearAt: 'Every 2 years at 08:00',
    },
    {
      locale: 'pt-BR',
      messages: ptBR.habits.form,
      month: 'Todo mês',
      monthAt: 'Todo mês às 08:00',
      year: 'Todo ano',
      yearAt: 'Todo ano às 08:00',
      pluralMonth: 'A cada 2 meses',
      pluralMonthAt: 'A cada 2 meses às 08:00',
      pluralYear: 'A cada 2 anos',
      pluralYearAt: 'A cada 2 anos às 08:00',
    },
  ])('formats recurring Month and Year intervals in $locale', ({
    locale,
    messages,
    month,
    monthAt,
    year,
    yearAt,
    pluralMonth,
    pluralMonthAt,
    pluralYear,
    pluralYearAt,
  }) => {
    const translate = (key: string, values?: Record<string, string | number>) => {
      const message = messages[key.replace('habits.form.', '') as keyof typeof messages]
      return String(new IntlMessageFormat(message, locale).format(values))
    }

    expect(buildHabitUnderstandingSentence([], [], false, 'Month', 1, '', locale, translate))
      .toBe(month)
    expect(buildHabitUnderstandingSentence([], [], false, 'Month', 1, '08:00', locale, translate))
      .toBe(monthAt)
    expect(buildHabitUnderstandingSentence([], [], false, 'Year', 1, '', locale, translate))
      .toBe(year)
    expect(buildHabitUnderstandingSentence([], [], false, 'Year', 1, '08:00', locale, translate))
      .toBe(yearAt)
    expect(buildHabitUnderstandingSentence([], [], false, 'Month', 2, '', locale, translate))
      .toBe(pluralMonth)
    expect(buildHabitUnderstandingSentence([], [], false, 'Month', 2, '08:00', locale, translate))
      .toBe(pluralMonthAt)
    expect(buildHabitUnderstandingSentence([], [], false, 'Year', 2, '', locale, translate))
      .toBe(pluralYear)
    expect(buildHabitUnderstandingSentence([], [], false, 'Year', 2, '08:00', locale, translate))
      .toBe(pluralYearAt)
  })

  it.each([
    {
      locale: 'en',
      messages: en.habits.form,
      month: 'Once a month',
      monthAt: 'Once a month at 08:00',
      pluralMonth: '2 times a month',
      year: 'Once a year',
      yearAt: 'Once a year at 08:00',
      pluralYear: '2 times a year',
    },
    {
      locale: 'pt-BR',
      messages: ptBR.habits.form,
      month: 'Uma vez por mês',
      monthAt: 'Uma vez por mês às 08:00',
      pluralMonth: '2 vezes por mês',
      year: 'Uma vez por ano',
      yearAt: 'Uma vez por ano às 08:00',
      pluralYear: '2 vezes por ano',
    },
  ])('formats flexible Month and Year targets in $locale', ({
    locale,
    messages,
    month,
    monthAt,
    pluralMonth,
    year,
    yearAt,
    pluralYear,
  }) => {
    const translate = (key: string, values?: Record<string, string | number>) => {
      const message = messages[key.replace('habits.form.', '') as keyof typeof messages]
      return String(new IntlMessageFormat(message, locale).format(values))
    }

    expect(buildHabitUnderstandingSentence([], [], true, 'Month', 1, '', locale, translate)).toBe(month)
    expect(buildHabitUnderstandingSentence([], [], true, 'Month', 1, '08:00', locale, translate)).toBe(monthAt)
    expect(buildHabitUnderstandingSentence([], [], true, 'Month', 2, '', locale, translate)).toBe(pluralMonth)
    expect(buildHabitUnderstandingSentence([], [], true, 'Year', 1, '', locale, translate)).toBe(year)
    expect(buildHabitUnderstandingSentence([], [], true, 'Year', 1, '08:00', locale, translate)).toBe(yearAt)
    expect(buildHabitUnderstandingSentence([], [], true, 'Year', 2, '', locale, translate)).toBe(pluralYear)
  })

  it('tracks proposal visibility, Astra limits and reminder labels', () => {
    const proposal = { ...EMPTY_HABIT_FORM_PROPOSAL, checklist: true }
    const translate = (key: string) => key

    expect(hasHabitFormProposal(EMPTY_HABIT_FORM_PROPOSAL)).toBe(false)
    expect(hasHabitFormProposal(proposal)).toBe(true)
    expect(shouldShowHabitAstraFallback('Read', false, () => true, EMPTY_HABIT_FORM_PROPOSAL)).toBe(true)
    expect(shouldShowHabitAstraFallback('Read', false, () => true, proposal)).toBe(false)
    expect(shouldShowHabitAstraFallback('Read', true, () => true, EMPTY_HABIT_FORM_PROPOSAL)).toBe(false)
    expect(shouldShowHabitAstraFallback('  ', false, () => true, EMPTY_HABIT_FORM_PROPOSAL)).toBe(false)
    expect(shouldShowHabitAstraFallback('Read', false, undefined, EMPTY_HABIT_FORM_PROPOSAL)).toBe(false)
    expect(isHabitAstraLimitReached(4, 5)).toBe(false)
    expect(isHabitAstraLimitReached(5, 5)).toBe(true)
    expect(formatHabitReminderLabel(0, translate)).toBe('habits.form.reminderAtTime')
    expect(formatHabitReminderLabel(31, translate)).toBe('31 habits.form.reminderMinutes')
    expect(formatHabitReminderLabel(61, translate)).toBe('1 habits.form.reminderHour')
    expect(formatHabitReminderLabel(2880, translate)).toBe('2 habits.form.reminderDays')
  })

  it('centralizes proposal state and fallback copy', async () => {
    const proposal = { setup: true, checklist: true, subHabits: false, checklistItems: 2, subHabitItems: 0 }
    const translate = (key: string, values?: Record<string, string | number>) =>
      values ? `${key}:${JSON.stringify(values)}` : key
    const action = vi.fn(async () => proposal)

    expect(clearHabitFormProposalSection(proposal, 'setup')).toEqual({
      setup: false,
      checklist: true,
      subHabits: false,
      checklistItems: 2,
      subHabitItems: 0,
    })
    expect(clearHabitFormProposalSection(proposal, 'subHabits')).toBe(proposal)
    await expect(requestHabitFormProposal(action, false)).resolves.toBe(proposal)
    await expect(requestHabitFormProposal(action, true)).resolves.toBe(EMPTY_HABIT_FORM_PROPOSAL)
    await expect(requestHabitFormProposal(undefined, false)).resolves.toBe(EMPTY_HABIT_FORM_PROPOSAL)
    expect(action).toHaveBeenCalledOnce()
    expect(habitFeaturePlan(true)).toBe('pro')
    expect(habitFeaturePlan(false)).toBe('free')
    const labels = buildHabitUnderstandingLabels(translate)
    expect(labels).toMatchObject({
      field: 'habits.form.describe',
      repeatLess: 'habits.form.repeatLess',
      repeatMore: 'habits.form.repeatMore',
      proposed: 'habits.form.proposedByAstra',
    })
    expect(labels.count(3)).toBe('habits.form.timesAWeekCount:{"count":3}')
    expect(labels.repeat(2)).toBe('habits.form.repeatWeeks:{"count":2}')
    expect(buildHabitAstraFallbackCopy(translate, 5)).toEqual({
      limitMessage: 'habits.form.localReadLimit:{"allowance":5}',
      readingLabel: 'habits.form.astraReading',
      askLabel: 'habits.form.askAstra',
      costLabel: 'habits.form.askAstraCost:{"allowance":5}',
    })
  })

  it('centralizes day and quantity corrections', () => {
    const calls: string[] = []
    const fields: Record<string, unknown> = {}
    const target = {
      setRecurring: () => calls.push('recurring'),
      setFlexible: () => calls.push('flexible'),
      setGeneral: () => calls.push('general'),
      setField: (field: string, value: unknown) => { fields[field] = value },
    }

    expect(applyHabitDayCorrection(false, target)).toBe(true)
    expect(fields).toEqual({ frequencyUnit: 'Day', frequencyQuantity: 1 })
    expect(applyHabitQuantityCorrection(4, false, target)).toBe(true)
    expect(fields).toEqual({ frequencyUnit: 'Week', frequencyQuantity: 4 })
    expect(applyHabitDayCorrection(true, target)).toBe(false)
    expect(applyHabitQuantityCorrection(2, true, target)).toBe(false)
    expect(calls).toEqual(['recurring', 'flexible', 'general', 'general'])
  })

  it('releases only parser-owned fields', () => {
    const ownership = { cadence: true, dueTime: false }
    expect(releaseHabitPhraseOwnership(ownership, 'cadence')).toEqual({ cadence: false, dueTime: false })
    expect(releaseHabitPhraseOwnership(ownership, 'dueTime')).toBe(ownership)
  })

  it('keeps suggestion revisions monotonic and leaves obsolete proposal state untouched', async () => {
    const revision = createHabitFormSuggestionRevision()
    const requestRevision = revision.advance()
    expect(revision.isCurrent(requestRevision)).toBe(true)
    expect(revision.advance()).toBe(requestRevision + 1)
    expect(revision.isCurrent(requestRevision)).toBe(false)

    const updateProposal = vi.fn()
    const setOwnership = vi.fn()
    const controller = createHabitFormController({
      action: async () => null,
      atLimit: false,
      lockedGeneral: false,
      target: {
        getOwnership: () => ({ cadence: true, dueTime: true }),
        setOwnership,
        updateProposal,
        setOneTime: vi.fn(),
        setRecurring: vi.fn(),
        setFlexible: vi.fn(),
        setGeneral: vi.fn(),
        setField: vi.fn(),
        toggleDay: vi.fn(),
      },
    })

    await controller.askAstra()

    expect(setOwnership).not.toHaveBeenCalled()
    expect(updateProposal).not.toHaveBeenCalled()
  })

  it('coordinates form corrections and proposal ownership', async () => {
    const proposed = { setup: true, checklist: true, subHabits: true, checklistItems: 2, subHabitItems: 1 }
    let proposal = EMPTY_HABIT_FORM_PROPOSAL
    let ownership = { cadence: true, dueTime: true }
    const fields = new Map<string, { value: unknown; validate?: boolean }>()
    const setRecurring = vi.fn()
    const setFlexible = vi.fn()
    const setGeneral = vi.fn()
    const toggleDay = vi.fn()
    const controller = createHabitFormController({
      action: async () => proposed,
      atLimit: false,
      lockedGeneral: false,
      target: {
        getOwnership: () => ownership,
        setOwnership: (next) => { ownership = next },
        updateProposal: (update) => { proposal = update(proposal) },
        setOneTime: vi.fn(),
        setRecurring,
        setFlexible,
        setGeneral,
        setField: (field, value, validate) => fields.set(field, { value, validate }),
        toggleDay,
      },
    })

    await controller.askAstra()
    expect(proposal).toBe(proposed)
    expect(ownership).toEqual({ cadence: false, dueTime: false })

    ownership = { cadence: true, dueTime: true }
    controller.releaseDueTime()
    expect(ownership).toEqual({ cadence: true, dueTime: false })
    controller.readPhrase(true, {
      cadence: null,
      days: [],
      monthDays: [],
      frequencyQuantity: null,
      intervalWeeks: null,
      dueTime: '15:00',
      consumed: [],
    })
    expect(fields.get('dueTime')?.value).toBe('15:00')
    fields.set('dueEndTime', { value: '17:00', validate: false })
    controller.setDueTime('16:00')
    expect(fields.get('dueTime')?.value).toBe('16:00')
    expect(fields.get('dueEndTime')?.value).toBe('17:00')
    controller.clearDueTime()
    expect(fields.get('dueEndTime')?.value).toBe('')
    expect(fields.get('dueTime')?.value).toBe('')
    controller.toggleDay('Monday')
    expect(ownership.cadence).toBe(false)
    expect(setRecurring).toHaveBeenCalledOnce()
    expect(toggleDay).toHaveBeenCalledWith('Monday', false)
    expect(fields.get('frequencyUnit')?.value).toBe('Day')

    proposal = proposed
    controller.setQuantity(4)
    expect(setFlexible).toHaveBeenCalledOnce()
    expect(fields.get('frequencyUnit')?.value).toBe('Week')
    expect(fields.get('frequencyQuantity')?.value).toBe(4)
    expect(proposal.setup).toBe(false)

    ownership = { cadence: true, dueTime: true }
    controller.setIntervalWeeks(2)
    expect(ownership).toEqual({ cadence: false, dueTime: true, chose: { cadence: true } })
    expect(fields.get('intervalWeeks')?.value).toBe(2)

    proposal = proposed
    controller.setEmoji('🌱')
    expect(fields.get('emoji')?.value).toBe('🌱')
    expect(proposal).toEqual({
      setup: false,
      checklist: true,
      subHabits: true,
      checklistItems: 2,
      subHabitItems: 1,
    })
    controller.resolveChecklistProposal()
    controller.resolveSubHabitProposal()
    expect(proposal).toEqual(EMPTY_HABIT_FORM_PROPOSAL)
    proposal = proposed
    controller.setChecklistItems([{ text: 'Warm up', isChecked: false }])
    expect(fields.get('checklistItems')?.value).toEqual([
      { text: 'Warm up', isChecked: false },
    ])
    expect(proposal.checklist).toBe(false)

    proposal = proposed
    controller.resolveSetupProposal()
    expect(proposal.setup).toBe(false)
    controller.setTitle('Read')
    expect(proposal).toBe(EMPTY_HABIT_FORM_PROPOSAL)
    expect(fields.get('title')).toEqual({ value: 'Read', validate: true })
    controller.setReminderEnabled(true)
    controller.setSlipAlertEnabled(true)
    expect(fields.get('reminderEnabled')?.value).toBe(true)
    expect(fields.get('slipAlertEnabled')?.value).toBe(true)
    controller.clearProposal()
    expect(proposal).toBe(EMPTY_HABIT_FORM_PROPOSAL)
    expect(setGeneral).not.toHaveBeenCalled()
  })

  it('keeps fixed weekdays distinct from a flexible weekly count', () => {
    const state = {
      days: [] as string[],
      frequencyUnit: null as 'Day' | 'Week' | null,
      frequencyQuantity: null as number | null,
      isFlexible: false,
    }
    const controller = createHabitFormController({
      action: undefined,
      atLimit: false,
      lockedGeneral: false,
      target: {
        getOwnership: () => ({ cadence: false, dueTime: false }),
        setOwnership: vi.fn(),
        updateProposal: vi.fn(),
        setOneTime: vi.fn(),
        setRecurring: () => { state.isFlexible = false },
        setFlexible: () => { state.isFlexible = true },
        setGeneral: vi.fn(),
        setField: (field, value) => {
          if (field === 'days') state.days = value as string[]
          if (field === 'frequencyUnit') state.frequencyUnit = value as 'Day' | 'Week'
          if (field === 'frequencyQuantity') state.frequencyQuantity = value as number
        },
        toggleDay: (day) => {
          state.days = state.days.includes(day)
            ? state.days.filter((candidate) => candidate !== day)
            : [...state.days, day]
        },
      },
    })

    controller.setQuantity(3)
    expect(state).toMatchObject({
      days: [],
      frequencyUnit: 'Week',
      frequencyQuantity: 3,
      isFlexible: true,
    })

    controller.toggleDay('Wednesday')
    controller.toggleDay('Thursday')
    expect(state).toEqual({
      days: ['Wednesday', 'Thursday'],
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      isFlexible: false,
    })
  })

  it.each([
    {
      cadence: 'daily' as const,
      days: [],
      monthDays: [],
      frequencyQuantity: null,
      intervalWeeks: null,
      expectedMode: 'recurring',
      expectedFields: {
        intervalWeeks: 1,
        frequencyUnit: 'Day',
        frequencyQuantity: 1,
        days: [],
      },
    },
    {
      cadence: 'fixed' as const,
      days: ['Wednesday', 'Thursday'],
      monthDays: [],
      frequencyQuantity: null,
      intervalWeeks: 2,
      expectedMode: 'recurring',
      expectedFields: {
        intervalWeeks: 2,
        frequencyUnit: 'Day',
        frequencyQuantity: 1,
        days: ['Wednesday', 'Thursday'],
      },
    },
    {
      cadence: 'flexible' as const,
      days: [],
      monthDays: [],
      frequencyQuantity: 12,
      intervalWeeks: 3,
      expectedMode: 'flexible',
      expectedFields: {
        intervalWeeks: 3,
        frequencyUnit: 'Week',
        frequencyQuantity: 12,
        days: [],
      },
    },
  ])('applies $cadence phrase cadence without conflating its schedule intent', ({
    cadence,
    days,
    frequencyQuantity,
    intervalWeeks,
    expectedMode,
    expectedFields,
  }) => {
    const calls: string[] = []
    const fields: Record<string, string | number | string[] | number[]> = {}
    const ownership = applyHabitPhraseRead(true, {
      cadence,
      days,
      monthDays: [],
      frequencyQuantity,
      intervalWeeks,
      dueTime: null,
      consumed: [],
    }, false, { cadence: false, dueTime: true }, {
      setOneTime: () => calls.push('oneTime'),
      setRecurring: () => calls.push('recurring'),
      setFlexible: () => calls.push('flexible'),
      setGeneral: () => calls.push('general'),
      setField: (field, value) => { fields[field] = value },
    })

    expect(calls).toEqual([expectedMode])
    expect(fields).toEqual({ dueTime: '', ...expectedFields })
    expect(ownership).toEqual({ cadence: true, dueTime: true })
  })

  it.each([
    { phrase: 'Ler 10 minutos todo dia às 21h', locale: 'pt-BR' as const, messages: ptBR, sentence: 'todo dia às 21:00' },
    { phrase: 'Read 10 minutes every day at 21h', locale: 'en' as const, messages: en, sentence: 'every day at 21:00' },
  ])('keeps a daily phrase daily through the form, request, and understanding in $locale', ({ phrase, locale, messages, sentence }) => {
    const read = readHabitPhrase(phrase, locale)
    const fields: Record<string, string | number | string[] | number[]> = {}
    applyHabitPhraseRead(true, read, false, { cadence: false, dueTime: false }, {
      setOneTime: () => {},
      setRecurring: () => {},
      setFlexible: () => {},
      setGeneral: () => {},
      setField: (field, value) => { fields[field] = value },
    })

    expect(read).toMatchObject({ cadence: 'daily', dueTime: '21:00', days: [] })
    expect(fields).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, days: [], dueTime: '21:00' })
    const request = buildCreateHabitRequest(normalizeHabitFormData({
      title: phrase,
      frequencyUnit: fields.frequencyUnit as 'Day',
      frequencyQuantity: fields.frequencyQuantity as number,
      days: fields.days as string[],
      dueTime: fields.dueTime as string,
    }), [], [], [], [])
    expect(request).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '21:00' })
    expect(request.days).toBeUndefined()
    expect(buildHabitUnderstandingSentence(
      fields.days as string[], [], false, 'Day', 1, '21:00', locale,
      (key, values) => key === 'habits.form.understoodDailyAt'
        ? messages.habits.form.understoodDailyAt.replace('{time}', String(values?.time))
        : key,
    )).toBe(sentence)
    expect(buildHabitUnderstandingSentence(
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      [], false, 'Day', 1, '21:00', locale,
      (key, values) => key === 'habits.form.understoodDailyAt'
        ? messages.habits.form.understoodDailyAt.replace('{time}', String(values?.time))
        : key,
    )).toBe(sentence)
  })

  it('templates the repeat interval with the complete weekday summary', () => {
    const translate = (key: string, values?: Record<string, string | number>) => {
      const message = key.split('.').reduce<unknown>((current, part) => Reflect.get(current as object, part), en) as string
      return String(new IntlMessageFormat(message, 'en').format(values))
    }
    expect(buildHabitUnderstandingSentence(
      ['Wednesday', 'Thursday'],
      [{ value: 'Wednesday', label: 'Wednesday' }, { value: 'Thursday', label: 'Thursday' }],
      false, 'Day', 1, '', 'en', translate, 2,
    )).toBe('every Wednesday and Thursday, every 2 weeks')
  })

  it.each([false, true])('separates schedule mode selection from explicit cadence edits, flexible=%s', (flexible) => {
    let ownership = { cadence: true, dueTime: true }
    let proposal = { ...EMPTY_HABIT_FORM_PROPOSAL, setup: true }
    const setRecurring = vi.fn()
    const setFlexible = vi.fn()
    const setField = vi.fn()
    const invalidate = vi.fn()
    const controller = createHabitFormController({
      action: undefined, atLimit: false, lockedGeneral: null, onSuggestionContextChange: invalidate,
      target: {
        getOwnership: () => ownership, setOwnership: (next) => { ownership = next },
        updateProposal: (update) => { proposal = update(proposal) },
        setOneTime: vi.fn(), setRecurring, setFlexible, setGeneral: vi.fn(), setField, toggleDay: vi.fn(),
      },
    })
    controller.setScheduleMode(flexible)
    expect(setRecurring).toHaveBeenCalledTimes(flexible ? 0 : 1)
    expect(setFlexible).toHaveBeenCalledTimes(flexible ? 1 : 0)
    expect(setField).not.toHaveBeenCalled()
    expect(ownership).toEqual({ cadence: false, dueTime: true, chose: { cadence: true } })
    expect(proposal.setup).toBe(false)
    controller.setSchedule('Month', 2, flexible)
    expect(setField.mock.calls).toEqual([['frequencyUnit', 'Month'], ['frequencyQuantity', 2], ['days', []]])
    controller.setRecurrence({ unit: 'Week', quantity: 1, days: [], flexible, intervalWeeks: 1, monthDays: [] })
    expect(invalidate).not.toHaveBeenCalled()
  })

  it.each([
    { type: 'task' as const, general: false, owned: true, expected: { cadence: false, dueTime: true } },
    { type: 'habit' as const, general: true, owned: true, expected: { cadence: false, dueTime: false } },
    { type: 'habit' as const, general: false, owned: true, expected: { cadence: true, dueTime: true } },
    { type: 'habit' as const, general: false, owned: false, expected: { cadence: false, dueTime: false } },
  ])('reconciles $type General=$general phrase ownership without rewriting its draft, owned=$owned', ({ type, general, owned, expected }) => {
    let ownership = { cadence: owned, dueTime: owned }
    const setField = vi.fn()
    const setRecurring = vi.fn()
    const controller = createHabitFormController({
      action: undefined, atLimit: false, lockedGeneral: null,
      target: {
        getOwnership: () => ownership, setOwnership: (next) => { ownership = next }, updateProposal: vi.fn(),
        setOneTime: vi.fn(), setRecurring, setFlexible: vi.fn(), setGeneral: vi.fn(), setField, toggleDay: vi.fn(),
      },
    })
    controller.reconcilePhraseOwnership(readTypedHabitPhrase('Read every Monday at 09:00', 'en', type, general))
    expect(ownership).toEqual(expected)
    expect(setField).not.toHaveBeenCalled()
    expect(setRecurring).not.toHaveBeenCalled()
  })

  it('honors locked cadence and toggle overrides', async () => {
    let proposal = { setup: true, checklist: true, subHabits: true, checklistItems: 2, subHabitItems: 1 }
    const ownership = { cadence: false, dueTime: false }
    const action = vi.fn(async () => proposal)
    const onReminderEnabledChange = vi.fn()
    const onSlipAlertEnabledChange = vi.fn()
    const setGeneral = vi.fn()
    const setField = vi.fn()
    const toggleDay = vi.fn()
    const controller = createHabitFormController({
      action,
      atLimit: true,
      lockedGeneral: true,
      onReminderEnabledChange,
      onSlipAlertEnabledChange,
      target: {
        getOwnership: () => ownership,
        setOwnership: vi.fn(),
        updateProposal: (update) => { proposal = update(proposal) },
        setOneTime: vi.fn(),
        setRecurring: vi.fn(),
        setFlexible: vi.fn(),
        setGeneral,
        setField,
        toggleDay,
      },
    })

    await controller.askAstra()
    expect(action).not.toHaveBeenCalled()
    expect(proposal).toBe(EMPTY_HABIT_FORM_PROPOSAL)
    controller.toggleDay('Friday')
    controller.setQuantity(2)
    controller.setQuantity(3)
    controller.setIntervalWeeks(2)
    controller.setSchedule('Month', 4, true)
    controller.setScheduleMode(false)
    controller.setScheduleMode(true)
    expect(setGeneral).toHaveBeenCalledTimes(4)
    expect(toggleDay).not.toHaveBeenCalled()
    controller.setReminderEnabled(true)
    controller.setSlipAlertEnabled(false)
    expect(onReminderEnabledChange).toHaveBeenCalledWith(true)
    expect(onSlipAlertEnabledChange).toHaveBeenCalledWith(false)
    expect(setField).not.toHaveBeenCalled()
  })

  it.each<[string, string, (controller: ReturnType<typeof createHabitFormController>) => void]>([
    ['setScheduleMode', 'cadence', (controller) => controller.setScheduleMode(true)],
    ['setRecurrence', 'cadence', (controller) => controller.setRecurrence({ unit: 'Week', quantity: 1, flexible: false, days: [], monthDays: [], intervalWeeks: 1 })],
    ['setSchedule', 'cadence', (controller) => controller.setSchedule('Week', 2, true)],
    ['setQuantity', 'cadence', (controller) => controller.setQuantity(2)],
    ['toggleDay', 'cadence', (controller) => controller.toggleDay('Monday')],
    ['toggleMonthDay', 'cadence', (controller) => controller.toggleMonthDay(2, 1, [1])],
    ['setIntervalWeeks', 'cadence', (controller) => controller.setIntervalWeeks(2)],
    ['setDueTime', 'dueTime', (controller) => controller.setDueTime('09:00')],
    ['clearDueTime', 'dueTime', (controller) => controller.clearDueTime()],
    ['setEmoji', 'emoji', (controller) => controller.setEmoji('🏃')],
  ])('records the choice after %s and keeps it through a proposal', async (_name, field, choose) => {
    let ownership: Parameters<typeof releaseHabitPhraseOwnership>[0] = { cadence: false, dueTime: false }
    const controller = createHabitFormController({
      action: async () => ({ ...EMPTY_HABIT_FORM_PROPOSAL, setup: true }),
      atLimit: false, lockedGeneral: null,
      target: {
        getOwnership: () => ownership, setOwnership: (next) => { ownership = next }, updateProposal: vi.fn(),
        setOneTime: vi.fn(), setRecurring: vi.fn(), setFlexible: vi.fn(), setGeneral: vi.fn(), setField: vi.fn(), toggleDay: vi.fn(),
      },
    })

    choose(controller)
    expect(ownership).toEqual({ cadence: false, dueTime: false, chose: { [field]: true } })
    await controller.askAstra()
    expect(ownership).toEqual({ cadence: false, dueTime: false, chose: { [field]: true } })
  })

  it('releases only the emoji choice when the person asks for an emoji again', () => {
    let ownership: Parameters<typeof releaseHabitPhraseOwnership>[0] = { cadence: false, dueTime: false }
    const controller = createHabitFormController({
      action: undefined, atLimit: false, lockedGeneral: null,
      target: {
        getOwnership: () => ownership, setOwnership: (next) => { ownership = next }, updateProposal: vi.fn(),
        setOneTime: vi.fn(), setRecurring: vi.fn(), setFlexible: vi.fn(), setGeneral: vi.fn(), setField: vi.fn(), toggleDay: vi.fn(),
      },
    })

    controller.setQuantity(2)
    controller.setEmoji('🏃')
    controller.releaseEmojiChoice()
    expect(ownership.chose).toEqual({ cadence: true })
  })

  it('keeps each choice when a phrase read lands on a General form', () => {
    const chose = { emoji: true, dueTime: true } as const
    const next = applyHabitPhraseRead(true, readHabitPhrase('Read', 'en'), true, { cadence: false, dueTime: false, chose }, {
      setOneTime: vi.fn(), setRecurring: vi.fn(), setFlexible: vi.fn(), setGeneral: vi.fn(), setField: vi.fn(),
    })

    expect(next).toEqual({ cadence: true, dueTime: true, chose })
  })

  it('turns a one-time form into a valid recurring schedule before setting repeat', () => {
    let ownership = { cadence: true, dueTime: false }
    const setRecurring = vi.fn()
    const setField = vi.fn()
    const controller = createHabitFormController({
      action: undefined,
      atLimit: false,
      lockedGeneral: null,
      target: {
        hasSchedule: () => false,
        getOwnership: () => ownership,
        setOwnership: (next) => { ownership = next },
        updateProposal: vi.fn(),
        setOneTime: vi.fn(),
        setRecurring,
        setFlexible: vi.fn(),
        setGeneral: vi.fn(),
        setField,
        toggleDay: vi.fn(),
      },
    })

    controller.setIntervalWeeks(2)

    expect(ownership.cadence).toBe(false)
    expect(setRecurring).toHaveBeenCalledOnce()
    expect(setField).toHaveBeenNthCalledWith(1, 'frequencyUnit', 'Day')
    expect(setField).toHaveBeenNthCalledWith(2, 'frequencyQuantity', 1)
    expect(setField).toHaveBeenNthCalledWith(3, 'intervalWeeks', 2)
  })

  it('validates reminder selection with due-time reminders', () => {
    expect(
      validateHabitFormInput(
        {
          title: 'Exercise',
          dueTime: '09:00',
          reminderEnabled: true,
        },
        {
          reminderTimes: [],
        },
      ),
    ).toBe('habits.form.reminderMinimumOne')
  })

  it('validates reminder selection with scheduled reminders', () => {
    expect(
      validateHabitFormInput({
        title: 'Exercise',
        reminderEnabled: true,
      }),
    ).toBe('habits.form.reminderMinimumOne')
  })

  it('validates linked goal limit', () => {
    expect(
      validateHabitFormInput(
        { title: 'Exercise' },
        {
          selectedGoalIds: Array.from({ length: 11 }, (_, index) => `goal-${index}`),
        },
      ),
    ).toBe('habits.form.goalLimit')
  })

  it('validates selected tag limit', () => {
    expect(
      validateHabitFormInput(
        { title: 'Exercise' },
        {
          selectedTagIds: Array.from({ length: 6 }, (_, index) => `tag-${index}`),
        },
      ),
    ).toBe('habits.form.tagLimit')
  })

  it('validates sub-habit titles from context', () => {
    expect(
      validateHabitFormInput(
        { title: 'Exercise' },
        {
          subHabits: [''],
        },
      ),
    ).toBe('habits.form.subHabitTitleRequired')
  })

  it('returns null when the habit form input is valid', () => {
    expect(
      validateHabitFormInput(
        {
          title: 'Exercise',
          frequencyUnit: 'Week',
          frequencyQuantity: 3,
          dueTime: '09:00',
          reminderEnabled: true,
        },
        {
          reminderTimes: [0],
          selectedGoalIds: ['goal-1'],
          selectedTagIds: ['tag-1'],
          subHabits: ['Warm-up'],
        },
      ),
    ).toBeNull()
  })
})


describe('drawn cadence sentences', () => {
  it.each([
    { locale: 'en' as const, messages: en, phrase: 'Read every Monday and Thursday at 08:00', expected: 'every Monday and Thursday at 08:00' },
    { locale: 'pt-BR' as const, messages: ptBR, phrase: 'Ler toda segunda e quinta às 08:00', expected: 'às segundas e quintas às 08:00' },
    { locale: 'en' as const, messages: en, phrase: 'Read every Monday', expected: 'every Monday' },
    { locale: 'pt-BR' as const, messages: ptBR, phrase: 'Ler toda segunda', expected: 'toda segunda' },
    { locale: 'en' as const, messages: en, phrase: 'Read every day at 08:00', expected: 'every day at 08:00' },
    { locale: 'pt-BR' as const, messages: ptBR, phrase: 'Ler todo dia às 08:00', expected: 'todo dia às 08:00' },
    { locale: 'en' as const, messages: en, phrase: 'Run 3 times a week at 08:00', expected: '3 times a week, any day, at 08:00' },
    { locale: 'pt-BR' as const, messages: ptBR, phrase: 'Correr 3 vezes por semana às 08:00', expected: '3 vezes por semana, qualquer dia, às 08:00' },
  ])('formats "$phrase" as "$expected"', ({ locale, messages, phrase, expected }) => {
    const read = readHabitPhrase(phrase, locale)
    const translate = (key: string, values?: Record<string, string | number>) => {
      const template = key.split('.').reduce<unknown>((value, part) =>
        (value as Record<string, unknown>)[part], messages) as string
      return String(new IntlMessageFormat(template, locale).format(values))
    }
    const dayOptions = Object.entries(messages.dates.daysShort).map(([day, label]) => ({
      value: day.charAt(0).toUpperCase() + day.slice(1), label,
    }))
    expect(buildHabitUnderstandingSentence(read.days, dayOptions, read.cadence === 'flexible',
      read.cadence === 'flexible' ? 'Week' : 'Day', read.frequencyQuantity ?? 1,
      read.dueTime ?? '', locale, translate)).toBe(expected)
  })
})


describe('manual schedule understanding', () => {
  it.each([
    ['Day', false, 2, 'Every 2 days'],
    ['Week', false, 1, 'Every week'],
    ['Week', false, 12, 'Every 12 weeks'],
    ['Day', true, 1, 'Once a day'],
    ['Day', true, 3, '3 times a day'],
    ['Month', true, 4, '4 times a month'],
    ['Year', true, 4, '4 times a year'],
  ] as const)('describes %s flexible %s with quantity %i accurately', (unit, flexible, quantity, expected) => {
    const translate = (key: string, values?: Record<string, string | number>) => {
      const template = en.habits.form[key.replace('habits.form.', '') as keyof typeof en.habits.form]
      return String(new IntlMessageFormat(template, 'en').format(values))
    }
    expect(buildHabitUnderstandingSentence([], [], flexible, unit, quantity, '', 'en', translate)).toBe(expected)
    expect(buildHabitUnderstandingSentence([], [], flexible, unit, quantity, '08:00', 'en', translate)).toBe(`${expected} at 08:00`)
  })
})


it.each([0, -1, 1.5, Number.NaN])('does not invent an understanding for invalid quantity %s', (quantity) => {
  expect(buildHabitUnderstandingSentence([], [], true, 'Month', quantity, '', 'en', vi.fn())).toBe('')
})
