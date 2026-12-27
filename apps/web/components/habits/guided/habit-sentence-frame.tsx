'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { habitFlowScene } from '@orbit/shared/utils/habit-moments'
import { useLocale, useTranslations } from 'next-intl'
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
import { NextWay, Ways } from '@/components/kit/ways'
import { ToolPill } from '@/components/kit/tool-pill'
import { Caption } from '@/components/kit/words'
import { FlowTop, TopBar } from '@/components/kit/top-bar'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { Sentence, SentenceQuestion, SentenceWord } from '@/components/kit/sentence'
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
  moreView?: FlowStepView
}

/** The words of the sentence of the habit, as the form holds them now. */
export function useHabitSentencePieces(flow: GuidedFlow, formHelpers: HabitFormHelpers, fields: GuidedHabitFields, step: HabitFlowStepKey): HabitSentencePiece[] {
  'use no memo' // WHY: React Compiler would cache the form values, so an edit would not change the sentence. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const locale = useLocale()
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
  const previous = useRef(step)
  useEffect(() => {
    if (previous.current === step) return
    previous.current = step
    document.querySelector<HTMLElement>('[data-screen="sentence"] h1')?.focus({ preventScroll: true })
  }, [step])
}

function StepAction({ primary }: Readonly<{ primary: NonNullable<FlowStepView['primary']> }>) {
  const { label, loading, disabled, reserved, next, hint } = primary
  const onPress = () => { if (settleTypedTimes() !== 'invalid') primary.onPress() }
  const action = next
    ? <NextWay label={label} loading={loading} disabled={disabled} hint={hint} onNext={onPress} />
    : <PillButton variant={primary.variant === 'ghost' ? 'ghost' : 'primary'} loading={loading} disabled={disabled} focusableWhenLoading hint={hint} onClick={onPress}>{label}</PillButton>
  return <span className={reserved ? 'k-next invisible' : 'k-next'} aria-hidden={reserved || undefined} inert={reserved || undefined}>{action}</span>
}

function FrameWays({ view }: Readonly<{ view: FlowStepView }>) {
  return <>
    {view.secondary ? <ToolPill icon={view.secondary.icon} onPress={view.secondary.onPress}>{view.secondary.label}</ToolPill> : null}
    {view.primary ? <StepAction primary={view.primary} /> : null}
  </>
}

function frameScene(step: HabitFlowStepKey, object: unknown, daysChosen: boolean, titleStage: boolean): ReturnType<typeof habitFlowScene> {
  if (titleStage) return { scene: { act: 'perch', options: { target: 'title', x: 0.2, size: 1.3 } }, flip: false }
  return habitFlowScene(step, object, daysChosen)
}

function SummaryTail({ view, ways }: Readonly<{ view: FlowStepView; ways: ReactNode }>) {
  return <>
    <div className="k-tail">
      {view.line ? <Caption>{view.line}</Caption> : null}
      {view.free}
    </div>
    {ways ? <Ways>{ways}</Ways> : null}
  </>
}

function frameDesk({ doors, editSummary, view, ways, noteOff }: Readonly<{ doors?: FlowStepView; editSummary: boolean; view: FlowStepView; ways: ReactNode; noteOff: boolean }>) {
  if (doors) return <Desk note={doors.line ?? undefined} ways={<FrameWays view={doors} />}>{doors.free}{doors.options}</Desk>
  if (editSummary) return null
  return <Desk note={noteOff ? undefined : view.line ?? undefined} ways={ways}>{view.options}{view.free}</Desk>
}

/** One screen of the guided habit flow: the sentence, and the answers of its open word on the desk. */
export function HabitSentenceFrame({ flow, formHelpers, fields, view, step, onBack, onClose, asTitle, lockedGeneral, moreView }: Readonly<FrameProps>) {
  'use no memo' // WHY: React Compiler would cache the form values, so an edit would not change the frame. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  useFocusOnStepChange(step)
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
  const wide = useIsWideDesktop()
  const doors = editSummary && wide ? moreView : undefined
  const ways = view.primary || view.secondary ? <FrameWays view={view} /> : null
  const { scene, flip } = frameScene(step, object, (formHelpers.form.watch('days') ?? []).length > 0, wide && Boolean(asTitle))
  return (
    <SentenceScreen
      top={editSummary ? <TopBar onBack={onBack ?? onClose} backLabel={t('habits.flow.back')} /> : <FlowTop position={flow.position.position} total={flow.position.total} progressLabel={t('habits.flow.progress', { position: flow.position.position, total: flow.position.total })} onBack={onBack} backLabel={t('habits.flow.back')} onClose={onClose} closeLabel={t('habits.flow.close')} />}
      scene={{ ...scene, flip }}
      title={asTitle ? t('habits.sentence.title') : undefined}
      sentence={asTitle ? undefined : (
        <>
        <h1 className="sr-only" tabIndex={-1}>{view.question}</h1>
        <Sentence>
          {pieces.map((piece, index) => piece.kind === 'text'
            ? piece.text
            : <SentenceWord key={`${piece.id}-${index}`} part={piece.id} label={wordLabel(piece)} disabled={locked(piece.id)} active={piece.id === activeId} end={piece.end || undefined}
                onPress={() => flow.open(habitSentenceStep(piece.id, item))}>{piece.text}</SentenceWord>)}
          {showQuestion ? <span aria-hidden="true"><SentenceQuestion>{view.question}</SentenceQuestion></span> : null}
        </Sentence>
        {editSummary && !doors ? <SummaryTail view={view} ways={ways} /> : null}
        </>
      )}
      desk={frameDesk({ doors, editSummary, view, ways, noteOff: discardOpen })}
    />
  )
}
