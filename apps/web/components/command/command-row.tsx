'use client'

import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { useState, type ReactNode } from 'react'
import { CommandItem } from 'cmdk'

interface CommandRowProps {
  disclose?: boolean
  textMode?: 'personal'
  leading?: ReactNode
  label: string
  value: string
  onSelect: () => void
  disabled?: boolean
  description?: ReactNode
  accessibleLabel?: string
}

/**
 * A single command-palette row: a leading glyph slot plus a label inside a touch-floor
 * hit target styled to the Orbit token system. The active row is primary-tinted.
 */
export function CommandRow({ leading, label, value, onSelect, description, accessibleLabel, textMode, disclose = false, disabled = false }: Readonly<CommandRowProps>) {
  const [clamped, setClamped] = useState(false)
  return (
    <div data-command-result="" className="flex min-w-0 items-center"><CommandItem
      value={value}
      disabled={disabled}
      onSelect={onSelect}
      aria-label={accessibleLabel ?? (textMode === 'personal' ? label : undefined)}
      className="group/habit-result flex min-h-[var(--touch-min)] min-w-0 flex-1 cursor-pointer select-none items-center py-2 text-[17px] text-[var(--fg-1)] data-[disabled=true]:opacity-50 data-[selected=true]:font-semibold"
    >
      <span data-slot="press-surface" className="flex min-w-0 flex-1 items-center gap-3 transition-[scale] duration-[var(--dur-press)] ease-[var(--ease-out)] motion-safe:group-active/habit-result:scale-[0.96]">
        {leading ? <span className="grid size-6 shrink-0 place-items-center">{leading}</span> : null}
        <span className="min-w-0 flex-1">{textMode === 'personal' ? <PersonalText onClampedChange={setClamped} leading="readable">{label}</PersonalText> : <span className="block truncate leading-tight">{label}</span>}{description}</span>
      </span>
    </CommandItem>{textMode === 'personal' && disclose ? <PersonalTextDetails iconOnly clamped={clamped}>{label}</PersonalTextDetails> : null}</div>
  )
}
