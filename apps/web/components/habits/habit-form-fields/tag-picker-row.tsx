'use client'

import { PickerRow } from '@/components/ui/picker-row'
import type { HabitTag } from '@orbit/shared/types/habit'
import { Pencil, Trash2 } from '@/components/ui/icons'

export function TagPickerRow({ tag, selected, atLimit, disabled, onToggle, onEdit, onDelete, editLabel, deleteLabel }: Readonly<{
  tag: HabitTag
  selected: boolean
  atLimit: boolean
  disabled: boolean
  onToggle: (id: string) => void
  onEdit: (tag: HabitTag) => void
  onDelete: (id: string) => void
  editLabel: string
  deleteLabel: string
}>) {
  return (
    <PickerRow
      name={tag.name}
      selected={selected}
      disabled={disabled || (!selected && atLimit)}
      onToggle={() => onToggle(tag.id)}
      value={selected ? '✓' : ''}
      valueHidden
    >
      <button type="button" aria-label={`${editLabel}: ${tag.name}`} disabled={disabled} className="habit-control-motion press-hit-layer grid size-[var(--touch-min)] shrink-0 place-items-center rounded-full text-[var(--fg-3)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:opacity-40" onClick={() => onEdit(tag)}><Pencil size={16} strokeWidth={2} aria-hidden="true" /></button>
      <button type="button" aria-label={`${deleteLabel}: ${tag.name}`} disabled={disabled} className="habit-control-motion press-hit-layer grid size-[var(--touch-min)] shrink-0 place-items-center rounded-full text-[var(--fg-3)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:opacity-40" onClick={() => onDelete(tag.id)}><Trash2 size={16} strokeWidth={2} aria-hidden="true" /></button>
    </PickerRow>
  )
}
