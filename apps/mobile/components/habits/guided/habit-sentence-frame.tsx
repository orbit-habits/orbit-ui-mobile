import { useEffect, useRef, type ReactNode } from 'react'
import { AccessibilityInfo, Keyboard, StyleSheet, TextInput, View, type HostInstance } from 'react-native'
import { habitFlowScene } from '@orbit/shared/utils/habit-moments'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { settleTypedTimes } from '@orbit/shared/hooks'
import {
  buildHabitSentence, habitSentenceInputFromForm, answeredHabitSentence, habitSentenceStep, habitSentenceWordOfStep, type HabitFlowStepKey, type HabitSentencePiece,
} from '@orbit/shared/utils'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useTags } from '@/hooks/use-tags'
import { useLinkableGoals } from '@/components/habits/use-linkable-goals'
import { sceneObjectOf, sceneObjectOfPhrase } from '@orbit/shared/utils/scene-object'
import { Desk } from '@/components/kit/desk'
import { SIZES } from '@/components/kit/sizes'
import { NextWay, Ways } from '@/components/kit/ways'
import { ToolPill } from '@/components/kit/tool-pill'
import { FlowTop, TopBar } from '@/components/kit/top-bar'
import { Sentence, SentenceQuestion, SentenceWord } from '@/components/kit/sentence'
import { Caption } from '@/components/kit/words'
import { SentenceScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { useDiscardSheetOpen } from '@/components/ui/discard-changes-sheet'
import type { GuidedFlow, GuidedHabitFields } from './guided-step-views'

export const HOUR_FALLBACK = '18:00'

interface FrameProps {
  flow: GuidedFlow
  formHelpers: HabitFormHelpers
  fields: GuidedHabitFields
  view: FlowStepView
  step: HabitFlowStepKey
  onBack?: () => void
  onClose: () => void
  asTitle: boolean
  lockedGeneral?: boolean | null
}

/** The words of the sentence of the habit, as the form holds them now. */
export function useHabitSentencePieces(flow: GuidedFlow, formHelpers: HabitFormHelpers, fields: GuidedHabitFields, step: HabitFlowStepKey): HabitSentencePiece[] {
  'use no memo' // WHY: React Compiler would cache the form values, so an edit would not change the sentence. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const { displayTime } = useTimeFormat()
  const { tags } = useTags()
  const goals = useLinkableGoals().data
  const { form } = formHelpers
  const values = form.watch()
  const tagNames = fields.tags.selectedTagIds.flatMap((id) => tags.find((tag) => tag.id === id)?.name ?? [])
  const goalTitles = fields.selectedGoalIds.flatMap((id) => [...(fields.linkedGoals ?? []), ...(goals ?? [])].find((goal) => goal.id === id)?.title ?? [])
  const translate = (key: string, vars?: Record<string, string | number>) => t(key, vars)
  const title = step === 'what' ? values.title : flow.savedTitle(values.title, formHelpers.isGeneral)
  const input = habitSentenceInputFromForm({ ...values, title, isGeneral: formHelpers.isGeneral }, {
    translate, locale, today: flow.today, displayTime, reminderTimes: fields.reminderTimes, tags: tagNames, goals: goalTitles,
    subHabitCount: (fields.subHabitTitles ?? []).filter((title) => title.trim() !== '').length,
    timeFallback: step === 'time' && !flow.answers.time ? HOUR_FALLBACK : undefined,
  })
  const answered = { when: flow.answers.when || flow.mode === 'edit', time: flow.answers.time || flow.mode === 'edit' }
  return buildHabitSentence({ ...answeredHabitSentence(input, step, answered, values), typeChosen: step === 'type' }, translate)
}

function useFocusOnStepChange(step: HabitFlowStepKey) {
  const lead = useRef<View>(null)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    if (lead.current) AccessibilityInfo.sendAccessibilityEvent(lead.current, 'focus')
    // WHY: the keyboard of the last step stays on screen over a step that has no field, and it hides the buttons. https://github.com/facebook/react-native/issues/16826
    const settle = setTimeout(() => { if ((TextInput.State.currentlyFocusedInput() as HostInstance | null) === null) Keyboard.dismiss() }, 300)
    return () => clearTimeout(settle)
  }, [step])
  return lead
}

function StepAction({ primary }: Readonly<{ primary: NonNullable<FlowStepView['primary']> }>) {
  const { label, loading, disabled, reserved, next, hint } = primary
  const onPress = () => { if (settleTypedTimes() !== 'invalid') primary.onPress() }
  const action = next
    ? <NextWay label={label} loading={loading} disabled={disabled} hint={hint} onNext={onPress} />
    : <PillButton variant={primary.variant === 'ghost' ? 'ghost' : 'primary'} loading={loading} disabled={disabled} onPress={onPress}>{label}</PillButton>
  return <View style={[styles.action, reserved ? styles.reserved : null]} pointerEvents={reserved ? 'none' : undefined} accessibilityElementsHidden={reserved} importantForAccessibility={reserved ? 'no-hide-descendants' : undefined}>{action}</View>
}

/** The buttons of a step: the tool at the left, and the action that goes on at the right. */
export function FrameWays({ view }: Readonly<{ view: FlowStepView }>) {
  return <>
    {view.secondary ? <ToolPill icon={view.secondary.icon} onPress={view.secondary.onPress}>{view.secondary.label}</ToolPill> : null}
    {view.primary ? <StepAction primary={view.primary} /> : null}
  </>
}

const styles = StyleSheet.create({ action: { marginLeft: 'auto' }, reserved: { opacity: 0 } })

function SummaryTail({ view, ways }: Readonly<{ view: FlowStepView; ways: ReactNode }>) {
  return <>
    {view.line ? <Caption>{view.line}</Caption> : null}
    {view.free}
    {ways ? <View style={{ paddingTop: SIZES.ways.top }}><Ways>{ways}</Ways></View> : null}
  </>
}

/** One screen of the guided habit flow: the sentence, and the answers of its open word on the desk. */
export function HabitSentenceFrame({ flow, formHelpers, fields, view, step, onBack, onClose, asTitle, lockedGeneral }: Readonly<FrameProps>) {
  'use no memo' // WHY: React Compiler would cache the form values, so an edit would not change the frame. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const lead = useFocusOnStepChange(step)
  const discardOpen = useDiscardSheetOpen()
  const pieces = useHabitSentencePieces(flow, formHelpers, fields, step)
  const item = { ...formHelpers.form.watch(), isGeneral: formHelpers.isGeneral }
  const activeId = habitSentenceWordOfStep(step)
  const hasActive = pieces.some((piece) => piece.kind === 'word' && piece.id === activeId)
  const showQuestion = !asTitle && step !== 'summary' && !hasActive && (Boolean(activeId) || step === 'emoji')
  const locked = (id: string) => id === 'when' && lockedGeneral === true
  const wordLabel = (piece: { id: string; text: string }) => [t('habits.sentence.change', { text: piece.text }), locked(piece.id) ? t('common.locked') : null].filter(Boolean).join(', ')
  const object = sceneObjectOf(item.emoji) ?? sceneObjectOfPhrase(item.title)
  const editSummary = flow.mode === 'edit' && step === 'summary'
  const ways: ReactNode = view.primary || view.secondary ? <FrameWays view={view} /> : null
  const { scene, flip } = habitFlowScene(step, object, (formHelpers.form.watch('days') ?? []).length > 0)
  return (
    <SentenceScreen
      top={editSummary ? <TopBar onBack={onBack ?? onClose} backLabel={t('habits.flow.back')} /> : <FlowTop position={flow.position.position} total={flow.position.total} progressLabel={t('habits.flow.progress', { position: flow.position.position, total: flow.position.total })} onBack={onBack} backLabel={t('habits.flow.back')} onClose={onClose} closeLabel={t('habits.flow.close')} />}
      scene={{ ...scene, flip }}
      title={asTitle ? t('habits.sentence.title') : undefined}
      sentence={(
        <View ref={lead} collapsable={false}>
        {asTitle ? null : <>
        <Sentence>
          {pieces.map((piece, index) => piece.kind === 'text'
            ? piece.text
            : <SentenceWord key={`${piece.id}-${index}`} label={wordLabel(piece)} disabled={locked(piece.id)} active={piece.id === activeId} end={piece.end || undefined}
                onPress={() => flow.open(habitSentenceStep(piece.id, item))}>{piece.text}</SentenceWord>)}
          {showQuestion ? <SentenceQuestion>{view.question}</SentenceQuestion> : null}
        </Sentence>
        {editSummary ? <SummaryTail view={view} ways={ways} /> : null}
        </>}
        </View>
      )}
      desk={editSummary ? null : <Desk note={discardOpen ? undefined : view.line ?? undefined} ways={ways}>{view.options}{view.free}</Desk>}
    />
  )
}
