import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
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

/** The counters above the questions: the position of the block in its sequence, then the answered count. While the in-view navigation shows, `answered` is null, because the position of the navigation says it. */
export function QuestionCounters({ progress, answered, total, color }: Readonly<{ progress?: { current: number; total: number }; answered: number | null; total: number; color: string }>) {
  const { t } = useTranslation()
  if (!progress && answered === null) return null
  return <View style={{ minWidth: 0, gap: 4 }}>
    {progress ? <Text style={{ fontSize: 14, lineHeight: 20, color }}>{t('chat.choice.position', { position: progress.current, total: progress.total })}</Text> : null}
    {answered === null ? null : <Text style={{ fontSize: 14, lineHeight: 20, color }}>{t('chat.question.progress', { answered, total })}</Text>}
  </View>
}
