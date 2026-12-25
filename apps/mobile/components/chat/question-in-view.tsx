import { useCallback, useEffect, useRef, useState } from 'react'
import type { Text } from 'react-native'
import { followQuestionInView, moveQuestionInView, startQuestionInView, type QuestionBlockState } from '@orbit/shared/chat'
import { createUseStepChange } from '@orbit/shared/hooks/step-change-core'
import type { Question } from '@orbit/shared/types/question-block'
import { useFocusAfterMount } from '@/lib/focus-after-mount'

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
 * When the question in view changes, screen reader focus moves to the new question. The previous and next controls then never hold focus while they turn disabled.
 * The returned callback ref goes on the text that names the shown question: the prompt in the panel, or the title of the frame when the first question has no prompt of its own.
 * The step key is the index alone: a flag that turns on after the first render is the baseline, never a move of the question.
 */
export function useFocusQuestionInView(enabled: boolean, index: number): (node: Text | null) => void {
  const anchor = useRef<Text | null>(null)
  const setAnchor = useCallback((node: Text | null) => { anchor.current = node }, [])
  const focusAfterMount = useFocusAfterMount()
  useStepChange(String(index), () => {
    if (enabled) focusAfterMount(anchor.current)
  })
  return setAnchor
}
