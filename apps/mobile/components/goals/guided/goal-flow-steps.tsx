import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import type { GoalType } from '@orbit/shared/types/goal'
import { MAX_GOAL_TITLE_LENGTH, MAX_GOAL_UNIT_LENGTH } from '@orbit/shared/validation'
import {
  buildGoalTitle,
  formatLocaleDate,
  GOAL_DEADLINE_CHOICES,
  getAccountDay,
  isGoalDeadlinePast,
  parseDatePhrase,
  resolveGoalDeadlineChoice,
  goalStepHintFor,
  type GoalDeadlineChoice,
  type GoalDraftPort,
  type GoalFlowStep,
  type GoalStepHint,
} from '@orbit/shared/utils'
import { DateField } from '@/components/ui/date-field'
import { Input } from '@/components/ui/input'
import { Calendar, CalendarDays, Flame, Target, X } from '@/components/ui/icons'
import { OptionCard } from '@/components/ui/option-card'
import { OptionIcon, type OptionGlyph } from '@/components/ui/option-icon'
import { PillButton } from '@/components/ui/pill-button'
import { PrimaryActionSlot } from '@/components/ui/primary-action-slot'
import { SummaryCard, type SummaryChipValue } from '@/components/ui/summary-card'
import { useProfile } from '@/hooks/use-profile'
import { useThemeTokens } from '@/hooks/use-theme-tokens'

export interface GoalStepContext {
  draft: GoalDraftPort
  hint: GoalStepHint | null
  /** Validates the step, then shows its hint or moves on. */
  submit: (step: GoalFlowStep) => void
  advance: () => void
  /** True when the deadline already holds an answer, as the stored goal of an edit does. A fresh draft has none, so no deadline option shows as chosen. */
  deadlineAnswered?: boolean
}

const DEADLINE_ICONS: Record<GoalDeadlineChoice, OptionGlyph> = { none: X, monthEnd: Calendar, yearEnd: CalendarDays }

export function useWhatView({ draft, hint, submit }: GoalStepContext): FlowStepView {
  const { t } = useTranslation()
  const question = t('goals.form.title')
  return {
    question,
    line: t('goals.flow.what.line'),
    free: <Input autoFocus label={question} hideLabel value={draft.description} maxLength={MAX_GOAL_TITLE_LENGTH}
      placeholder={draft.goalType === 'Streak' ? t('goals.form.streakDescriptionPlaceholder') : t('goals.form.descriptionPlaceholder')}
      {...goalStepHintFor(hint, 'description')} onChange={draft.setDescription} onSubmit={() => submit('what')} />,
    primary: { label: t('habits.flow.continue'), onPress: () => submit('what') },
  }
}

export function useTrackView({ draft, advance }: GoalStepContext): FlowStepView {
  const { t } = useTranslation()
  const answer = (type: GoalType) => { draft.chooseType?.(type); advance() }
  return {
    question: t('goals.form.typeQuestion'),
    line: t('goals.flow.track.line'),
    options: <>
      <OptionCard label={t('goals.form.typeStandard')} leading={<OptionIcon icon={Target} />} selected={draft.goalType === 'Standard'} onSelect={() => answer('Standard')} />
      <OptionCard label={t('goals.form.typeStreak')} leading={<OptionIcon icon={Flame} />} selected={draft.goalType === 'Streak'} onSelect={() => answer('Streak')} />
    </>,
  }
}

export function useAmountView({ draft, hint, submit }: GoalStepContext): FlowStepView {
  const { t } = useTranslation()
  const streak = draft.goalType === 'Streak'
  const question = t(streak ? 'goals.form.streakTarget' : 'goals.form.targetValueQuestion')
  return {
    question,
    line: t(streak ? 'goals.flow.amount.streakLine' : 'goals.flow.amount.line'),
    free: <>
      <Input autoFocus label={question} hideLabel kind="number" inputMode="decimal" value={draft.targetValue}
        placeholder={streak ? t('goals.form.streakTargetPlaceholder') : undefined} {...goalStepHintFor(hint, 'targetValue')}
        onChange={draft.setTargetValue} onSubmit={() => submit('amount')} />
      {streak ? null : <Input label={t('goals.form.unitQuestion')} value={draft.unit} maxLength={MAX_GOAL_UNIT_LENGTH}
        placeholder={t('goals.form.unitPlaceholder')} {...goalStepHintFor(hint, 'unit')} onChange={draft.setUnit} onSubmit={() => submit('amount')} />}
    </>,
    primary: { label: t('habits.flow.continue'), onPress: () => submit('amount') },
  }
}

export function useDeadlineView({ draft, advance, deadlineAnswered = false }: GoalStepContext): FlowStepView {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t, i18n } = useTranslation()
  const { profile } = useProfile()
  const timeZone = profile?.timeZone
  const [words, setWords] = useState('')
  const [issue, setIssue] = useState<string | undefined>()
  const [answered, setAnswered] = useState(deadlineAnswered)
  const now = new Date()
  const today = timeZone === undefined ? undefined : getAccountDay(now, timeZone)
  const dayUnknown = today === undefined
  const wordsWait = dayUnknown && words.trim() !== ''
  const choose = (deadline: string) => { setIssue(undefined); setAnswered(true); draft.setDeadline(deadline); advance() }
  const submitWords = () => {
    if (words.trim().length === 0) { advance(); return }
    if (today === undefined) return
    const read = parseDatePhrase(words, { referenceDate: today, locale: i18n.language, timeZone })
    if (read.status !== 'resolved') { setIssue(t('habits.flow.when.unresolved')); return }
    if (isGoalDeadlinePast(read.date, today)) { setIssue(t('goals.form.deadlineInPast')); return }
    choose(read.date)
  }
  return {
    question: t('goals.form.deadlineQuestion'),
    line: t('goals.flow.deadline.line'),
    options: <>
      {GOAL_DEADLINE_CHOICES.map(({ choice, label }) => {
        const value = choice === 'none' ? '' : dayUnknown ? null : resolveGoalDeadlineChoice(choice, now, timeZone)
        return <OptionCard key={choice} label={t(label)} leading={<OptionIcon icon={DEADLINE_ICONS[choice]} />} loading={dayUnknown && choice !== 'none'} selected={value !== null && answered && draft.deadline === value} onSelect={() => { if (value !== null) choose(value) }} />
      })}
    </>,
    free: <>
      <Input label={t('habits.flow.when.freeLabel')} value={words} error={issue}
        onChange={(value) => { setIssue(undefined); setWords(value) }} onSubmit={submitWords} />
      <DateField label={t('habits.flow.when.calendar')} value={draft.deadline} minDate={today} onChange={(date) => { if (date) choose(date) }} />
      <PrimaryActionSlot><PillButton variant="ghost" loading={wordsWait} onClick={submitWords}>{t('habits.flow.continue')}</PillButton></PrimaryActionSlot>
    </>,
  }
}

interface GoalSummaryProps {
  draft: GoalDraftPort
  mode: 'create' | 'edit'
  habitsValue?: string
  habitsEditable?: boolean
  error?: string
  onOpen: (step: GoalFlowStep) => void
}

/** The summary: one card with the goal on top and a chip for each value. A changeable value opens its step, and the answer returns here. A read-only value is a read-only chip. A value with the text of the person wraps inside the card. */
export function GoalSummary({ draft, mode, habitsValue, habitsEditable = true, error, onOpen }: Readonly<GoalSummaryProps>) {
  const { t, i18n } = useTranslation()
  const tokens = useThemeTokens()
  const title = buildGoalTitle(draft.description, draft.targetValue, draft.unit)
  const type = t(draft.goalType === 'Streak' ? 'goals.form.typeStreak' : 'goals.form.typeStandard')
  const amount = `${draft.targetValue} ${draft.unit}`.trim()
  const deadline = draft.deadline ? formatLocaleDate(draft.deadline, i18n.language) : t('goals.flow.deadline.none')
  const chips: SummaryChipValue[] = [
    { key: 'track', label: t('goals.flow.summary.track'), value: type, onPress: mode === 'create' ? () => onOpen('track') : undefined },
    { key: 'amount', label: t('goals.flow.summary.amount'), value: amount, wrap: true, onPress: () => onOpen('amount') },
    { key: 'deadline', label: t('goals.flow.summary.deadline'), value: deadline, onPress: () => onOpen('deadline') },
    ...(habitsValue === undefined ? [] : [{ key: 'habits', label: t('goals.linkedHabits'), value: habitsValue, wrap: true, onPress: habitsEditable ? () => onOpen('habits') : undefined }]),
  ]
  return (
    <View style={styles.group}>
      <SummaryCard lead={null} title={title} titleLabel={t('goals.flow.summary.what')} onTitlePress={() => onOpen('what')} chips={chips} proposedLabel={t('habits.detail.proposed')} lockedLabel={t('common.locked')} />
      {error ? <Text accessibilityRole="alert" style={[styles.error, { color: tokens.statusBadText }]}>{error}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  group: { gap: 12 },
  error: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
})
