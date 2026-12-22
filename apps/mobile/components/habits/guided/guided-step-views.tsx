'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { SHORT_PHONE_HEIGHT, WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { backendFormFieldFocusRequest, resolveBackendFormFieldMessage } from '@orbit/shared/hooks'
import type { WhenPreview } from '@orbit/shared/hooks/guided-habit-flow-core'
import { buildHabitUnderstandingSentence, createAstraAllowanceTranslator, describeDateReadFailure, describeHabitFlowSummary, phraseLineKey, proposedWhenChoice, summaryValueStep, toTime24, HABIT_TIME_OPTIONS, type HabitFlowAnswerFields, type HabitWhenChoice, type HabitFormCommonProps } from '@orbit/shared/utils'
import { MAX_HABIT_TITLE_LENGTH } from '@orbit/shared/validation'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import type { TagSelectionState } from '@/hooks/use-tag-selection'
import { useProfile } from '@/hooks/use-profile'
import { useTimeFormat } from '@/hooks/use-time-format'
import { DateField } from '@/components/ui/date-field'
import { Bell, BellRing, Calendar, CalendarCheck, CheckCircle, Clock, Clock3, FastForward, Moon, Repeat, Sun, X } from '@/components/ui/icons'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { Input } from '@/components/ui/input'
import { OptionCard } from '@/components/ui/option-card'
import { OptionIcon, type OptionGlyph } from '@/components/ui/option-icon'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { Proposed } from '@/components/ui/proposed'
import { Skeleton } from '@/components/ui/skeleton'
import { SummaryCard, SummaryLink, type SummaryChipValue } from '@/components/ui/summary-card'
import { TimeField } from '@/components/ui/time-field'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { HabitEmojiSelector } from '../habit-form-fields/habit-emoji-selector'
import { HabitTypeField } from '../habit-form-fields/habit-type-field'
import { createStyles as createFormStyles } from '../habit-form-fields/styles'
import { PhraseField } from './phrase-field'
import type { useGuidedHabitFlow } from './use-guided-habit-flow'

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
}

interface ViewInput {
  flow: GuidedFlow
  formHelpers: HabitFormHelpers
}

const WHEN_ICONS: Record<HabitWhenChoice, OptionGlyph> = { today: CalendarCheck, tomorrow: FastForward, everyDay: Repeat, noDate: Calendar }
const TIME_ICONS: Record<(typeof HABIT_TIME_OPTIONS)[number], OptionGlyph> = { '08:00': Sun, '14:00': Clock, '20:00': Moon }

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
  const submit = () => {
    if (title.trim().length === 0) { setHint(t('habits.flow.what.hint')); setFocusRequest((request) => request + 1); return }
    void flow.leavePhrase()
  }
  return {
    question: t('habits.flow.what.question'),
    line: flow.offline ? t('habits.flow.orbit.offline') : t(phraseLineKey(title, parts !== null), { parts: parts ?? '' }),
    free: <PhraseField label={t('habits.flow.what.label')} value={title} placeholder={t('habits.flow.what.placeholder')} maxLength={MAX_HABIT_TITLE_LENGTH} hint={hint ?? serverError}
      marks={flow.mode === 'create' ? flow.localRead.consumed : []} marksLabel={t('habits.form.understood')}
      focusRequest={focusRequest || backendFormFieldFocusRequest('title', formHelpers.backendFocusField, formHelpers.backendFocusRequest)}
      onChange={(value) => { setHint(undefined); flow.changeTitle(value) }} />,
    primary: { label: t('habits.flow.continue'), onPress: submit },
  }
}

const WHEN_REFUSAL_KEYS = {
  past: 'habits.flow.when.past',
  unresolved: 'habits.flow.when.unresolved',
  taskRepeat: 'habits.form.recurrenceRequiresHabit',
} as const

export function useWhenView({ flow, formHelpers }: Readonly<ViewInput>): FlowStepView {
  const { t, i18n } = useTranslation()
  const tokens = useTokens()
  const { profile } = useProfile()
  const allowanceText = createAstraAllowanceTranslator(t, profile, i18n.language)
  const [text, setText] = useState<string | null>(null)
  const [issue, setIssue] = useState<string | undefined>()
  const [held, setHeld] = useState<{ step: string; preview: WhenPreview | null } | null>(null)
  const { form } = formHelpers
  const dueDate = form.watch('dueDate') ?? ''
  const preview = held?.step === flow.current.step ? held.preview : null
  const setPreview = (value: WhenPreview | null) => setHeld({ step: flow.current.step, preview: value })
  const shownDate = preview?.kind === 'date' ? preview.date : dueDate
  const repeatWords = preview?.kind === 'repeat' ? preview.text : undefined
  const summary = useSummaryValues(formHelpers)
  const proposed = flow.proposals.schedule
  const guess = proposed ? proposedWhenChoice({ ...form.watch(), isGeneral: formHelpers.isGeneral }, flow.today ?? undefined) : null
  const keeping = proposed && text === null
  const shownText = text ?? (proposed && guess === null ? summary.when : '')
  const dayUnknown = flow.today === null
  const wordsWait = dayUnknown && !keeping && shownText.trim() !== ''
  const askOrbit = async (words: string) => {
    const read = await flow.interpretWhenWords(words)
    if (read.kind === 'stale') return
    if (read.kind === 'resolved') { setPreview(null); setIssue(undefined); return }
    setIssue(read.kind === 'failed' ? describeDateReadFailure(read.error, allowanceText) : t(WHEN_REFUSAL_KEYS[read.kind]))
  }
  const submitText = () => {
    if (flow.interpretingDate) return
    if (keeping || (shownText.trim() === '' && dueDate !== '')) { flow.keepProposedWhen(); return }
    const refusal = flow.readWhenWords(shownText)
    if (!refusal) setPreview(null)
    if (refusal === 'unresolved') { setIssue(undefined); void askOrbit(shownText); return }
    setIssue(refusal ? t(WHEN_REFUSAL_KEYS[refusal]) : undefined)
  }
  const typeText = (value: string) => {
    setText(value)
    setIssue(undefined)
    setPreview(flow.previewWhenWords(value))
  }
  const dropWords = () => { setText(null); setIssue(undefined); setPreview(null) }
  const proposedLabel = t('habits.detail.proposed')
  const quick = (choice: HabitWhenChoice, label: string) => (
    <OptionCard key={choice} label={label} leading={<OptionIcon icon={WHEN_ICONS[choice]} />} selected={guess === choice} loading={dayUnknown && choice !== 'noDate'} proposed={guess === choice ? { label: proposedLabel } : undefined} onSelect={() => { dropWords(); flow.answerWhen(choice) }} />
  )
  return {
    question: t('habits.flow.when.question'),
    line: t('habits.flow.when.line'),
    options: <>
      {quick('today', t('habits.flow.when.today'))}
      {quick('tomorrow', t('habits.flow.when.tomorrow'))}
      {quick('everyDay', t('habits.flow.when.everyDay'))}
      {quick('noDate', t('habits.flow.when.noDate'))}
    </>,
    free: <>
      <Proposed keepMounted inset proposed={keeping && guess === null} scope="field" label={proposedLabel}>
        <Input label={t('habits.flow.when.freeLabel')} value={shownText} placeholder={t('habits.flow.when.freePlaceholder')} error={issue} hint={issue ? undefined : repeatWords} trailing={flow.interpretingDate ? <View accessible accessibilityLabel={t('habits.form.dateInterpreting')} accessibilityState={{ busy: true }}><OrbitMascot size={16} color={tokens.fg3} reading /></View> : undefined} onChange={typeText} onSubmit={submitText} />
      </Proposed>
      <DateField label={t('habits.flow.when.calendar')} value={shownDate} minDate={flow.mode === 'create' ? flow.today ?? undefined : undefined} onChange={(date) => { if (date) { dropWords(); flow.chooseDate(date) } }} />
    </>,
    primary: { label: t('habits.flow.continue'), onPress: submitText, loading: wordsWait, variant: proposed ? undefined : 'ghost' },
  }
}

export function useTimeView({ flow, formHelpers }: Readonly<ViewInput>): FlowStepView {
  const { t } = useTranslation()
  const { displayTime } = useTimeFormat()
  const dueTime = formHelpers.form.watch('dueTime') ?? ''
  const proposed = flow.proposals.time
  const proposedLabel = t('habits.detail.proposed')
  const isQuickTime = (HABIT_TIME_OPTIONS as readonly string[]).includes(dueTime)
  return {
    question: t('habits.flow.time.question'),
    line: t('habits.flow.time.line'),
    options: <>
      {HABIT_TIME_OPTIONS.map((time) => (
        <OptionCard key={time} label={displayTime(time)} leading={<OptionIcon icon={TIME_ICONS[time]} />} selected={dueTime === time} proposed={proposed && dueTime === time ? { label: proposedLabel } : undefined} onSelect={() => flow.answerTime(time)} />
      ))}
      <OptionCard label={t('habits.flow.time.none')} leading={<OptionIcon icon={X} />} onSelect={() => flow.answerTime(null)} />
    </>,
    free: (
      <Proposed keepMounted inset proposed={proposed && !isQuickTime} scope="field" label={proposedLabel}>
        <TimeField label={t('habits.flow.time.freeLabel')} value={toTime24(dueTime)} onChange={flow.answerTime} onClear={() => flow.answerTime(null)} onTyping={flow.touchTime} />
      </Proposed>
    ),
    ...(proposed || flow.awaitsProposal ? { primary: { label: t('habits.flow.continue'), onPress: () => flow.answerTime(dueTime), reserved: !proposed } } : {}),
  }
}

export function useReminderView({ flow, formHelpers }: Readonly<ViewInput>): FlowStepView {
  const { t } = useTranslation()
  const { displayTime } = useTimeFormat()
  return {
    question: t('habits.flow.reminder.question', { time: displayTime(formHelpers.form.watch('dueTime') ?? '') }),
    line: t('habits.flow.reminder.line'),
    options: <>
      <OptionCard label={t('habits.flow.reminder.yes')} leading={<OptionIcon icon={BellRing} />} onSelect={() => flow.answerReminder(true)} />
      <OptionCard label={t('habits.flow.reminder.no')} leading={<OptionIcon icon={Bell} />} onSelect={() => flow.answerReminder(false)} />
    </>,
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

function SummaryCardSkeleton() {
  const { t } = useTranslation()
  return (
    <View accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel={t('common.loading')} testID="summary-skeleton" style={styles.group}>
      <View testID="summary-skeleton-card" style={styles.skeletonCard}><Skeleton variant="fill" grouped /></View>
      <View testID="summary-skeleton-link" style={styles.skeletonLink}><Skeleton variant="fill" grouped /></View>
    </View>
  )
}

function SummaryRows({ flow, formHelpers, props }: Readonly<ViewInput & { props: GuidedHabitFlowProps }>) {
  const { t } = useTranslation()
  const tokens = useTokens()
  const formStyles = useMemo(() => createFormStyles(tokens), [tokens])
  const { form } = formHelpers
  const typed = form.watch('title')
  const title = flow.savedTitle(typed, formHelpers.isGeneral)
  const values = useSummaryValues(formHelpers)
  const item = { itemType: form.watch('itemType'), isGeneral: formHelpers.isGeneral }
  const chips: SummaryChipValue[] = [
    { key: 'type', label: t('habits.flow.summary.type'), value: values.type, leading: item.itemType === 'task' ? <CheckCircle size={16} color={tokens.fg2} /> : <Repeat size={16} color={tokens.fg2} />, onPress: () => flow.open('type') },
    { key: 'when', label: t('habits.flow.summary.when'), value: values.when, leading: <Calendar size={16} color={tokens.fg2} />, proposed: flow.proposals.schedule, locked: props.lockedGeneral === true, onPress: () => flow.open(summaryValueStep('when', item)) },
    ...(!formHelpers.isGeneral ? [{ key: 'time', label: t('habits.flow.summary.time'), value: values.time, leading: <Clock size={16} color={tokens.fg2} />, proposed: flow.proposals.time, onPress: () => flow.open('time') }] : []),
    ...(!formHelpers.isGeneral && values.timed ? [{ key: 'duration', label: t('habits.flow.summary.duration'), value: values.duration, leading: <Clock3 size={16} color={tokens.fg2} />, onPress: () => flow.open('duration') }] : []),
    { key: 'reminder', label: t('habits.flow.summary.reminder'), value: values.reminder, leading: <Bell size={16} color={tokens.fg2} />, onPress: () => flow.open(summaryValueStep('reminder', item)) },
  ]
  return <SummaryCard title={title} titleLabel={t('habits.flow.summary.title')} onTitlePress={() => flow.open('what')} chips={chips} proposedLabel={t('habits.detail.proposed')} lockedLabel={t('common.locked')}
    lead={<HabitEmojiSelector tokens={tokens} styles={formStyles} selectedEmoji={form.watch('emoji') ?? ''} onSelect={flow.chooseEmoji} proposed={flow.proposals.emoji}
      onSuggest={() => void flow.suggestEmoji()} canSuggest={typed.trim().length > 0 && !flow.offline} isSuggesting={flow.reading} />} />
}

export function useSummaryView({ flow, formHelpers, props }: Readonly<ViewInput & { props: GuidedHabitFlowProps }>): FlowStepView {
  const { t } = useTranslation()
  const tokens = useTokens()
  const { width, height } = useWindowDimensions()
  const short = width < WIDE_DESKTOP_BREAKPOINT && height <= SHORT_PHONE_HEIGHT
  const fromConversation = props.fromConversation ? t('habits.form.fromConversation') : t('habits.flow.confirm.line')
  const detailsReady = !props.detailsLoading && !props.detailsError
  const waiting = props.detailsLoading ? <SummaryCardSkeleton /> : props.detailsError ? <InlineLoadError message={props.detailsError.message} onRetry={props.detailsError.onRetry} /> : null
  return {
    question: t('habits.flow.confirm.question'),
    line: flow.offline ? t('habits.flow.orbit.offline') : fromConversation,
    free: <View style={[styles.group, short ? styles.groupShort : null]}>
      {waiting ?? <SummaryRows flow={flow} formHelpers={formHelpers} props={props} />}
      {props.notice}
      {props.saveError ? <Text accessibilityRole="alert" style={[styles.error, { color: tokens.statusBadText }]}>{props.saveError}</Text> : null}
      {detailsReady ? <SummaryLink label={t('habits.flow.more')} onPress={() => flow.open('more')} /> : null}
    </View>,
    primary: { label: props.createLabel, onPress: () => props.onSubmit({ stepCount: flow.steps.length, usedAiRead: flow.usedAiRead }), loading: props.pending || Boolean(props.detailsLoading), disabled: !props.detailsLoading && Boolean(props.detailsError) },
  }
}

const styles = StyleSheet.create({
  group: { gap: 12 },
  groupShort: { gap: 8 },
  skeletonCard: { height: 224, width: '100%', borderRadius: 20, overflow: 'hidden' },
  skeletonLink: { height: 48, width: 160, alignSelf: 'center', borderRadius: 12, overflow: 'hidden' },
  error: { fontFamily: 'Geist_400Regular', fontSize: 14 },
})
