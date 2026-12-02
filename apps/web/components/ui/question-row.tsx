'use client'

import { ChevronRight } from '@/components/ui/icons'
import { Text } from '@/components/ui/text'

interface QuestionRowProps {
  question: string
  value?: string
  onPress: () => void
}

/** A row that asks a question and shows its current answer. A press opens the step that owns the answer. The question holds one line at its natural width. The answer takes the rest of the line and ends in an ellipsis, or moves under the question when less than 64 is left. */
export function QuestionRow({ question, value, onPress }: Readonly<QuestionRowProps>) {
  return (
    <button type="button" data-question-row="" onClick={onPress}
      className="orbit-field-hover-overlay press-hit-layer relative flex min-h-12 w-full items-center gap-3 rounded-[12px] bg-[var(--bg-field)] px-4 py-3 text-start transition-[background-color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)] motion-safe:active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)]">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
        <Text role="body" fit="label">{question}</Text>
        {value ? <span data-question-value="" className="min-w-16 flex-[1_1_0]"><Text role="secondary" fit="user" align="end">{value}</Text></span> : null}
      </span>
      <ChevronRight aria-hidden="true" size={20} className="shrink-0 text-[var(--fg-3)]" />
    </button>
  )
}
