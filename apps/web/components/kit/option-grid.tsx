'use client'

import type { OptionGridProps } from '@orbit/shared/contracts/kit'
import { Check } from '@/components/ui/icons'

/** A grid of icons with one or two words under each. A mark shows an option that already has a value. */
export function OptionGrid<Id extends string>({ label, options, onOpen }: Readonly<OptionGridProps<Id>>) {
  return (
    <fieldset aria-label={label} className="min-w-0 k-tiles">
      {options.map(({ id, label: name, icon: Drawn, value }) => (
        <button key={id} type="button" data-scene="answer" aria-label={[name, value].filter(Boolean).join(', ')} onClick={() => onOpen(id)}>
          <span className="k-pic" aria-hidden="true"><Drawn size={24} strokeWidth={1.8} />{value ? <i><Check size={16} strokeWidth={3} /></i> : null}</span>
          <span aria-hidden="true">{name}</span>
        </button>
      ))}
    </fieldset>
  )
}
