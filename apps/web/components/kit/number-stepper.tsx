'use client'

import { useEffect, useId, useRef } from 'react'
import type { NumberStepperProps } from '@orbit/shared/contracts/kit'
import { Minus, Plus } from '@/components/ui/icons'

const FIELD = { font: 'inherit', color: 'inherit', background: 'transparent', border: 0, padding: 0, textAlign: 'center', minWidth: '1ch' } as const

export function NumberStepper({ value, min = 1, max = Number.MAX_SAFE_INTEGER, unit, lessLabel, moreLabel, onChange, typing }: Readonly<NumberStepperProps>) {
  const shown = typing ? typing.text : String(value)
  const errorId = useId()
  const fieldRef = useRef<HTMLInputElement>(null)
  const focusRequest = typing?.focusRequest
  useEffect(() => { if (focusRequest) fieldRef.current?.focus() }, [focusRequest])
  const error = typing?.error
  return (
    <>
      <div className="k-stepper" data-error={error ? '' : undefined}>
        <button type="button" className="k-ib" aria-label={lessLabel} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus size={24} strokeWidth={1.9} aria-hidden="true" /></button>
        <strong aria-live={typing ? undefined : 'polite'}>
          {typing
            ? <input ref={fieldRef} aria-label={typing.label} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} name="stepper-number" inputMode={typing.whole ? 'numeric' : 'decimal'} enterKeyHint={typing.enterKeyHint} autoComplete="off" placeholder="0" value={shown} size={Math.max(1, shown.length)} style={FIELD} onChange={(event) => typing.onText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') typing.onSubmit?.() }} />
            : value}
        </strong>
        <button type="button" className="k-ib" aria-label={moreLabel} disabled={value >= max} onClick={() => onChange(value + 1)}><Plus size={24} strokeWidth={1.9} aria-hidden="true" /></button>
        {unit ? <span className="k-lead">{unit}</span> : null}
      </div>
      {error ? <p id={errorId} role="alert" className="k-err">{error}</p> : null}
    </>
  )
}
