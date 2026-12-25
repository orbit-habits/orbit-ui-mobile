'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { backendFormFieldFocusRequest } from '@orbit/shared/hooks'
import {
  buildHabitFrequencyUnits,
  buildHabitUnderstandingLabels,
  formatLocaleDate,
  habitFlowNamesAnswer,
  habitFlowOptions,
  habitFlowSelectionAnswer,
  habitRepeatMode,
  isHabitAstraLimitReached,
  isHabitDailySchedule,
  parseAPIDate,
  toTime24,
  type HabitFlowOptionId,
  type HabitFlowOptionalId,
  type HabitFlowStepKey,
  type HabitRepeatMode,
} from '@orbit/shared/utils'
import { hasHabitMonthDaySchedule, MAX_HABIT_DESCRIPTION_LENGTH, validateEndTime } from '@orbit/shared/validation'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { useHasProAccess, useProfile } from '@/hooks/use-profile'
import { useTags } from '@/hooks/use-tags'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useAstraAllowanceCopy } from '@/hooks/use-astra-allowance-copy'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { useLinkableGoals } from '@/components/habits/use-linkable-goals'
import { DateField } from '@/components/ui/date-field'
import { Input } from '@/components/ui/input'
import { Answers } from '@/components/kit/answers'
import { OptionGrid } from '@/components/kit/option-grid'
import { Ban, Bell, Clock, FileText, Flag, Hourglass, ListChecks, ListTree, Repeat, Smile, Subtask, Tag, Target, type Icon } from '@/components/ui/icons'
import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import { Caption } from '@/components/kit/words'
import { NumberStepper } from '@/components/kit/number-stepper'
import { HabitEmojiSelector } from '../habit-form-fields/habit-emoji-selector'
import { createStyles as createFormStyles } from '../habit-form-fields/styles'
import { TimeField } from '@/components/ui/time-field'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useChecklistStepView } from '../flow-steps/checklist-step'
import { useGoalLinkStepView } from '../flow-steps/goal-link-step'
import { useTagStepView } from '../flow-steps/tag-step'
import { HabitMonthDaysField } from '../habit-form-fields/habit-month-days-field'
import { HabitRepeatInterval, HabitScheduleCorrections } from '../habit-form-fields/habit-understanding'
import type { GuidedFlow, GuidedHabitFields } from './guided-step-views'
import { useReminderKindView } from './reminder-kind-step'

interface DetailInput {
  flow: GuidedFlow
  formHelpers: HabitFormHelpers
  fields: GuidedHabitFields
}

function useTokens() {
  const { currentScheme, currentTheme } = useAppTheme()
  return useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
}

function useContinue(flow: GuidedFlow) {
  const { t } = useTranslation()
  return { label: t('habits.flow.continue'), onPress: () => flow.advance() }
}

function RepeatCount({ quantity, flexible, unit, locked, labels, controller }: Readonly<{ quantity: number; flexible: boolean; unit: Parameters<GuidedFlow['controller']['setSchedule']>[0] | null; locked: boolean; labels: ReturnType<typeof buildHabitUnderstandingLabels>; controller: GuidedFlow['controller'] }>) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState<string | null>(null)
  const count = Math.max(1, quantity)
  const change = (next: number) => { if (!locked) controller.setSchedule(unit ?? 'Week', next, flexible) }
  const typeCount = (text: string) => {
    const digits = text.replaceAll(/\D/g, '')
    setTyped(digits)
    if (Number(digits) >= 1) change(Number(digits))
  }
  return <>
    <NumberStepper value={count} min={1} lessLabel={labels.less} moreLabel={labels.more} unit={flexible && (!unit || unit === 'Week') ? t('habits.form.timesCount', { count }) : undefined} onChange={(next) => { setTyped(null); change(next) }}
      typing={{ text: typed ?? String(count), label: t(flexible ? 'onboarding.flow.guided.quantity.question' : 'habits.form.frequency'), onText: typeCount }} />
    <Caption>{t('habits.form.unit')}</Caption>
    <Answers label={t('habits.form.unit')} oneLine value={unit} onChange={(next) => controller.setSchedule(next, count, flexible)} options={buildHabitFrequencyUnits({ unitDay: t('habits.form.unitDay'), unitWeek: t('habits.form.unitWeek'), unitMonth: t('habits.form.unitMonth'), unitYear: t('habits.form.unitYear') })} />
  </>
}

function RepeatFree({ flow, formHelpers, fields, way }: Readonly<DetailInput & { way: HabitRepeatMode }>) {
  const { t } = useTranslation()
  const { form, daysList } = formHelpers
  const translate = useCallback((key: string, values?: Record<string, unknown>) => t(key, values), [t])
  const frequencyUnit = form.watch('frequencyUnit') ?? null
  const isFlexible = form.watch('isFlexible') ?? false
  const days = form.watch('days') ?? []
  const quantity = form.watch('frequencyQuantity') ?? (frequencyUnit ? 0 : 3)
  const monthDays = form.watch('monthDays') ?? []
  const startDate = form.watch('dueDate') ?? ''
  const locked = fields.lockedGeneral === true
  const labels = buildHabitUnderstandingLabels(translate, form.watch('itemType'))
  const anchorDay = (startDate ? parseAPIDate(startDate) : new Date()).getDate()
  const daily = isHabitDailySchedule(days, isFlexible, frequencyUnit, quantity)
  const { controller } = flow
  const intervalWeeks = form.watch('intervalWeeks') ?? 1
  return <>
    {way === 'days' ? null : <RepeatCount quantity={quantity} flexible={isFlexible} unit={frequencyUnit} locked={locked} labels={labels} controller={controller} />}
    {way === 'days' ? <HabitScheduleCorrections days={days} daily={daily} dayOptions={daysList} quantity={quantity} showCount={false} scheduleLocked={locked}
      onToggleDay={(day) => controller.toggleDay(day, daily, days)} onQuantityChange={controller.setQuantity} labels={labels} /> : null}
    <HabitMonthDaysField visible={hasHabitMonthDaySchedule({ frequencyUnit, isFlexible, isGeneral: formHelpers.isGeneral })} monthDays={monthDays} anchorDay={anchorDay} quantity={quantity} disabled={locked}
      onToggle={(day) => controller.toggleMonthDay(day, anchorDay, monthDays)} />
    <HabitRepeatInterval visible={way !== 'unit' || intervalWeeks > 1} intervalWeeks={intervalWeeks} scheduleLocked={locked} onIntervalWeeksChange={controller.setIntervalWeeks} labels={labels} />
    <Caption>{t('habits.form.habitStartDate')}</Caption>
    <DateField label={t('habits.form.habitStartDate')} value={startDate} onChange={(date) => form.setValue('dueDate', date, { shouldDirty: true })} />
  </>
}

function useSetupOffer({ flow, formHelpers, fields }: DetailInput): { line: React.ReactNode; action: FlowStepView['secondary'] } {
  const { t } = useTranslation()
  const allowanceText = useAstraAllowanceCopy()
  const { profile } = useProfile()
  const allowance = profile?.aiMessagesLimit ?? 5
  const offered = fields.onSuggestSetup && fields.lockedGeneral !== true && !flow.offline && formHelpers.form.watch('title').trim().length > 0
  if (!offered) return { line: null, action: undefined }
  if (isHabitAstraLimitReached(profile?.aiMessagesUsed ?? 0, allowance)) return { line: <CapacityNotice message={allowanceText('habits.form.localReadLimit', { allowance })} />, action: undefined }
  return {
    line: <Caption>{allowanceText('habits.form.askAstraCost', { allowance })}</Caption>,
    action: { label: t(fields.isSuggesting ? 'habits.form.suggestingTags' : 'habits.form.askAstra'), icon: OrbitMascotIcon, onPress: () => { if (!fields.isSuggesting) void flow.suggestSetup() } },
  }
}

function useRepeatView(input: DetailInput): FlowStepView {
  const { t } = useTranslation()
  const { form } = input.formHelpers
  const { controller } = input.flow
  const locked = input.fields.lockedGeneral === true
  const [every, setEvery] = useState(false)
  const offer = useSetupOffer(input)
  const unit = form.watch('frequencyUnit') ?? null
  const way = habitRepeatMode({ days: form.watch('days') ?? [], every, flexible: form.watch('isFlexible') ?? false, quantity: form.watch('frequencyQuantity') ?? null, unit })
  const choose = (next: HabitRepeatMode) => {
    if (locked || next === way) return
    setEvery(next === 'unit')
    if (next === 'times') {
      controller.setScheduleMode(true)
      const { frequencyUnit, frequencyQuantity } = form.getValues()
      if (frequencyUnit === 'Day') controller.setSchedule('Week', Math.max(3, frequencyQuantity ?? 3), true)
      return
    }
    controller.setSchedule(next === 'unit' ? unit ?? 'Day' : 'Day', 1, false)
    if (next !== 'unit') return
    form.setValue('days', [], { shouldDirty: true })
    form.setValue('intervalWeeks', 1, { shouldDirty: true })
  }
  return {
    question: t('habits.flow.repeat.question'),
    line: way === 'times' ? t('onboarding.flow.guided.quantity.question') : way === 'unit' ? t('habits.form.frequency') : t('onboarding.flow.when.daysLabel'),
    options: <Answers label={t('habits.flow.repeat.question')} value={way} onChange={choose} options={[
      { value: 'days', label: t('habits.flow.repeat.everyN') },
      { value: 'unit', label: t('habits.form.every') },
      { value: 'times', label: t('habits.flow.repeat.timesIn') },
    ]} />,
    free: <><RepeatFree {...input} way={way} />{offer.line}</>,
    primary: { ...useContinue(input.flow), reserved: unit === null && form.watch('isFlexible') !== true && !input.formHelpers.isGeneral },
    secondary: offer.action,
  }
}

function addMinutes(time: string, minutes: number): string {
  const [hours = 0, mins = 0] = time.split(':').map(Number)
  const total = Math.min(23 * 60 + 59, hours * 60 + mins + minutes)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function addMonths(date: string, months: number): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`
}

const LENGTHS = [15, 30, 60] as const

function durationChoice(endTime: string, preset: string | undefined, choosingTime: boolean): string {
  if (choosingTime) return 'time'
  if (endTime === '') return 'none'
  return preset ?? 'time'
}

function useDurationView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const { t } = useTranslation()
  const { form } = formHelpers
  const dueTime = form.watch('dueTime') ?? ''
  const dueEndTime = form.watch('dueEndTime') ?? ''
  const error = validateEndTime(dueTime, dueEndTime)
  const setEnd = (value: string) => form.setValue('dueEndTime', value, { shouldDirty: true })
  const [choosingTime, setChoosingTime] = useState(false)
  const preset = LENGTHS.find((minutes) => addMinutes(toTime24(dueTime), minutes) === toTime24(dueEndTime))?.toString()
  const chosen = durationChoice(dueEndTime, preset, choosingTime)
  const label = (minutes: number) => (minutes === 60 ? '1 h' : `${minutes} min`)
  return {
    question: t('habits.flow.duration.question'),
    line: t('habits.sentence.lengthChoices'),
    options: <Answers label={t('habits.flow.duration.question')} value={chosen} onChange={(value) => {
      setChoosingTime(value === 'time')
      if (value === 'none') setEnd('')
      else if (value !== 'time') setEnd(addMinutes(toTime24(dueTime), Number(value)))
    }} options={[...LENGTHS.map((minutes) => ({ value: String(minutes), label: label(minutes) })), { value: 'none', label: t('habits.flow.duration.none') }, { value: 'time', label: t('habits.sentence.chooseTime') }]} />,
    free: chosen === 'time' ? <TimeField label={t('habits.form.dueEndTime')} value={toTime24(dueEndTime)} error={error ? t(error) : undefined} onChange={setEnd} onClear={() => setEnd('')} /> : undefined,
    primary: { label: t('habits.flow.continue'), onPress: () => { if (!error) flow.advance() } },
  }
}

function useOptionValues({ formHelpers, fields }: Readonly<Omit<DetailInput, 'flow'>>): Partial<Record<HabitFlowOptionId, string>> {
  const { t, i18n } = useTranslation()
  const { form } = formHelpers
  const { tags } = useTags()
  const goals = useLinkableGoals().data
  const { displayTime } = useTimeFormat()
  const count = (value: number) => (value > 0 ? String(value) : undefined)
  const time = (value: string | null | undefined) => (value ? displayTime(value) : undefined)
  const endDate = form.watch('endDate') ?? ''
  const reminder = form.watch('reminderEnabled') ? t('habits.flow.summary.withReminder') : undefined
  return {
    time: time(form.watch('dueTime')),
    duration: time(form.watch('dueEndTime')),
    reminder,
    reminderKind: reminder,
    emoji: form.watch('emoji') || undefined,
    'optional:description': form.watch('description') || undefined,
    'optional:checklist': count((form.watch('checklistItems') ?? []).length),
    'optional:subHabits': habitFlowNamesAnswer(fields.subHabitTitles ?? [], i18n.language),
    'optional:avoid': form.watch('isBadHabit') ? t('habits.flow.optional.yes') : undefined,
    'optional:parent': fields.parentValue,
    'optional:tags': habitFlowSelectionAnswer(fields.tags.selectedTagIds, tags, (tag) => tag.name, i18n.language),
    'optional:goals': habitFlowSelectionAnswer(fields.selectedGoalIds, [...(fields.linkedGoals ?? []), ...(goals ?? [])], (goal) => goal.title, i18n.language),
    'optional:endDate': endDate ? formatLocaleDate(endDate, i18n.language) : undefined,
  }
}

const OPTIONS: Readonly<Record<HabitFlowOptionId, readonly [name: string, icon: Icon]>> = {
  time: ['habits.flow.summary.time', Clock],
  reminder: ['habits.flow.summary.reminder', Bell],
  reminderKind: ['habits.flow.summary.reminder', Bell],
  duration: ['habits.flow.summary.duration', Hourglass],
  type: ['habits.flow.summary.type', Repeat],
  emoji: ['habits.flow.summary.emoji', Smile],
  'optional:description': ['habits.form.description', FileText],
  'optional:checklist': ['habits.form.checklist', ListChecks],
  'optional:subHabits': ['habits.detail.inside', Subtask],
  'optional:avoid': ['habits.form.avoidGroup', Ban],
  'optional:tags': ['habits.form.tags', Tag],
  'optional:goals': ['habits.form.goals', Target],
  'optional:endDate': ['habits.form.ending', Flag],
  'optional:parent': ['habits.flow.optional.parentRow', ListTree],
}

function useMoreView({ flow, formHelpers, fields }: Readonly<DetailInput>): FlowStepView {
  const { t } = useTranslation()
  const values = useOptionValues({ formHelpers, fields })
  const doors = habitFlowOptions({
    mode: flow.mode, isGeneral: formHelpers.isGeneral, canSplit: typeof fields.children === 'function',
    hasParent: Boolean(fields.parentField), canEnd: formHelpers.showEndDate, hasTime: Boolean(formHelpers.form.watch('dueTime')),
  })
  return {
    question: t('habits.flow.more'),
    line: t('habits.flow.more'),
    options: <OptionGrid label={t('habits.flow.more')} onOpen={flow.open} options={doors.map((id) => ({ id, label: t(OPTIONS[id][0]), icon: OPTIONS[id][1], value: values[id] }))} />,
  }
}

function useEmojiView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const { t } = useTranslation()
  const { form } = formHelpers
  const typed = form.watch('title')
  const allowanceText = useAstraAllowanceCopy()
  const miss = flow.reading ? null : flow.emojiMiss
  const tokens = useTokens()
  const formStyles = useMemo(() => createFormStyles(tokens), [tokens])
  return {
    question: t('habits.form.emojiPickerTitle'),
    line: null,
    free: <>
      {miss === 'limit' ? <CapacityNotice message={allowanceText('habits.form.aiSuggestLimitReached')} /> : miss ? <Caption>{t(miss === 'failed' ? 'habits.form.aiSuggestError' : 'habits.form.aiSuggestEmpty')}</Caption> : null}
      <HabitEmojiSelector styles={formStyles} selectedEmoji={form.watch('emoji') ?? ''} onSelect={flow.chooseEmoji} proposed={flow.proposals.emoji} />
    </>,
    primary: useContinue(flow),
    secondary: typed.trim().length > 0 && !flow.offline ? { label: flow.reading ? t('habits.form.emojiSuggesting') : t('habits.form.emojiSuggest'), icon: OrbitMascotIcon, onPress: () => void flow.suggestEmoji() } : undefined,
  }
}

function useAvoidView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const { t } = useTranslation()
  const { form } = formHelpers
  const avoid = form.watch('isBadHabit') ?? false
  return {
    question: t('habits.flow.optional.avoid'),
    line: null,
    options: <Answers large label={t('habits.flow.optional.avoid')} value={avoid ? 'yes' : 'no'} onChange={(value) => {
      form.setValue('isBadHabit', value === 'yes', { shouldDirty: true })
      if (value === 'yes') flow.replace('slipAlert')
      else flow.advance()
    }} options={[{ value: 'yes', label: t('habits.flow.optional.yes') }, { value: 'no', label: t('habits.flow.optional.no') }]} />,
  }
}

function useSlipAlertView({ flow, formHelpers, fields }: Readonly<DetailInput>): FlowStepView {
  const { t } = useTranslation()
  const hasProAccess = useHasProAccess()
  const enabled = formHelpers.form.watch('slipAlertEnabled') ?? false
  const answer = (value: string) => {
    if (value === 'yes' && !hasProAccess) { fields.onUpgrade(); return }
    flow.controller.setSlipAlertEnabled(value === 'yes')
    flow.advance()
  }
  return {
    question: t('habits.flow.optional.slipAlert'),
    line: null,
    options: <>
      <Answers large label={t('habits.flow.optional.slipAlert')} value={enabled ? 'yes' : 'no'} onChange={answer}
        options={[{ value: 'yes', label: t('habits.flow.optional.yes'), hint: hasProAccess ? undefined : t('common.proBadge') }, { value: 'no', label: t('habits.flow.optional.no') }]} />
      <Caption>{t('habits.form.slipAlertDescription')}</Caption>
    </>,
  }
}

function endDateChoice(endDate: string, today: string | null, choosingDay: boolean): string {
  if (endDate === '') return choosingDay ? 'day' : 'none'
  if (today && !choosingDay && endDate === addMonths(today, 1)) return '1'
  if (today && !choosingDay && endDate === addMonths(today, 3)) return '3'
  return 'day'
}

function useEndDateView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const { t } = useTranslation()
  const { form } = formHelpers
  const endDate = form.watch('endDate') ?? ''
  const [choosingDay, setChoosingDay] = useState(false)
  const setEnd = (value: string) => form.setValue('endDate', value, { shouldDirty: true })
  const chosen = endDateChoice(endDate, flow.today, choosingDay)
  const choose = (value: string) => {
    const today = flow.today
    setChoosingDay(value === 'day')
    if (value === 'none') { setEnd(''); flow.advance() } else if (value !== 'day' && today) setEnd(addMonths(today, Number(value)))
  }
  return {
    question: t('habits.flow.optional.endDate'),
    line: t('habits.form.endDateHint'),
    options: <Answers label={t('habits.flow.optional.endDate')} value={chosen} onChange={choose} options={[
      { value: 'none', label: t('habits.sentence.never') },
      { value: '1', label: t('habits.sentence.inOneMonth'), disabled: flow.today === null },
      { value: '3', label: t('habits.sentence.inThreeMonths'), disabled: flow.today === null },
      { value: 'day', label: t('habits.sentence.chooseDay') },
    ]} />,
    free: chosen === 'day' ? <DateField label={t('habits.form.endDateQuestion')} value={endDate} placeholder={t('habits.form.endDatePlaceholder')} onChange={setEnd} /> : undefined,
    primary: useContinue(flow),
  }
}

function useHostedViews({ flow, formHelpers, fields }: Readonly<DetailInput>): Partial<Record<HabitFlowStepKey, FlowStepView>> {
  const { t } = useTranslation()
  const { form } = formHelpers
  const primary = useContinue(flow)
  const view = (id: HabitFlowOptionalId, free: ReactNode): FlowStepView => ({ question: t(`habits.flow.optional.${id}`), line: null, free, primary })
  return {
    'optional:description': view('description', <Input label={t('habits.flow.optional.description')} placeholder={t('habits.flow.optional.descriptionPlaceholder')} hideLabel autoFocus error={formHelpers.backendFieldErrors.description}
      focusRequest={backendFormFieldFocusRequest('description', formHelpers.backendFocusField, formHelpers.backendFocusRequest)}
      value={form.watch('description') ?? ''} onChange={(value) => form.setValue('description', value, { shouldDirty: true })} multiline rows={3} maxLength={MAX_HABIT_DESCRIPTION_LENGTH} />),
    'optional:subHabits': view('subHabits', typeof fields.children === 'function' ? fields.children(0) : fields.children),
    'optional:parent': view('parent', fields.parentField),
  }
}

function useRelationViews({ flow, formHelpers, fields }: Readonly<DetailInput>): Partial<Record<HabitFlowStepKey, FlowStepView>> {
  const { form } = formHelpers
  const title = form.watch('title')
  const next = () => flow.advance()
  return {
    'optional:checklist': useChecklistStepView({ items: form.watch('checklistItems') ?? [], onItemsChange: flow.controller.setChecklistItems,
      pendingItemText: fields.pendingChecklistItem, onPendingItemChange: fields.onPendingChecklistItemChange, onContinue: next }),
    'optional:tags': useTagStepView({ tags: fields.tags, title, description: form.watch('description') ?? '', onContinue: next }),
    'optional:goals': useGoalLinkStepView({ habitId: fields.habitId, habitTitle: title, selectedGoalIds: fields.selectedGoalIds, atGoalLimit: fields.atGoalLimit,
      onToggleGoal: fields.onToggleGoal, onGoalCreated: fields.onGoalCreated, onContinue: next }),
  }
}

/** Every step the summary or the optional list opens. Each one asks one question and returns to where it came from. */
export function useDetailViews(input: DetailInput): Partial<Record<HabitFlowStepKey, FlowStepView>> {
  return {
    repeat: useRepeatView(input),
    duration: useDurationView(input),
    reminderKind: useReminderKindView(input),
    emoji: useEmojiView(input),
    more: useMoreView(input),
    'optional:avoid': useAvoidView(input),
    slipAlert: useSlipAlertView(input),
    'optional:endDate': useEndDateView(input),
    ...useHostedViews(input),
    ...useRelationViews(input),
  }
}
