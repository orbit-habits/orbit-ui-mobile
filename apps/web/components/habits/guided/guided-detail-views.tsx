'use client'
'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useCallback, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { backendFormFieldFocusRequest, buildOptionalHostedViews, createGuidedMoreDoorsBuilder, deriveGuidedDurationStep, deriveGuidedEndDateStep, deriveGuidedRepeatStep, getHabitAnchorDay } from '@orbit/shared/hooks'
import { buildHabitFrequencyUnits, buildHabitUnderstandingLabels, isHabitAiLimitReached, isHabitDailySchedule, toTime24, type HabitFlowStepKey, type HabitRepeatMode } from '@orbit/shared/utils'
import { hasHabitMonthDaySchedule, MAX_HABIT_DESCRIPTION_LENGTH, validateEndTime } from '@orbit/shared/validation'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { useHasProAccess, useProfile } from '@/hooks/use-profile'
import { useTags } from '@/hooks/use-tags'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useAiAllowanceCopy } from '@/hooks/use-ai-allowance-copy'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { useLinkableGoals } from '@/components/habits/use-linkable-goals'
import { DateField } from '@/components/ui/date-field'
import { Input } from '@/components/ui/input'
import { Answers } from '@/components/kit/answers'
import { OptionGrid } from '@/components/kit/option-grid'
import { Ban, Bell, Clock, FileText, Flag, Hourglass, ListChecks, ListTree, Repeat, Smile, Subtask, Tag, Target } from '@/components/ui/icons'
import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import { Caption } from '@/components/kit/words'
import { NumberStepper } from '@/components/kit/number-stepper'
import { TimeField } from '@/components/ui/time-field'
import { HabitEmojiSelector } from '../habit-form-fields/habit-emoji-selector'
import { useChecklistStepView } from '../flow-steps/checklist-step'
import { useGoalLinkStepView } from '../flow-steps/goal-link-step'
import { useTagStepView } from '../flow-steps/tag-step'
import { HabitMonthDaysField } from '../habit-form-fields/habit-month-days-field'
import { HabitRepeatInterval, ScheduleCorrections } from '../habit-form-fields/habit-understanding'
import type { GuidedFlow, GuidedHabitFields } from './guided-step-views'
import { useReminderKindView } from './reminder-kind-step'

interface DetailInput {
  flow: GuidedFlow
  formHelpers: HabitFormHelpers
  fields: GuidedHabitFields
}

function useContinue(flow: GuidedFlow) {
  const t = useTranslations()
  return { next: true, label: t('habits.flow.continue'), onPress: () => flow.advance() }
}

function RepeatCount({ quantity, flexible, unit, locked, labels, controller }: Readonly<{ quantity: number; flexible: boolean; unit: Parameters<GuidedFlow['controller']['setSchedule']>[0] | null; locked: boolean; labels: ReturnType<typeof buildHabitUnderstandingLabels>; controller: GuidedFlow['controller'] }>) {
  const t = useTranslations()
  const [typed, setTyped] = useState<{ text: string; count: number } | null>(null)
  const count = Math.max(1, quantity)
  const change = (next: number) => { if (!locked) controller.setSchedule(unit ?? 'Week', next, flexible) }
  const typeCount = (text: string) => {
    const digits = text.replaceAll(/\D/g, '')
    const next = Number(digits)
    setTyped({ text: digits, count: next >= 1 && !locked ? next : count })
    if (next >= 1) change(next)
  }
  return <>
    <NumberStepper value={count} min={1} lessLabel={labels.less} moreLabel={labels.more} unit={flexible && (!unit || unit === 'Week') ? t('habits.form.timesCount', { count }) : undefined} onChange={(next) => { setTyped(null); change(next) }}
      typing={{ whole: true, text: typed?.count === count ? typed.text : String(count), label: t(flexible ? 'onboarding.flow.guided.quantity.question' : 'habits.form.frequency'), onText: typeCount }} />
    <Caption>{t('habits.form.unit')}</Caption>
    <Answers label={t('habits.form.unit')} oneLine value={unit} onChange={(next) => controller.setSchedule(next, count, flexible)} options={buildHabitFrequencyUnits({ unitDay: t('habits.form.unitDay'), unitWeek: t('habits.form.unitWeek'), unitMonth: t('habits.form.unitMonth'), unitYear: t('habits.form.unitYear') })} />
  </>
}

function RepeatFree({ flow, formHelpers, fields, way }: Readonly<DetailInput & { way: HabitRepeatMode }>) {
  const t = useTranslations()
  const { form, daysList } = formHelpers
  const translate = useCallback((key: string, values?: Record<string, string | number | Date>) => t(key, values), [t])
  const frequencyUnit = form.watch('frequencyUnit') ?? null
  const isFlexible = form.watch('isFlexible') ?? false
  const days = form.watch('days') ?? []
  const quantity = form.watch('frequencyQuantity') ?? (frequencyUnit ? 0 : 3)
  const monthDays = form.watch('monthDays') ?? []
  const startDate = form.watch('dueDate') ?? ''
  const locked = fields.lockedGeneral === true
  const labels = buildHabitUnderstandingLabels(translate, form.watch('itemType'))
  const anchorDay = getHabitAnchorDay(startDate)
  const { controller } = flow
  const intervalWeeks = form.watch('intervalWeeks') ?? 1
  return <>
    {way === 'days' ? null : <RepeatCount quantity={quantity} flexible={isFlexible} unit={frequencyUnit} locked={locked} labels={labels} controller={controller} />}
    {way === 'days' ? <ScheduleCorrections days={days} daily={isHabitDailySchedule(days, isFlexible, frequencyUnit, quantity)} dayOptions={daysList} quantity={quantity} showCount={false} scheduleLocked={locked}
      onToggleDay={(day) => controller.toggleDay(day, isHabitDailySchedule(days, isFlexible, frequencyUnit, quantity), days)} onQuantityChange={controller.setQuantity} labels={labels} /> : null}
    <HabitMonthDaysField visible={hasHabitMonthDaySchedule({ frequencyUnit, isFlexible, isGeneral: formHelpers.isGeneral })} monthDays={monthDays} anchorDay={anchorDay} quantity={quantity} disabled={locked}
      onToggle={(day) => controller.toggleMonthDay(day, anchorDay, monthDays)} />
    <HabitRepeatInterval visible={way !== 'unit' || intervalWeeks > 1} intervalWeeks={intervalWeeks} scheduleLocked={locked} onIntervalWeeksChange={controller.setIntervalWeeks} labels={labels} />
    <Caption>{t('habits.form.habitStartDate')}</Caption>
    <DateField label={t('habits.form.habitStartDate')} value={startDate} onChange={(date) => form.setValue('dueDate', date, { shouldDirty: true })} />
  </>
}

function useSetupOffer({ flow, formHelpers, fields }: DetailInput): { line: React.ReactNode; action: FlowStepView['secondary'] } {
  const t = useTranslations()
  const allowanceText = useAiAllowanceCopy()
  const { profile } = useProfile()
  const allowance = profile?.aiMessagesLimit ?? 5
  const offered = fields.onSuggestSetup && fields.lockedGeneral !== true && !flow.offline && formHelpers.form.watch('title').trim().length > 0
  if (!offered) return { line: null, action: undefined }
  if (isHabitAiLimitReached(profile?.aiMessagesUsed ?? 0, allowance)) return { line: <CapacityNotice message={allowanceText('habits.form.localReadLimit', { allowance })} />, action: undefined }
  return {
    line: <Caption>{allowanceText('habits.form.askAiCost', { allowance })}</Caption>,
    action: { label: t(fields.isSuggesting ? 'habits.form.suggestingTags' : 'habits.form.askAi'), icon: OrbitMascotIcon, onPress: () => { if (!fields.isSuggesting) void flow.suggestSetup() } },
  }
}

function useRepeatView(input: DetailInput): FlowStepView {
  const t = useTranslations()
  const { form } = input.formHelpers
  const [every, setEvery] = useState(false)
  const [askedDay, setAskedDay] = useState(false)
  const offer = useSetupOffer(input)
  const repeat = deriveGuidedRepeatStep({
    every,
    setEvery,
    locked: input.fields.lockedGeneral === true,
    isGeneral: input.formHelpers.isGeneral,
    unit: form.watch('frequencyUnit') ?? null,
    flexible: form.watch('isFlexible') ?? false,
    days: form.watch('days') ?? [],
    quantity: form.watch('frequencyQuantity') ?? null,
    getCurrentFrequency: () => form.getValues(),
    setDaysAndIntervalDefault: () => {
      form.setValue('days', [], { shouldDirty: true })
      form.setValue('intervalWeeks', 1, { shouldDirty: true })
    },
    controller: input.flow.controller,
    t,
  })
  return {
    question: t('habits.flow.repeat.question'),
    line: repeat.line,
    options: <Answers label={t('habits.flow.repeat.question')} value={repeat.way} onChange={repeat.choose} options={repeat.options} />,
    free: <><RepeatFree {...input} way={repeat.way} />{askedDay && repeat.missesDay ? <p role="alert" className="k-note">{t('habits.flow.repeat.needsDay')}</p> : null}{offer.line}</>,
    primary: { ...useContinue(input.flow), onPress: () => { setAskedDay(repeat.missesDay); if (!repeat.missesDay) input.flow.advance() }, reserved: repeat.reserved },
    secondary: offer.action,
  }
}

function useDurationView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const t = useTranslations()
  const { form } = formHelpers
  const dueTime = form.watch('dueTime') ?? ''
  const dueEndTime = form.watch('dueEndTime') ?? ''
  const setEnd = (value: string) => form.setValue('dueEndTime', value, { shouldDirty: true })
  const [choosingTime, setChoosingTime] = useState(false)
  const duration = deriveGuidedDurationStep({ dueTime, dueEndTime, choosingTime, setChoosingTime, setEnd, t })
  return {
    question: t('habits.flow.duration.question'),
    line: t('habits.sentence.lengthChoices'),
    options: <Answers label={t('habits.flow.duration.question')} value={duration.chosen} onChange={duration.choose} options={duration.options} />,
    free: duration.chosen === 'time' ? <TimeField label={t('habits.form.dueEndTime')} value={toTime24(dueEndTime)} error={duration.error ? t(duration.error) : undefined} onChange={setEnd} onClear={() => setEnd('')} /> : undefined,
    primary: { next: true, label: t('habits.flow.continue'), onPress: () => { if (!validateEndTime(form.getValues('dueTime') ?? '', form.getValues('dueEndTime') ?? '')) flow.advance() } },
  }
}

const buildMoreDoors = createGuidedMoreDoorsBuilder({
  time: Clock, reminder: Bell, reminderKind: Bell, duration: Hourglass, type: Repeat, emoji: Smile,
  'optional:description': FileText, 'optional:checklist': ListChecks, 'optional:subHabits': Subtask,
  'optional:avoid': Ban, 'optional:tags': Tag, 'optional:goals': Target, 'optional:endDate': Flag, 'optional:parent': ListTree,
})

function useMoreView({ flow, formHelpers, fields }: Readonly<DetailInput>): FlowStepView {
  const t = useTranslations()
  const locale = useLocale()
  const { tags } = useTags()
  const goals = useLinkableGoals().data
  const { displayTime } = useTimeFormat()
  const options = buildMoreDoors({
    mode: flow.mode, isGeneral: formHelpers.isGeneral, showEndDate: formHelpers.showEndDate,
    canSplit: typeof fields.children === 'function', hasParent: Boolean(fields.parentField),
    watched: formHelpers.form.watch(), subHabitTitles: fields.subHabitTitles, parentValue: fields.parentValue,
    selectedTagIds: fields.tags.selectedTagIds, tags, selectedGoalIds: fields.selectedGoalIds,
    linkedGoals: fields.linkedGoals, goals, displayTime, locale, t,
  })
  return {
    question: t('habits.flow.more'),
    line: t('habits.flow.more'),
    options: <OptionGrid label={t('habits.flow.more')} onOpen={flow.open} options={options} />,
  }
}

function useEmojiView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const t = useTranslations()
  const { form } = formHelpers
  const typed = form.watch('title')
  const allowanceText = useAiAllowanceCopy()
  const miss = flow.reading ? null : flow.emojiMiss
  return {
    question: t('habits.form.emojiPickerTitle'),
    line: null,
    free: <>
      {miss === 'limit' ? <CapacityNotice message={allowanceText('habits.form.aiSuggestLimitReached')} /> : miss ? <Caption>{t(miss === 'failed' ? 'habits.form.aiSuggestError' : 'habits.form.aiSuggestEmpty')}</Caption> : null}
      <HabitEmojiSelector selectedEmoji={form.watch('emoji') ?? ''} onSelect={flow.chooseEmoji} proposed={flow.proposals.emoji} />
    </>,
    primary: useContinue(flow),
    secondary: typed.trim().length > 0 && !flow.offline ? { label: flow.reading ? t('habits.form.emojiSuggesting') : t('habits.form.emojiSuggest'), icon: OrbitMascotIcon, onPress: () => void flow.suggestEmoji() } : undefined,
  }
}

function useAvoidView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const t = useTranslations()
  const { form } = formHelpers
  const avoid = form.watch('isBadHabit') ?? false
  return {
    question: t('habits.flow.optional.avoid'),
    line: null,
    options: <Answers large label={t('habits.flow.optional.avoid')} value={avoid ? 'yes' : 'no'} onChange={(value, via) => {
      form.setValue('isBadHabit', value === 'yes', { shouldDirty: true })
      if (via === 'arrow') return
      if (value === 'yes') flow.replace('slipAlert')
      else flow.advance()
    }} options={[{ value: 'yes', label: t('habits.flow.optional.yes') }, { value: 'no', label: t('habits.flow.optional.no') }]} />,
  }
}

function useSlipAlertView({ flow, formHelpers, fields }: Readonly<DetailInput>): FlowStepView {
  const t = useTranslations()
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
      <Answers large label={t('habits.flow.optional.slipAlert')} value={enabled ? 'yes' : 'no'} onChange={(value, via) => { if (via !== 'arrow') answer(value); else if (hasProAccess) flow.controller.setSlipAlertEnabled(value === 'yes') }}
        options={[{ value: 'yes', label: t('habits.flow.optional.yes'), hint: hasProAccess ? undefined : t('common.proBadge') }, { value: 'no', label: t('habits.flow.optional.no') }]} />
      <Caption>{t('habits.form.slipAlertDescription')}</Caption>
    </>,
  }
}

function useEndDateView({ flow, formHelpers }: Readonly<DetailInput>): FlowStepView {
  const t = useTranslations()
  const { form } = formHelpers
  const endDate = form.watch('endDate') ?? ''
  const [choosingDay, setChoosingDay] = useState(false)
  const setEnd = (value: string) => form.setValue('endDate', value, { shouldDirty: true })
  const step = deriveGuidedEndDateStep({
    today: flow.today,
    dueDate: form.watch('dueDate') ?? '',
    endDate,
    choosingDay,
    setChoosingDay,
    setEnd,
    onAdvance: () => flow.advance(),
    t,
  })
  return {
    question: t('habits.flow.optional.endDate'),
    line: t('habits.form.endDateHint'),
    options: <Answers label={t('habits.flow.optional.endDate')} value={step.chosen} onChange={step.choose} options={step.options} />,
    free: step.chosen === 'day' ? <DateField label={t('habits.form.endDateQuestion')} value={endDate} placeholder={t('habits.form.endDatePlaceholder')} onChange={setEnd} /> : undefined,
    primary: useContinue(flow),
  }
}

function useHostedViews({ flow, formHelpers, fields }: Readonly<DetailInput>): Partial<Record<HabitFlowStepKey, FlowStepView>> {
  const t = useTranslations()
  const { form } = formHelpers
  return buildOptionalHostedViews({
    t, onContinue: () => flow.advance(), childrenField: fields.children, parentField: fields.parentField,
    descriptionInput: <Input label={t('habits.flow.optional.description')} placeholder={t('habits.flow.optional.descriptionPlaceholder')} hideLabel error={formHelpers.backendFieldErrors.description} focusRequest={backendFormFieldFocusRequest('description', formHelpers.backendFocusField, formHelpers.backendFocusRequest)} value={form.watch('description') ?? ''} onChange={(value) => form.setValue('description', value, { shouldDirty: true })} multiline autoFocus rows={3} maxLength={MAX_HABIT_DESCRIPTION_LENGTH} />,
  })
}

function useRelationViews({ flow, formHelpers, fields }: Readonly<DetailInput>): Partial<Record<HabitFlowStepKey, FlowStepView>> {
  const { form } = formHelpers
  const title = form.watch('title')
  const next = () => flow.advance()
  return {
    'optional:checklist': useChecklistStepView({ items: form.watch('checklistItems') ?? [], onItemsChange: flow.controller.setChecklistItems,
      pendingItemText: fields.pendingChecklistItem, onPendingItemChange: fields.onPendingChecklistItemChange, onContinue: next }),
    'optional:tags': useTagStepView({ tags: fields.tags, title, description: form.watch('description') ?? '', open: flow.current.step === 'optional:tags', onContinue: next }),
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
