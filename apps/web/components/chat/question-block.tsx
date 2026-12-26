'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { QuestionBlockController, questionBlockStatus, type QuestionBlockProps, type QuestionWords } from '@orbit/shared/chat'
import { AskStage, useAskSlot } from './ask-stage'
import { PillButton } from '@/components/ui/pill-button'
import { Check, Lock } from '@/components/ui/icons'
import { blockDesktopWebReload } from '@/lib/web-reload-state'
import { focusComposerInput } from '@/lib/focus-composer'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'
import { QuestionControls } from './question-controls'
import { QuestionCounters, useFocusQuestionInView, useQuestionInView } from './question-in-view'

function currentQuestion(questions: QuestionBlockProps['block']['questions'], inView: { enabled: boolean; index: number }) {
  return inView.enabled ? questions[inView.index]! : questions[0]!
}

function closeHandler(props: QuestionBlockProps, controller: QuestionBlockController, words: QuestionWords): (() => void) | undefined {
  if (!props.interaction?.close) return undefined
  return () => { void controller.close(props, words); focusComposerInput() }
}

function useQuestionWords(props: QuestionBlockProps): QuestionWords {
  const t = useTranslations()
  return { yes: t('common.yes'), no: t('common.no'), answered: options => t('chat.choice.answered', { options }),
    closed: t('chat.choice.closed'), alreadyAnswered: t('chat.choice.alreadyAnswered'), invalid: t('chat.choice.invalid'), error: t('chat.choice.error'),
    offline: t('chat.choice.offline'), limit: props.interaction?.limitReason ?? t('chat.choice.limit', { allowance: props.interaction?.allowance ?? 0 }), acting: t('chat.choice.acting') }
}

function useFocusInvalid(stage: { current: HTMLElement | null }, attempt: number) {
  useEffect(() => {
    const first = stage.current?.querySelector<HTMLElement>('[data-question-invalid="true"]')
    first?.querySelector<HTMLElement>('button, input, [role="slider"]')?.focus()
  }, [stage, attempt])
}

type OpenQuestionProps = Readonly<{
  props: QuestionBlockProps
  controller: QuestionBlockController
  state: ReturnType<QuestionBlockController['getSnapshot']>
  view: ReturnType<typeof questionBlockStatus>
  words: QuestionWords
  inView: ReturnType<typeof useQuestionInView>
  slot: HTMLElement | null
  stage: { current: HTMLDivElement | null }
  root: { current: HTMLDivElement | null }
}>

function OpenQuestion({ props, controller, state, view, words, inView, slot, stage, root }: OpenQuestionProps) {
  const t = useTranslations()
  const locale = useLocale()
  const questions = props.block.questions
  const current = currentQuestion(questions, inView)
  const controlWords = { yes: words.yes, no: words.no, recommended: t('chat.placement.recommended'), freeText: t('chat.choice.freeText'), required: t('common.required') }
  const onClose = closeHandler(props, controller, words)
  const last = !inView.enabled || inView.index === questions.length - 1
  return <AskStage slot={slot} stageRef={stage} heading={current.prompt}
      back={inView.enabled && inView.index > 0 ? { label: t('chat.question.previous'), onPress: () => inView.move(-1) } : undefined}
      caption={<QuestionCounters title={props.block.title} progress={props.block.progress} position={inView.enabled ? { index: inView.index, total: questions.length } : null} answered={inView.enabled ? null : view.completed} total={questions.length} />}
      lead={props.block.intro ? <p className="cv-sub">{props.block.intro}</p> : undefined}
      ways={<>
        {last ? <PillButton loading={state.acting} disabled={view.submitDisabled} onClick={() => void controller.submit(props, words, locale, focusMovedAwayFrom(root))}>{t('chat.choice.submit')}</PillButton>
          : <PillButton onClick={() => inView.move(1)}>{t('chat.question.next')}</PillButton>}
        {onClose ? <button type="button" className="k-quiet" disabled={view.closeDisabled} onClick={onClose}>{t('chat.question.skip')}</button> : null}
      </>}
      status={<p aria-live="polite" aria-atomic="true" role={view.statusError ? 'alert' : 'status'} className={view.statusError ? 'cv-err' : 'cv-sub'}>{view.status}</p>}>
      {inView.shown.map((question) => {
        const invalid = state.invalidIds.includes(question.id)
        const hintId = `${props.block.blockId}-${question.id}-hint`
        return <fieldset key={question.id} data-question-invalid={invalid} aria-invalid={invalid} aria-describedby={invalid ? hintId : undefined} aria-label={question.prompt}
          className="min-w-0 cv-q border-0 p-0">
          <QuestionControls question={question} answer={state.answers[question.id]} disabled={view.disabled} controller={controller} words={controlWords} />
          <p id={hintId} className="cv-err">{invalid ? t('chat.question.required') : ''}</p>
        </fieldset>
      })}
    </AskStage>
}

export function QuestionBlock(props: QuestionBlockProps) {
  const [controller] = useState(() => new QuestionBlockController())
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const { slot, mark } = useAskSlot()
  const questions = props.block.questions
  const inView = useQuestionInView(questions, state)
  useFocusQuestionInView(stage, inView.enabled, inView.index)
  const words = useQuestionWords(props)
  const view = questionBlockStatus(props, state, words, useLocale())
  const pending = !view.closed && (state.acting || Object.keys(state.answers).length > 0)
  useEffect(() => { if (pending) return blockDesktopWebReload() }, [pending])
  useFocusInvalid(stage, state.validationAttempt)
  const { focusWhenClosed } = controller
  const focusClosed = useCallback((element: HTMLParagraphElement | null) => {
    if (element && focusWhenClosed) element.focus({ preventScroll: true })
  }, [focusWhenClosed])
  const Glyph = view.answered ? Check : Lock
  return <div ref={(element) => { root.current = element; mark(element) }} className="min-w-0" data-answer-block="question">
    {view.closed ? <>
      {view.title ? <p className="cv-closed-title">{view.title}</p> : null}
      <p ref={focusClosed} tabIndex={-1} className="cv-closed" style={{ outlineWidth: 0 }}>
        <Glyph size={20} strokeWidth={1.5} aria-hidden="true" className="shrink-0" /><span className="min-w-0 break-words">{view.closed}</span>
      </p>
    </> : <OpenQuestion {...{ props, controller, state, view, words, inView, slot, stage, root }} />}
  </div>
}
