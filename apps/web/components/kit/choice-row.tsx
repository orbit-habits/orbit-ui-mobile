'use client'

import type { ChoiceRowProps } from '@orbit/shared/contracts/kit'
import { Check } from '@/components/ui/icons'

/** One line of a choice. The words stand at the left and a circle at the right shows the choice. The parent has the role `radiogroup` or `group`. */
export function ChoiceRow({ label, note, selected, multiple = false, personal = false, mark, disabled = false, onSelect }: Readonly<ChoiceRowProps>) {
  return (
    <button type="button" role={multiple ? 'checkbox' : 'radio'} aria-label={[label, note].filter(Boolean).join(', ')} aria-checked={selected} disabled={disabled} data-scene="row" className="k-cell k-choice" onClick={onSelect}>
      {mark}
      <span className="k-txt"><b translate={personal ? 'no' : undefined}>{label}</b>{note ? <small>{note}</small> : null}</span>
      <span className={`k-dot${selected ? ' k-on' : ''}`} aria-hidden="true"><Check size={16} strokeWidth={3.2} /></span>
    </button>
  )
}
