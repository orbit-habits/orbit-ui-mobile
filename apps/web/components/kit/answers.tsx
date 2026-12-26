'use client'

import { useRef, type KeyboardEvent } from 'react'
import type { AnswersProps } from '@orbit/shared/contracts/kit'
import { useFocusHandoff } from '@/hooks/use-focus-handoff'

const STEP: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

export function Answers<Value extends string>({ label, options, value, multiple = false, oneLine = false, large = false, required = false, onChange }: Readonly<AnswersProps<Value>>) {
  const group = useRef<HTMLFieldSetElement>(null)
  useFocusHandoff(group, label)
  const chosen = (option: Value) => (Array.isArray(value) ? value.includes(option) : value === option)
  const firstChosen = options.findIndex((option) => chosen(option.value))
  const move = (event: KeyboardEvent) => {
    const step = STEP[event.key]
    const edge = event.key === 'Home' || event.key === 'End'
    if (!step && !edge) return
    const buttons = [...group.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const next = edge ? buttons[event.key === 'Home' ? 0 : buttons.length - 1] : buttons[(buttons.indexOf(event.target as HTMLButtonElement) + step! + buttons.length) % buttons.length]
    if (!next) return
    event.preventDefault()
    next.focus()
    if (!multiple) onChange(next.dataset.value as Value, 'arrow')
  }
  return (
    <fieldset ref={group} role={multiple ? undefined : 'radiogroup'} aria-label={label} aria-required={!multiple && required ? true : undefined} className={`min-w-0 k-words${oneLine ? ' k-line' : ''}${large ? ' k-large' : ''}`}>
      {options.map((option, index) => {
        const on = chosen(option.value)
        return (
          <button
            key={option.value}
            type="button"
            role={multiple ? 'checkbox' : 'radio'}
            aria-checked={on}
            tabIndex={multiple || index === Math.max(0, firstChosen) ? 0 : -1}
            disabled={option.disabled}
            data-scene="answer"
            data-value={option.value}
            className={[on && 'k-on', option.hint && 'k-two'].filter(Boolean).join(' ') || undefined}
            onKeyDown={move}
            onClick={() => onChange(option.value)}
          >
            {option.swatch ? <i className="k-swatch" style={{ background: option.swatch }} aria-hidden="true" /> : null}{option.emoji ? <span className="k-pic" aria-hidden="true">{option.emoji}</span> : null}{option.label}{option.hint ? <small>{option.hint}</small> : null}
          </button>
        )
      })}
    </fieldset>
  )
}
