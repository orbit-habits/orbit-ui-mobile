'use client'

import { useLayoutEffect, useRef } from 'react'
import type { SentenceProps, SentenceQuestionProps, SentenceWordProps } from '@orbit/shared/contracts/kit'
import { isShortValue, keepNumbersWhole } from '@orbit/shared/utils'
import { observeResize } from '@/lib/shared-resize-observer'

const LONG_SENTENCE_WORDS = 3

export function Sentence({ children }: Readonly<SentenceProps>) {
  const line = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const element = line.current!
    element.classList.toggle('k-many', element.querySelectorAll('[data-sentence-word]').length >= LONG_SENTENCE_WORDS)
    return observeResize(element, () => {
      const active = element.querySelector<HTMLElement>('[aria-expanded="true"]')
      if (!active || element.scrollHeight <= element.clientHeight + 2) return
      const { lineHeight, paddingTop } = getComputedStyle(element)
      const [row, air] = [Number.parseFloat(lineHeight), Number.parseFloat(paddingTop)]
      element.scrollTop = air + Math.floor(Math.max(0, active.offsetTop - air) / row) * row
    })
  })
  return (
    <p ref={line} data-scene="sentence" className="k-say">
      {children}
    </p>
  )
}

/**
 * A browser keeps a real button in one block, so a word of the sentence is an inline part with the role of a button.
 * A long one breaks with the text, and a short value stays whole. The word in change is one block.
 */
export function SentenceWord({ children, label, active = false, offer = false, end, part, disabled = false, onPress }: Readonly<SentenceWordProps>) {
  const word = (
    <a
      role="button"
      tabIndex={disabled ? -1 : 0}
      data-sentence-word=""
      data-short={isShortValue(children) ? '' : undefined}
      data-part={part}
      data-scene={active ? 'word' : undefined}
      aria-label={label}
      aria-expanded={active}
      aria-disabled={disabled || undefined}
      className={active ? 'k-on' : offer ? 'k-add' : undefined}
      onClick={disabled ? undefined : onPress}
      onKeyDown={(event) => {
        if (disabled || (event.key !== 'Enter' && event.key !== ' ')) return
        event.preventDefault()
        onPress()
      }}
    >
      {keepNumbersWhole(children)}
    </a>
  )
  return end ? <span className={active ? 'k-tie' : undefined}>{word}{end}</span> : word
}

export function SentenceQuestion({ children }: Readonly<SentenceQuestionProps>) {
  return <span className="k-q" aria-live="polite">{children}</span>
}
