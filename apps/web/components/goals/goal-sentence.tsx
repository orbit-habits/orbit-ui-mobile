'use client'

import { Fragment, Suspense, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { goalHabitsWithNew, type GuidedGoalFlowNavigation } from '@orbit/shared/hooks'
import type { GoalType } from '@orbit/shared/types/goal'
import { MAX_GOAL_TITLE_LENGTH, MAX_GOAL_UNIT_LENGTH, MAX_HABITS_PER_GOAL } from '@orbit/shared/validation'
import {
  buildGoalSentence, chosenGoalDeadlineChoice, getAccountDay, GOAL_DEADLINE_CHOICES, GOAL_SENTENCE_NOTES, GOAL_SENTENCE_PARTS, goalAmountFromStepper, goalAmountShown, goalStepHintFor, isGoalDeadlinePast,
  parseDatePhrase, resolveGoalDeadlineChoice, toggleSelectedId, type GoalDeadlineChoice, type GoalDraftPort, type GoalFlowStep, type GoalStepHint,
} from '@orbit/shared/utils'
import { Answers } from '@/components/kit/answers'
import { ChoiceRow } from '@/components/kit/choice-row'
import { Desk } from '@/components/kit/desk'
import { SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceQuestion, SentenceWord } from '@/components/kit/sentence'
import { NumberStepper } from '@/components/kit/number-stepper'
import { PickList } from '@/components/kit/pick-list'
import { FlowTop } from '@/components/kit/top-bar'
import { Caption, ErrorText } from '@/components/kit/words'
import { DateField } from '@/components/ui/date-field'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { useAccountTimeZone } from '@/hooks/use-account-time-zone'
import { goalHabitPicker } from './goal-habits-field'
import { GoalHabitsSelectionNote } from './goal-habits-selection-note'

const { CreateHabitModal, useGoalHabitCreation } = goalHabitPicker
const SENTENCE_SCENE = { act: 'guide', options: { target: 'sky', name: 'book', looks: [[0, 0.05]] } } as const
const READY_SCENES = {
  create: { act: 'beside', options: { target: 'sky', name: 'book', thing: 2, size: 1.2 } },
  edit: { act: 'goalFlag', options: { target: 'sky', size: 1.05 } },
} as const

export interface GoalSentenceProps {
  mode: 'create' | 'edit'
  draft: GoalDraftPort
  flow: GuidedGoalFlowNavigation
  hint: GoalStepHint | null
  submit: (step: GoalFlowStep) => void
  habits?: { ids: string[]; names: string[]; onChange: (ids: string[]) => void; editable: boolean }
  save: { label: string; onPress: () => void; loading: boolean; error?: string }
  requestClose: () => void
  /** A line above the save of the summary, such as the draft that came back. */
  notice?: React.ReactNode
}

interface DeadlinePickKeptByTheFlow { picked: GoalDeadlineChoice | null; setPicked: (choice: GoalDeadlineChoice | null) => void }

function DeadlineDesk({ draft, advance, note, pick }: Readonly<Pick<GoalSentenceProps, 'draft'> & { advance: () => void; note?: string; pick: DeadlinePickKeptByTheFlow }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const locale = useLocale()
  const timeZone = useAccountTimeZone()
  const [words, setWords] = useState('')
  const [issue, setIssue] = useState<string | undefined>()
  const now = new Date()
  const today = timeZone === undefined ? undefined : getAccountDay(now, timeZone)
  const valueOf = (choice: GoalDeadlineChoice) => (choice === 'none' ? '' : today === undefined ? null : resolveGoalDeadlineChoice(choice, now, timeZone))
  const choose = (deadline: string, choice: GoalDeadlineChoice | null = null) => { setIssue(undefined); pick.setPicked(choice); draft.setDeadline(deadline); advance() }
  const chosen = chosenGoalDeadlineChoice(draft.deadline, pick.picked, valueOf)
  const submitWords = () => {
    if (words.trim().length === 0) { advance(); return }
    if (today === undefined) return
    const read = parseDatePhrase(words, { referenceDate: today, locale, timeZone })
    if (read.status !== 'resolved') { setIssue(t('habits.flow.when.unresolved')); return }
    if (isGoalDeadlinePast(read.date, today)) { setIssue(t('goals.form.deadlineInPast')); return }
    choose(read.date)
  }
  return (
    <Desk note={note} ways={<PillButton onClick={submitWords}>{t('habits.flow.continue')}</PillButton>}>
      <Answers label={t('goals.form.deadlineQuestion')} value={chosen} oneLine options={GOAL_DEADLINE_CHOICES.map(({ choice, label }) => ({ value: choice, label: t(label), disabled: valueOf(choice) === null }))} onChange={(choice, via) => { const value = valueOf(choice); if (via !== 'arrow' && value !== null) choose(value, choice) }} />
      <Input label={t('habits.flow.when.freeLabel')} placeholder={t('goals.form.deadlineWordsPlaceholder')} name="goal-deadline-words" value={words} error={issue} onChange={(value) => { setIssue(undefined); setWords(value) }} onSubmit={submitWords} />
      <DateField label={t('habits.flow.when.calendar')} value={draft.deadline} minDate={today} onChange={(date) => { if (date) choose(date) }} />
    </Desk>
  )
}

function HabitsDesk({ habits, goalType }: Readonly<{ habits: NonNullable<GoalSentenceProps['habits']>; goalType: GoalType }>) {
  const t = useTranslations()
  const { creatingHabit, setCreatingHabit, habitFormState, openHabitForm, items, habits: query } = useGoalHabitCreation((afterDismiss: () => void) => afterDismiss())
  const atLimit = habits.ids.length >= MAX_HABITS_PER_GOAL
  return (
    <>
      {query.isError ? <InlineLoadError message={t('goals.form.habitsError')} onRetry={() => void query.refetch()} /> : null}
      {query.isLoading ? <Skeleton variant="settings" rows={3} label={t('goals.form.habitsLoading')} /> : <PickList habits label={t('goals.flow.habits.question')} items={items} selected={new Set(habits.ids)} full={atLimit} searchLabel={t('goals.form.searchHabits')} searchMiss={t('goals.form.searchHabitsMiss')} onToggle={(id) => habits.onChange(toggleSelectedId(habits.ids, id))} />}
      <GoalHabitsSelectionNote selectedIds={habits.ids} goalType={goalType} />
      {atLimit ? <Caption>{t('goals.detail.linkedLimit', { count: MAX_HABITS_PER_GOAL })}</Caption> : null}
      {habitFormState === 'error' ? <ErrorText>{t('goals.form.habitFormError')}</ErrorText> : null}
      <PillButton variant="ghost" loading={habitFormState === 'loading'} onClick={() => void openHabitForm()}>{t('habits.createHabit')}</PillButton>
      {creatingHabit ? <Suspense fallback={null}><CreateHabitModal open onHabitMade={(habitId: string) => habits.onChange(goalHabitsWithNew(habits.ids, habitId))} onOpenChange={(open: boolean) => { if (!open) setCreatingHabit(false) }} /></Suspense> : null}
    </>
  )
}

function TrackRows({ value, onChange }: Readonly<{ value: GoalType; onChange: (type: GoalType) => void }>) {
  const t = useTranslations()
  const types = [{ value: 'Standard', label: t('goals.form.typeStandard') }, { value: 'Streak', label: t('goals.form.typeStreak') }] as const
  return (
    <div role="radiogroup" aria-label={t('goals.form.typeQuestion')}>
      {types.map((type) => <ChoiceRow key={type.value} label={type.label} selected={value === type.value} onSelect={() => onChange(type.value)} />)}
    </div>
  )
}

function StepDesk({ step, props }: Readonly<{ step: GoalFlowStep; props: GoalSentenceProps }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { draft, hint, submit, flow, habits } = props
  const streak = draft.goalType === 'Streak'
  if (step === 'what') {
    return <Input autoFocus label={t('goals.form.title')} hideLabel name="goal-title" value={draft.description} maxLength={MAX_GOAL_TITLE_LENGTH} placeholder={streak ? t('goals.form.streakDescriptionPlaceholder') : t('goals.form.descriptionPlaceholder')} {...goalStepHintFor(hint, 'description')} onChange={draft.setDescription} onSubmit={() => submit('what')} />
  }
  if (step === 'track') {
    return <TrackRows value={draft.goalType} onChange={(type) => { draft.chooseType?.(type); flow.advance() }} />
  }
  if (step === 'amount') {
    const question = t(streak ? 'goals.form.streakTarget' : 'goals.form.targetValueQuestion')
    return (
      <>
        <NumberStepper value={goalAmountShown(draft.targetValue, locale)} min={1} lessLabel={t('goals.form.targetLess')} moreLabel={t('goals.form.targetMore')} onChange={(value) => draft.setTargetValue(goalAmountFromStepper(value, locale))} typing={{ text: draft.targetValue, label: question, onText: draft.setTargetValue, onSubmit: () => submit('amount') }} />
        {goalStepHintFor(hint, 'targetValue').error ? <ErrorText>{goalStepHintFor(hint, 'targetValue').error}</ErrorText> : null}
        {streak ? null : <Input label={t('goals.form.unitQuestion')} hideLabel name="goal-unit" value={draft.unit} maxLength={MAX_GOAL_UNIT_LENGTH} placeholder={t('goals.form.unitPlaceholder')} {...goalStepHintFor(hint, 'unit')} onChange={draft.setUnit} onSubmit={() => submit('amount')} />}
      </>
    )
  }
  return habits ? <HabitsDesk habits={habits} goalType={draft.goalType} /> : null
}

function SentenceText({ props, step, word }: Readonly<{ props: GoalSentenceProps; step: GoalFlowStep; word: (id: GoalFlowStep, text: string, end?: string, disabled?: boolean) => React.ReactNode }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { draft, habits, mode, flow } = props
  const pieces = buildGoalSentence({
    mode, step, trail: flow.current.trail, goalType: draft.goalType, description: draft.description, targetValue: draft.targetValue, unit: draft.unit, deadline: draft.deadline,
    habitNames: habits?.names, habitsEditable: habits?.editable, locale, translate: (key, values) => t(key, values),
  })
  return (
    <Sentence>
      {pieces.map((piece, index) => {
        if (piece.kind === 'text') return <Fragment key={index}>{index > 0 ? ' ' : ''}{piece.text}</Fragment>
        if (piece.kind === 'question') return <SentenceQuestion key={index}>{piece.text}</SentenceQuestion>
        return <Fragment key={index}>{' '}{word(piece.id, piece.text, piece.end, piece.disabled)}</Fragment>
      })}
    </Sentence>
  )
}

/** The goal as one sentence. Each word that can change opens its answers on the desk, and the sentence is complete at each step. */
export function GoalSentence(props: Readonly<GoalSentenceProps>) {
  const t = useTranslations()
  const { mode, flow, save, requestClose } = props
  const [picked, setPicked] = useState<GoalDeadlineChoice | null>(null)
  const step = flow.current.step
  const returning = flow.current.trail.length > 0
  const word = (id: GoalFlowStep, text: string, end?: string, disabled = false) => (
    <SentenceWord key={id} label={t('goalSentence.change', { part: t(GOAL_SENTENCE_PARTS[id]), value: text })} active={step === id} end={end} disabled={disabled} onPress={() => flow.open(id)}>{text}</SentenceWord>
  )
  const top = <FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', { position: 1, total: 1 })} backLabel={t('habits.flow.back')} closeLabel={t('habits.flow.close')} onBack={flow.canGoBack ? flow.back : requestClose} onClose={requestClose} />
  if (step === 'what' && mode === 'create' && !returning) {
    return <SentenceScreen top={top} scene={SENTENCE_SCENE} title={t('goals.flow.what.title')} desk={<Desk note={t('goals.flow.what.line')} ways={<PillButton onClick={() => props.submit('what')}>{t('habits.flow.continue')}</PillButton>}><StepDesk step="what" props={props} /></Desk>} />
  }
  const sentence = <SentenceText props={props} step={step} word={word} />
  const saveWays = <><PillButton loading={save.loading} onClick={save.onPress}>{save.label}</PillButton></>
  const next = step === 'what' || step === 'amount' || step === 'habits' ? <PillButton onClick={() => (step === 'habits' ? flow.advance() : props.submit(step))}>{t('habits.flow.continue')}</PillButton> : undefined
  const note = GOAL_SENTENCE_NOTES[step] ? t(GOAL_SENTENCE_NOTES[step] ?? '') : undefined
  const saving = <div className="k-foot">{props.notice}{saveWays}{save.error ? <ErrorText>{save.error}</ErrorText> : null}</div>
  const answers = <Desk note={note} ways={next}><StepDesk step={step} props={props} /></Desk>
  const byStep: Partial<Record<GoalFlowStep, React.ReactNode>> = { deadline: <DeadlineDesk draft={props.draft} advance={flow.advance} note={note} pick={{ picked, setPicked }} />, summary: saving }
  const desk = byStep[step] ?? answers
  return <SentenceScreen top={top} scene={step === 'summary' ? READY_SCENES[mode] : SENTENCE_SCENE} sentence={sentence} desk={desk} />
}
