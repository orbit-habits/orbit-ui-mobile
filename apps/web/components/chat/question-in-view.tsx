'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { followQuestionInView, moveQuestionInView, startQuestionInView, type QuestionBlockState } from '@orbit/shared/chat'
import { createUseStepChange } from '@orbit/shared/hooks/step-change-core'
import type { Question } from '@orbit/shared/types/question-block'

const useStepChange = createUseStepChange({ useEffect, useRef })

/** With the guided flows on, a block of several questions shows one question at a time. */
export function useQuestionInView(questions: readonly Question[], state: QuestionBlockState) {
  const enabled = questions.length > 1
  const [inView, setInView] = useState(() => startQuestionInView(questions, state))
  const followed = followQuestionInView(inView, questions, state)
  if (followed !== inView) setInView(followed)
  return {
    enabled,
    index: followed.index,
    shown: enabled ? [questions[followed.index]!] : questions,
    move: (step: -1 | 1) => setInView(moveQuestionInView(followed, questions, state, step)),
  }
}

/**
 * When the question in view changes, focus moves to the heading of the new question, so its words are read and the previous and next controls never hold focus while they turn disabled.
 * The step key is the index alone: a flag that turns on after the first render is the baseline, never a move of the question.
 */
export function useFocusQuestionInView(root: RefObject<HTMLElement | null>, enabled: boolean, index: number): void {
  useStepChange(String(index), () => {
    if (enabled) root.current?.querySelector<HTMLElement>('[data-ask-heading]')?.focus()
  })
}

/** The words above Orbit's question: the title of the block, the position of the question in view, the position of the block in its sequence, and the answered count when every question shows. */
export function QuestionCounters({ title, progress, position, answered, total }: Readonly<{ title?: string; progress?: { current: number; total: number }; position: { index: number; total: number } | null; answered: number | null; total: number }>) {
  const t = useTranslations()
  const lines = [
    title,
    position ? t('chat.choice.position', { position: position.index + 1, total: position.total }) : undefined,
    progress ? t('chat.choice.position', { position: progress.current, total: progress.total }) : undefined,
    answered === null ? undefined : t('chat.question.progress', { answered, total }),
  ].filter(Boolean)
  if (lines.length === 0) return null
  return <p role="status" className="cv-sub">{lines.join(' · ')}</p>
}
