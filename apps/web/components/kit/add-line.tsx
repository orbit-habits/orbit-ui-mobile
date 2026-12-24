'use client'

import type { AddLineProps } from '@orbit/shared/contracts/kit'
import { Plus } from '@/components/ui/icons'

/** A line that looks like an empty field and adds one more line to a list. */
export function AddLine({ label, disabled = false, onAdd }: Readonly<AddLineProps>) {
  return (
    <button type="button" disabled={disabled} data-scene="plus" className="k-add-line" onClick={onAdd}>
      <span>{label}</span>
      <Plus size={20} strokeWidth={1.5} aria-hidden="true" />
    </button>
  )
}
