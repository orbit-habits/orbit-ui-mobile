'use client'

import { useId } from 'react'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { Check } from '@/components/ui/icons'
import { HabitCheck, SlipMark } from './habit-check'

interface CheckCircleProps {
  state: HabitStatus
  unavailable?: boolean
  onToggle: () => void
  disabled: boolean
  ariaLabel: string
  disabledReason?: string
  slipped?: boolean
}

function CheckSign({ state, unavailable, slipped }: Readonly<Pick<CheckCircleProps, 'state' | 'unavailable' | 'slipped'>>) {
  if (unavailable) return <HabitCheck status={state} unavailable />
  return slipped === undefined ? <Check size={16} strokeWidth={3.2} /> : <SlipMark slipped={slipped} />
}

export function CheckCircle({ state, unavailable = false, onToggle, disabled, ariaLabel, disabledReason, slipped }: Readonly<CheckCircleProps>) {
  const reasonId = useId()

  return (
    <button
      type="button"
      data-testid="habit-status-toggle"
      data-habit-row-control="check"
      data-status={state}
      onClick={(event) => {
        event.stopPropagation()
        if (disabled) return
        onToggle()
      }}
      disabled={disabled && !disabledReason}
      aria-disabled={disabled && disabledReason ? true : undefined}
      aria-label={ariaLabel}
      aria-describedby={disabled && disabledReason ? reasonId : undefined}
      title={disabled ? disabledReason : undefined}
      className={`k-check${state === 'done' ? ' k-on' : ''}${disabled ? ' cursor-default' : ''}`}
      style={{ opacity: disabled ? 0.4 : 1 }}
    >
      <i aria-hidden="true" data-habit-check="" data-status={state} style={slipped ? { boxShadow: 'inset 0 0 0 2px var(--fg-1)' } : undefined}><CheckSign state={state} unavailable={unavailable} slipped={slipped} /></i>
      {disabled && disabledReason ? <span id={reasonId} className="sr-only">{disabledReason}</span> : null}
    </button>
  )
}
