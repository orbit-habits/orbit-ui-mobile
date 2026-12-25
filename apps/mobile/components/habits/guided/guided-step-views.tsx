'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { backendFormFieldFocusRequest, resolveBackendFormFieldMessage } from '@orbit/shared/hooks'
import type { WhenPreview } from '@orbit/shared/hooks/guided-habit-flow-core'
import { agreeHourArticle, ONBOARDING_STARTERS, formatLocaleDate, buildHabitUnderstandingSentence, createAstraAllowanceTranslator, describeDateReadFailure, describeHabitFlowSummary, describeReminderTimes, habitReminderChange, phraseLineKey, proposedWhenChoice, shiftCalendarDate, toTime24, HABIT_TIME_OPTIONS, type HabitFlowAnswerFields, type HabitFlowStepKey, type HabitWhenChoice, type HabitFormCommonProps } from '@orbit/shared/utils'
import { formatConjunctionList } from '@orbit/shared/utils/conjunction-list'
import { MAX_HABIT_TITLE_LENGTH } from '@orbit/shared/validation'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import type { TagSelectionState } from '@/hooks/use-tag-selection'
import { useProfile } from '@/hooks/use-profile'
import { useTimeFormat } from '@/hooks/use-time-format'
import { DateField } from '@/components/ui/date-field'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { Input } from '@/components/ui/input'
import { OrbitMascot, OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import { Answers } from '@/components/kit/answers'
import { HourRuler } from '@/components/kit/hour-ruler'
import { minutesOfClock } from '@orbit/shared/utils/hour-ruler'
import { TimeField } from '@/components/ui/time-field'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { HabitTypeField } from '../habit-form-fields/habit-type-field'
import { HOUR_FALLBACK } from './habit-sentence-frame'
import { PhraseField } from './phrase-field'
import type { useGuidedHabitFlow } from './use-guided-habit-flow'
import { Bell, Calendar, Settings2 } from '@/components/ui/icons'

export type GuidedFlow = ReturnType<typeof useGuidedHabitFlow>

/** The inputs of every detail question: the same props the full form takes, so both views share one form state. */
export type GuidedHabitFields = Omit<HabitFormCommonProps<HabitFormHelpers, TagSelectionState, ReactNode>, 'formHelpers'> & HabitFlowAnswerFields & {
  /** The Pro row of the slip alert opens the upgrade route. */
  onUpgrade: () => void
}

export interface GuidedHabitCompletion {
  stepCount: number
  usedAiRead: boolean
}

export interface GuidedHabitFlowProps {
  mode?: 'create' | 'edit'
  startStep?: HabitFlowStepKey
  formHelpers: HabitFormHelpers
  fields: GuidedHabitFields
  lockedGeneral: boolean | null
  fromConversation: boolean
  pending: boolean
  /** An edit whose stored details still load. The summary shows a skeleton for each row and the save stays off. */
  detailsLoading?: boolean
  /** An edit whose stored details did not load. The summary states it with a retry and the save stays off. */
  detailsError?: { message: string; onRetry: () => void } | null
  /** The server message of a failed save. The flow stays on the summary. */
  saveError: string | null
  /** The capacity, Pro or queue notice of a save. It shows on the summary. */
  notice?: ReactNode
  createLabel: string
  onSubmit: (completion: GuidedHabitCompletion) => void
  onClose: () => void
  stepBack?: { current: (() => void) | null }
}

interface ViewInput {
  flow: GuidedFlow
  formHelpers: HabitFormHelpers
}

function useTokens() {
  const { currentScheme, currentTheme } = useAppTheme()
  return useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
}

function usePhraseParts({ flow, formHelpers }: Readonly<ViewInput>): string | null {
  const { t, i18n } = useTranslation()
  const { form, daysList } = formHelpers
  if (flow.mode !== 'create' || flow.localRead.consumed.length === 0) return null
  const translate = (key: string, values?: Record<string, unknown>) => t(key, values)
  const parts = buildHabitUnderstandingSentence(form.watch('days') ?? [], daysList, form.watch('isFlexible') ?? false, form.watch('frequencyUnit'), form.watch('frequencyQuantity') ?? 1,
    form.watch('dueTime') ?? '', i18n.language, translate, form.watch('intervalWeeks') ?? 1, form.watch('monthDays') ?? [])
  return parts ? `${parts.charAt(0).toLocaleLowerCase(i18n.language)}${parts.slice(1)}` : null
}

export function usePhraseView({ flow, formHelpers }: Readonly<ViewInput>): FlowStepView {
  const { t } = useTranslation()
  const { form } = formHelpers
  const title = form.watch('title')
  const [hint, setHint] = useState<string | undefined>()
  const [focusRequest, setFocusRequest] = useState(0)
  const parts = usePhraseParts({ flow, formHelpers })
  const serverError = resolveBackendFormFieldMessage(formHelpers.backendFieldErrors.title, form.formState.errors.title?.message, t)
  const withPhrase = (go: () => void) => () => {
    if (title.trim().length === 0) { setHint(t('habits.flow.what.hint')); setFocusRequest((request) => request + 1); return }
    go()
  }
  const submit = withPhrase(() => { void flow.leavePhrase() })
  return {
    question: t('habits.flow.what.question'),
    line: flow.offline ? t('habits.flow.orbit.offline') : t(phraseLineKey(title, parts !== null), { parts: parts ?? '' }),
    free: <>
      <PhraseField label={t('habits.flow.what.label')} value={title} placeholder={t('habits.flow.what.placeholder')} maxLength={MAX_HABIT_TITLE_LENGTH} hint={hint ?? serverError}
        marks={flow.mode === 'create' ? flow.localRead.consumed : []} marksLabel={t('habits.form.understood')}
        focusRequest={focusRequest || backendFormFieldFocusRequest('title', formHelpers.backendFocusField, formHelpers.backendFocusRequest)}
        onChange={(value) => { setHint(undefined); form.clearErrors('title'); flow.changeTitle(value) }} />
      <Answers label={t('habits.flow.what.examples')} value={null} onChange={(key) => { setHint(undefined); flow.changeTitle(t(`onboarding.flow.what.starters.${key}`)) }}
        options={ONBOARDING_STARTERS.map((key) => ({ value: key, label: t(`onboarding.flow.what.starterLabels.${key}`) }))} />
    </>,
    primary: { label: t('habits.flow.continue'), onPress: submit },
    secondary: { label: flow.reading ? t('habits.form.emojiSuggesting') : t('habits.form.emojiSuggest'), icon: OrbitMascotIcon, onPress: withPhrase(() => { flow.open('emoji'); void flow.suggestEmoji() }) },
  }
}

const WHEN_REFUSAL_KEYS = {
  past: 'habits.flow.when.past',
  unresolved: 'habits.flow.when.unresolved',
  taskRepeat: 'habits.form.recurrenceRequiresHabit',
} as const

function scheduleChoice(values: { frequencyUnit?: unknown; isFlexible?: boolean; days?: readonly string[] | null }): 'fixed' | null {
  return values.frequencyUnit || values.isFlexible || (values.days ?? []).length > 0 ? 'fixed' : null
}

function whenPreviewWords(preview: WhenPreview | null, locale: string): string | undefined {
  if (!preview) return undefined
  return preview.kind === 'repeat' ? preview.text : formatLocaleDate(preview.date, locale, { weekday: 'long', day: 'numeric', month: 'long' })
}

function whenDraft({ proposed, text, guess, proposedWords }: Readonly<{ proposed: boolean; text: string | null; guess: string | null; proposedWords: string }>) {
  return { keeping: proposed && text === null, shownText: text ?? (proposed && guess === null ? proposedWords : '') }
}

export function useWhenView({ flow, formHelpers }: Readonly<ViewInput>): FlowStepView {
  const { t, i18n } = useTranslation()
  const tokens = useTokens()
  const { profile } = useProfile()
  const allowanceText = createAstraAllowanceTranslator(t, profile, i18n.language)
  const [text, setText] = useState<string | null>(null)
  const [calendarAsked, setCalendarAsked] = useState(false)
  const [issue, setIssue] = useState<string | undefined>()
  const [held, setHeld] = useState<{ step: string; preview: WhenPreview | null } | null>(null)
  const { form } = formHelpers
  const dueDate = form.watch('dueDate') ?? ''
  const preview = held?.step === flow.current.step ? held.preview : null
  const setPreview = (value: WhenPreview | null) => setHeld({ step: flow.current.step, preview: value })
  const shownDate = preview?.kind === 'date' ? preview.date : dueDate
  const repeatWords = whenPreviewWords(preview, i18n.language)
  const summary = useSummaryValues(formHelpers)
  const proposed = flow.proposals.schedule
  const answered = flow.answers.when || proposed || flow.mode === 'edit'
  const guess = answered ? proposedWhenChoice({ ...form.watch(), isGeneral: formHelpers.isGeneral }, flow.today ?? undefined) : null
  const { keeping, shownText } = whenDraft({ proposed, text, guess, proposedWords: summary.when })
  const dayUnknown = flow.today === null
  const wordsWait = dayUnknown && !keeping && shownText.trim() !== ''
  const askOrbit = async (words: string) => {
    const read = await flow.interpretWhenWords(words)
    if (read.kind === 'stale') return
    if (read.kind === 'resolved') { setPreview(null); setIssue(undefined); return }
    setIssue(read.kind === 'failed' ? describeDateReadFailure(read.error, allowanceText) : t(WHEN_REFUSAL_KEYS[read.kind]))
  }
  const typeText = (value: string) => {
    setText(value)
    setIssue(undefined)
    setPreview(flow.previewWhenWords(value))
  }
  const dropWords = () => { setText(null); setIssue(undefined); setPreview(null) }
  const proposedLabel = t('habits.detail.proposed')
  const day = (offset: number) => (flow.today === null ? undefined : String(Number(shiftCalendarDate(flow.today, offset).slice(8, 10))))
  const chosenWhen = answered ? guess ?? scheduleChoice(form.watch()) : null
  const choose = (value: string) => {
    dropWords()
    if (value === 'fixed') flow.open('repeat')
    else flow.answerWhen(value as HabitWhenChoice)
  }
  const submitText = () => {
    if (flow.interpretingDate) return
    if (keeping || (shownText.trim() === '' && dueDate !== '')) { flow.keepProposedWhen(); return }
    if (shownText.trim() === '' && chosenWhen) { choose(chosenWhen); return }
    const refusal = flow.readWhenWords(shownText)
    if (!refusal) setPreview(null)
    if (refusal === 'unresolved') { setIssue(undefined); void askOrbit(shownText); return }
    setIssue(refusal ? t(WHEN_REFUSAL_KEYS[refusal]) : undefined)
  }
  const nothingYet = shownText.trim() === '' && !chosenWhen && dueDate === ''
  return {
    question: t('habits.flow.when.question'),
    options: <Answers label={t('habits.flow.when.question')} value={chosenWhen} onChange={choose} options={[
      { value: 'today', label: t('habits.flow.when.today'), hint: day(0), disabled: dayUnknown },
      { value: 'tomorrow', label: t('habits.flow.when.tomorrow'), hint: day(1), disabled: dayUnknown },
      { value: 'everyDay', label: t('habits.flow.when.everyDay'), disabled: dayUnknown },
      { value: 'fixed', label: t('onboarding.flow.guided.mode.fixed') },
      { value: 'noDate', label: t('habits.flow.when.noDate') },
    ]} />,
    free: <>
      <Input label={t('habits.flow.when.freeLabel')} proposed={keeping && guess === null ? { label: proposedLabel } : undefined} value={shownText} placeholder={t('habits.flow.when.freePlaceholder')} error={issue} hint={issue ? undefined : repeatWords} trailing={flow.interpretingDate ? <View accessible accessibilityLabel={t('habits.form.dateInterpreting')} accessibilityState={{ busy: true }}><OrbitMascot size={16} color={tokens.fg3} reading /></View> : undefined} onChange={typeText} onSubmit={submitText} />
      {calendarAsked ? <DateField label={t('habits.flow.when.calendar')} value={shownDate} minDate={flow.mode === 'create' ? flow.today ?? undefined : undefined} onChange={(date) => { if (date) { dropWords(); flow.chooseDate(date) } }} /> : null}
    </>,
    primary: { label: t('habits.flow.continue'), onPress: submitText, loading: wordsWait, reserved: nothingYet },
    secondary: calendarAsked ? undefined : { label: t('nav.calendar'), icon: Calendar, onPress: () => setCalendarAsked(true) },
  }
}

export function useTimeView({ flow, formHelpers }: Readonly<ViewInput>): FlowStepView {
  const { t } = useTranslation()
  const { displayTime } = useTimeFormat()
  const uses12 = /[ap]\.?\s?m/i.test(displayTime('13:00'))
  const dueTime = formHelpers.form.watch('dueTime') ?? ''
  const shown = toTime24(dueTime) || HOUR_FALLBACK
  const [writing, setWriting] = useState(false)
  const none = dueTime === '' && flow.answers.time
  const exact = writing || (dueTime !== '' && minutesOfClock(shown) % 30 !== 0)
  const quick = (HABIT_TIME_OPTIONS as readonly string[]).includes(shown) && dueTime !== '' ? shown : null
  const setHour = (value: string) => { flow.touchTime(); formHelpers.form.setValue('dueTime', value, { shouldDirty: true }) }
  const pick = (value: string) => {
    if (value === 'exact') { setWriting(true); if (dueTime === '') setHour(shown); return }
    setWriting(false)
    flow.answerTime(value === 'none' ? null : value)
  }
  return {
    question: t('habits.flow.time.question'),
    line: t('onboarding.flow.when.timeLabel'),
    options: <>
      {exact ? null : <HourRuler value={shown} label={t('habits.sentence.hourLabel')} uses12HourClock={uses12} formatTime={displayTime} onChange={setHour} />}
      <Answers label={t('habits.flow.time.question')} value={exact ? 'exact' : none ? 'none' : quick} onChange={pick} options={[
        ...HABIT_TIME_OPTIONS.map((time) => ({ value: time, label: displayTime(time) })),
        { value: 'none', label: t('habits.flow.time.none') },
        { value: 'exact', label: t('habits.flow.time.freeLabel') },
      ]} />
    </>,
    free: exact ? <TimeField label={t('habits.flow.time.freeLabel')} value={toTime24(dueTime)} onChange={setHour} onClear={() => { setWriting(false); setHour('') }} /> : undefined,
    primary: { label: t('habits.flow.continue'), onPress: () => flow.answerTime(none ? null : shown) },
  }
}

const REMINDER_CHOICES = [0, 5, 15, 60] as const

export function useReminderView({ flow, formHelpers, fields }: Readonly<ViewInput & { fields: GuidedHabitFields }>): FlowStepView {
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  const enabled = formHelpers.form.watch('reminderEnabled') ?? false
  const times = enabled ? fields.reminderTimes : []
  const toggle = (value: string) => {
    if (value === 'none') { fields.onReminderTimesChange([]); flow.answerReminder(false); return }
    const next = habitReminderChange(times, Number(value), formHelpers.form.getValues())
    if (next.dropsRepeat) formHelpers.form.setValue('repeatReminder', null, { shouldDirty: true })
    fields.onReminderTimesChange(next.times)
    flow.controller.setReminderEnabled(next.enabled)
  }
  const options = [...new Set([...REMINDER_CHOICES, ...times])].sort((a, b) => a - b).map((minutes) => ({ value: String(minutes), label: describeReminderTimes([minutes], (key, values) => t(key, values), (items) => formatConjunctionList(items, i18n.language)) }))
  return {
    question: agreeHourArticle(t('habits.flow.reminder.question', { time: displayTime(formHelpers.form.watch('dueTime') ?? '') })),
    line: t('habits.flow.reminder.line'),
    options: <Answers multiple label={t('habits.sentence.reminderChoices')} value={enabled ? times.map(String) : ['none']} onChange={toggle} options={[...options, { value: 'none', label: t('habits.flow.reminder.no') }]} />,
    primary: { label: t('habits.flow.continue'), onPress: () => flow.advance() },
    secondary: { label: t('habits.sentence.otherReminders'), icon: Bell, onPress: () => flow.open('reminderKind') },
  }
}

export function useTypeView({ flow, formHelpers, lockedGeneral }: Readonly<ViewInput & { lockedGeneral: boolean | null }>): FlowStepView {
  const { t } = useTranslation()
  return {
    question: t('habits.flow.type.question'),
    line: t('habits.flow.type.line'),
    free: <HabitTypeField formHelpers={{ ...formHelpers, chooseItemType: flow.chooseItemType }} lockedGeneral={lockedGeneral} onChange={(type) => { flow.markTypeDeliberate(type); flow.advance() }} />,
  }
}

function useSummaryValues(formHelpers: HabitFormHelpers) {
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  return describeHabitFlowSummary({ ...formHelpers.form.watch(), isGeneral: formHelpers.isGeneral }, { translate: (key, values) => t(key, values), locale: i18n.language, displayTime })
}

export function useSummaryView({ flow, props }: Readonly<ViewInput & { props: GuidedHabitFlowProps }>): FlowStepView {
  const { t } = useTranslation()
  const tokens = useTokens()
  const fromConversation = props.fromConversation ? t('habits.form.fromConversation') : null
  const detailsReady = !props.detailsLoading && !props.detailsError
  return {
    question: t('habits.flow.confirm.question'),
    line: flow.offline ? t('habits.flow.orbit.offline') : fromConversation,
    free: <>
      {props.detailsError ? <InlineLoadError message={props.detailsError.message} onRetry={props.detailsError.onRetry} /> : null}
      {props.notice}
      {props.saveError ? <Text accessibilityRole="alert" style={[styles.error, { color: tokens.statusBadText }]}>{props.saveError}</Text> : null}
    </>,
    primary: { label: props.createLabel, onPress: () => props.onSubmit({ stepCount: flow.steps.length, usedAiRead: flow.usedAiRead }), loading: props.pending || Boolean(props.detailsLoading), disabled: !props.detailsLoading && Boolean(props.detailsError) },
    secondary: detailsReady ? { label: t('habits.flow.more'), icon: Settings2, onPress: () => flow.open('more') } : undefined,
  }
}

const styles = StyleSheet.create({
  error: { fontFamily: 'Geist_400Regular', fontSize: 14 },
})
