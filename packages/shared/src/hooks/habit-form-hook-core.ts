import type { z } from 'zod'
import type { FrequencyUnit } from '../types/habit'
import { translateErrorKey } from '../utils/error-utils'
import { invalidHabitText } from '../utils/habit-flow-choices'
import {
  buildHabitDaysList,
  buildHabitFrequencyUnits,
  formatHabitTimeInput,
  getHabitFormFlags,
  normalizeHabitFormData,
  toggleHabitDaySelection,
  validateHabitFormInput,
  type HabitDayOption,
  type HabitFormValidationContext,
} from '../utils/habit-form-helpers'
import { applyHabitFormMode, HabitModeDrafts } from '../utils/habit-form-state'
import { readHabitRecurrencePhrase } from '../utils/habit-recurrence-phrase'
import type { habitFormSchema } from '../validation/habit-form'
import type { StateSetter } from './state-adapter'

export type HabitFormInput = z.input<typeof habitFormSchema>

export interface HabitFormOptions {
  initialData?: Partial<HabitFormInput>
  weekStartDay?: number
}

export interface HabitFormPort {
  control: unknown
  getValues: {
    (): HabitFormInput
    (field: 'title' | 'datePhrase' | 'dueDate'): string | undefined
    (field: 'frequencyUnit'): FrequencyUnit | null | undefined
    (field: 'frequencyQuantity'): number | null | undefined
    (field: 'repeatReminder'): boolean | undefined
    (field: 'days'): string[] | undefined
  }
  setValue: {
    (field: 'isGeneral' | 'isFlexible' | 'isBadHabit' | 'reminderEnabled', value: boolean, options?: { shouldDirty?: boolean }): void
    (field: 'frequencyUnit', value: FrequencyUnit | null, options?: { shouldDirty?: boolean }): void
    (field: 'frequencyQuantity', value: number | null, options?: { shouldDirty?: boolean }): void
    (field: 'intervalWeeks', value: number, options?: { shouldDirty?: boolean }): void
    (field: 'days', value: string[], options?: { shouldDirty?: boolean }): void
    (field: 'monthDays', value: number[], options?: { shouldDirty?: boolean }): void
    (field: 'scheduledReminders', value: HabitFormInput['scheduledReminders'], options?: { shouldDirty?: boolean }): void
    (field: 'dueDate' | 'dueTime' | 'dueEndTime' | 'endDate' | 'datePhrase' | 'dateIssue', value: string, options?: { shouldDirty?: boolean }): void
    (field: 'itemType', value: 'task' | 'habit', options?: { shouldDirty?: boolean }): void
  }
  setError: (field: 'datePhrase', error: { message: string }) => void
  clearErrors: (field: 'datePhrase' | 'itemType') => void
  setFocus: (field: 'title') => void
}

export interface HabitFormHelpers<TForm> {
  form: TForm
  isOneTime: boolean
  isGeneral: boolean
  isFlexible: boolean
  isRecurring: boolean
  showDayPicker: boolean
  showEndDate: boolean
  daysList: HabitDayOption[]
  toggleDay: (day: string, daily?: boolean) => void
  frequencyUnits: { value: FrequencyUnit; label: string }[]
  registerDateValidation: (validate: () => void, onTypeChange?: () => void) => () => void
  resetModeDrafts: () => void
  chooseItemType: (type: 'task' | 'habit') => void
  validationFocusRequest: number
  retiredCadenceTitle?: string
  setOneTime: () => void
  setRecurring: (restoreDraft?: boolean) => void
  setFlexible: (restoreDraft?: boolean) => void
  setGeneral: () => void
  formatTimeInput: (value: string) => string
  formatEndTimeInput: (value: string) => string
  backendFieldErrors: Partial<Record<'title' | 'description', string>>
  backendFocusRequest: number
  backendFocusField: 'title' | 'description' | undefined
  clearBackendErrors: () => void
  reportBackendErrors: (error: unknown) => boolean
  openInvalidText: () => boolean
  validateAll: (context?: HabitFormValidationContext) => string | null
}

type HabitFormTranslate = (key: string, values?: Record<string, string | number | Date>) => string

export const DEFAULT_HABIT_FORM_VALUES: HabitFormInput = {
  itemType: 'task',
  title: '',
  description: '',
  emoji: '',
  frequencyUnit: null,
  frequencyQuantity: null,
  intervalWeeks: 1,
  days: [],
  monthDays: [],
  isBadHabit: false,
  isGeneral: false,
  isFlexible: false,
  dueDate: '',
  dueTime: '',
  dueEndTime: '',
  endDate: '',
  reminderEnabled: false,
  scheduledReminders: [],
  slipAlertEnabled: false,
  checklistItems: [],
}

function applyModeDraft(form: HabitFormPort, draft: ReturnType<HabitModeDrafts['switch']>): void {
  if (!draft) return
  const dirty = { shouldDirty: true } as const
  if (draft.isGeneral !== undefined) form.setValue('isGeneral', draft.isGeneral, dirty)
  if (draft.isFlexible !== undefined) form.setValue('isFlexible', draft.isFlexible, dirty)
  if (draft.isBadHabit !== undefined) form.setValue('isBadHabit', draft.isBadHabit, dirty)
  if (draft.reminderEnabled !== undefined) form.setValue('reminderEnabled', draft.reminderEnabled, dirty)
  if (draft.frequencyUnit !== undefined) form.setValue('frequencyUnit', draft.frequencyUnit, dirty)
  if (draft.frequencyQuantity !== undefined) form.setValue('frequencyQuantity', draft.frequencyQuantity, dirty)
  if (draft.intervalWeeks !== undefined) form.setValue('intervalWeeks', draft.intervalWeeks, dirty)
  if (draft.days !== undefined) form.setValue('days', draft.days, dirty)
  if (draft.monthDays !== undefined) form.setValue('monthDays', draft.monthDays, dirty)
  if (draft.scheduledReminders !== undefined) form.setValue('scheduledReminders', draft.scheduledReminders, dirty)
  if (draft.dueDate !== undefined) form.setValue('dueDate', draft.dueDate, dirty)
  if (draft.dueTime !== undefined) form.setValue('dueTime', draft.dueTime, dirty)
  if (draft.dueEndTime !== undefined) form.setValue('dueEndTime', draft.dueEndTime, dirty)
  if (draft.endDate !== undefined) form.setValue('endDate', draft.endDate, dirty)
}

function buildTranslatedDaysList(t: HabitFormTranslate, weekStartDay: number): HabitDayOption[] {
  return buildHabitDaysList(
    {
      monday: t('dates.daysShort.monday'),
      tuesday: t('dates.daysShort.tuesday'),
      wednesday: t('dates.daysShort.wednesday'),
      thursday: t('dates.daysShort.thursday'),
      friday: t('dates.daysShort.friday'),
      saturday: t('dates.daysShort.saturday'),
      sunday: t('dates.daysShort.sunday'),
      mondayLong: t('dates.daysLong.monday'),
      tuesdayLong: t('dates.daysLong.tuesday'),
      wednesdayLong: t('dates.daysLong.wednesday'),
      thursdayLong: t('dates.daysLong.thursday'),
      fridayLong: t('dates.daysLong.friday'),
      saturdayLong: t('dates.daysLong.saturday'),
      sundayLong: t('dates.daysLong.sunday'),
      unitDay: t('habits.form.unitDay'),
      unitWeek: t('habits.form.unitWeek'),
      unitMonth: t('habits.form.unitMonth'),
      unitYear: t('habits.form.unitYear'),
    },
    weekStartDay,
  )
}

function createModeSwitchers(
  form: HabitFormPort,
  modeDrafts: HabitModeDrafts,
  setRetiredCadenceTitle: StateSetter<string | undefined>,
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn,
) {
  const setOneTime = useCallback(() => {
    const draft = modeDrafts.switch(normalizeHabitFormData(form.getValues()), 'oneTime')
    form.setValue('isGeneral', false)
    form.setValue('isFlexible', false)
    form.setValue('frequencyUnit', null)
    form.setValue('frequencyQuantity', null)
    form.setValue('days', [])
    form.setValue('endDate', '')
    applyModeDraft(form, draft)
  }, [form, modeDrafts])

  const setRecurring = useCallback((restoreDraft = true) => {
    if (!restoreDraft) setRetiredCadenceTitle(form.getValues('title'))
    const draft = modeDrafts.switch(normalizeHabitFormData(form.getValues()), 'recurring')
    form.setValue('isGeneral', false)
    form.setValue('isFlexible', false)
    if (!form.getValues('frequencyUnit')) form.setValue('frequencyUnit', 'Day')
    const quantity = form.getValues('frequencyQuantity')
    if (!quantity || quantity < 1) form.setValue('frequencyQuantity', 1)
    if (restoreDraft) applyModeDraft(form, draft)
  }, [form, modeDrafts, setRetiredCadenceTitle])

  const setFlexible = useCallback((restoreDraft = true) => {
    if (!restoreDraft) setRetiredCadenceTitle(form.getValues('title'))
    const draft = modeDrafts.switch(normalizeHabitFormData(form.getValues()), 'flexible')
    form.setValue('isGeneral', false)
    form.setValue('isFlexible', true)
    form.setValue('days', [])
    if (!form.getValues('frequencyUnit')) form.setValue('frequencyUnit', 'Week')
    const quantity = form.getValues('frequencyQuantity')
    if (!quantity || quantity < 1) form.setValue('frequencyQuantity', 3)
    if (restoreDraft) applyModeDraft(form, draft)
  }, [form, modeDrafts, setRetiredCadenceTitle])

  const setGeneral = useCallback(() => {
    const draft = modeDrafts.switch(normalizeHabitFormData(form.getValues()), 'general')
    form.setValue('isGeneral', true)
    form.setValue('isFlexible', false)
    form.setValue('isBadHabit', false)
    form.setValue('frequencyUnit', null)
    form.setValue('frequencyQuantity', null)
    form.setValue('days', [])
    form.setValue('dueTime', '')
    form.setValue('dueEndTime', '')
    form.setValue('endDate', '')
    if (!form.getValues('repeatReminder')) form.setValue('reminderEnabled', false)
    form.setValue('scheduledReminders', [])
    applyModeDraft(form, draft)
    form.setValue('dueDate', '', { shouldDirty: true })
    form.setValue('datePhrase', '', { shouldDirty: true })
    form.setValue('dateIssue', '')
    form.clearErrors('datePhrase')
  }, [form, modeDrafts])

  return { setOneTime, setRecurring, setFlexible, setGeneral }
}

interface HabitFormHookAdapters<TForm extends HabitFormPort> {
  useMemo: <Value>(calculate: () => Value, dependencies: readonly unknown[]) => Value
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  useState: {
    <State>(initial: State | (() => State)): [State, StateSetter<State>]
    <State = undefined>(): [State | undefined, StateSetter<State | undefined>]
  }
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useRef: <Value>(initial: Value) => { current: Value }
  useCreateForm: (defaultValues: HabitFormInput) => TForm
  useWatchValues: (form: TForm) => HabitFormInput
  useBackendFieldErrors: (
    values: { title: string; description: string },
    fields: { title: string; description: string },
  ) => {
    fieldErrors: Partial<Record<'title' | 'description', string>>
    clearBackendErrors: () => void
    reportBackendErrors: (error: unknown) => { field?: 'title' | 'description'; handled: boolean }
  }
  useTranslate: () => HabitFormTranslate
}

export function createUseHabitForm<TForm extends HabitFormPort>({
  useMemo,
  useCallback,
  useState,
  useEffect,
  useRef,
  useCreateForm,
  useWatchValues,
  useBackendFieldErrors,
  useTranslate,
}: HabitFormHookAdapters<TForm>) {
  return function useHabitForm(options: HabitFormOptions = {}): HabitFormHelpers<TForm> {
    const { initialData, weekStartDay = 1 } = options
    const translate = useTranslate()

    const dateValidation = useRef<(() => void) | null>(null)
    const dateTypeChange = useRef<(() => void) | undefined>(undefined)
    const registerDateValidation = useCallback((validate: () => void, onTypeChange?: () => void) => {
      dateValidation.current = validate
      dateTypeChange.current = onTypeChange
      return () => {
        if (dateValidation.current === validate) {
          dateValidation.current = null
          dateTypeChange.current = undefined
        }
      }
    }, [])
    const [modeDrafts] = useState(() => new HabitModeDrafts())
    const [retiredCadenceTitle, setRetiredCadenceTitle] = useState<string | undefined>(
      () => (readHabitRecurrencePhrase(initialData?.datePhrase ?? '') ? initialData?.title : undefined),
    )
    const [validationFocusRequest, setValidationFocusRequest] = useState(0)
    const form = useCreateForm({ ...DEFAULT_HABIT_FORM_VALUES, ...initialData })
    const watchedValues = normalizeHabitFormData(useWatchValues(form))
    const backendErrors = useBackendFieldErrors(
      { title: watchedValues.title, description: watchedValues.description },
      { title: 'Title', description: 'Description' },
    )
    const [backendFocusRequest, setBackendFocusRequest] = useState(0)
    const [backendFocusField, setBackendFocusField] = useState<'title' | 'description' | undefined>()
    useEffect(() => {
      if (backendFocusRequest && backendFocusField === 'title') form.setFocus('title')
    }, [backendFocusRequest, backendFocusField, form])

    const clearBackendErrors = () => {
      backendErrors.clearBackendErrors()
      setBackendFocusField(undefined)
      setBackendFocusRequest(0)
    }
    const reportBackendErrors = (error: unknown): boolean => {
      const { field, handled } = backendErrors.reportBackendErrors(error)
      if (field) {
        setBackendFocusField(field)
        setBackendFocusRequest((request) => request + 1)
      }
      return handled
    }
    const openInvalidText = (): boolean => {
      const invalid = invalidHabitText(form.getValues())
      if (!invalid) return false
      setBackendFocusField(invalid.field)
      setBackendFocusRequest((request) => request + 1)
      return true
    }

    const { isOneTime, isGeneral, isFlexible, isRecurring, showDayPicker, showEndDate } =
      getHabitFormFlags(watchedValues)

    const daysList = useMemo(() => buildTranslatedDaysList(translate, weekStartDay), [translate, weekStartDay])
    const frequencyUnits = useMemo(
      () =>
        buildHabitFrequencyUnits({
          unitDay: translate('habits.form.unitDay'),
          unitWeek: translate('habits.form.unitWeek'),
          unitMonth: translate('habits.form.unitMonth'),
          unitYear: translate('habits.form.unitYear'),
        }),
      [translate],
    )

    const toggleDay = useCallback(
      (day: string, daily = false) => {
        const current = form.getValues('days') ?? []
        form.setValue('days', toggleHabitDaySelection(current, day, daysList.map((option) => option.value), daily), { shouldDirty: true })
      },
      [daysList, form],
    )

    const { setOneTime, setRecurring, setFlexible, setGeneral } = createModeSwitchers(
      form,
      modeDrafts,
      setRetiredCadenceTitle,
      useCallback,
    )

    const chooseItemType = useCallback((type: 'task' | 'habit') => {
      const phrase = form.getValues('datePhrase') ?? ''
      const date = form.getValues('dueDate') ?? ''
      applyHabitFormMode(type === 'task' ? modeDrafts.taskMode : modeDrafts.habitMode, {
        setOneTime,
        setRecurring,
        setFlexible,
        setGeneral,
      })
      if (type === 'habit' && readHabitRecurrencePhrase(phrase)) {
        form.setValue('datePhrase', phrase, { shouldDirty: true })
        form.setValue('dueDate', date, { shouldDirty: true })
      }
      form.setValue('itemType', type, { shouldDirty: true })
      form.clearErrors('itemType')
      if (type === 'habit' && readHabitRecurrencePhrase(phrase)) dateTypeChange.current?.()
      else dateValidation.current?.()
    }, [form, modeDrafts, setOneTime, setRecurring, setFlexible, setGeneral])

    const formatTimeInput = useCallback((value: string) => formatHabitTimeInput(value), [])
    const formatEndTimeInput = useCallback((value: string) => formatHabitTimeInput(value), [])

    const validateAll = useCallback(
      (context?: HabitFormValidationContext) => {
        dateValidation.current?.()
        const values = form.getValues()
        const dateIssue = !values.isGeneral || values.dateIssue === 'errors.api.generalMismatchWithParent' ? values.dateIssue : null
        const key = dateIssue ? dateIssue : !values.isGeneral && !values.dueDate ? 'habits.form.dateStale' : null
        if (key) {
          form.setError('datePhrase', { message: key })
          setValidationFocusRequest((request) => request + 1)
          return translate(key)
        }
        return translateErrorKey(translate, validateHabitFormInput(values, context))
      },
      [form, translate],
    )

    return {
      chooseItemType,
      registerDateValidation,
      resetModeDrafts: () => { modeDrafts.clear(); setRetiredCadenceTitle(undefined) },
      retiredCadenceTitle,
      validationFocusRequest,
      backendFieldErrors: backendErrors.fieldErrors,
      backendFocusField,
      backendFocusRequest,
      reportBackendErrors,
      openInvalidText,
      clearBackendErrors,
      form,
      isOneTime,
      isGeneral,
      isFlexible,
      isRecurring,
      showDayPicker,
      showEndDate,
      daysList,
      toggleDay,
      frequencyUnits,
      setOneTime,
      setRecurring,
      setFlexible,
      setGeneral,
      formatTimeInput,
      formatEndTimeInput,
      validateAll,
    }
  }
}
