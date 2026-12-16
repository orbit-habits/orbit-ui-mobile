'use client'

import * as Primitive from '@radix-ui/react-toggle'

import { useState, type ReactNode } from 'react'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { Text } from '@/components/ui/text'

interface PickerRowProps {
  name: string
  selected: boolean
  proposed?: boolean
  disabled: boolean
  onToggle: () => void
  value: string
  valueHidden?: boolean
  children?: ReactNode
}

export function PickerRow({ name, selected, proposed = false, disabled, onToggle, value, valueHidden, children }: Readonly<PickerRowProps>) {
  const [clamped, setClamped] = useState(false)
  return (
    <div data-picker-row="" className="orbit-list-action-surface flex flex-col rounded-[12px] px-3 py-2" style={{ minHeight: 'max(120px, calc(2.8em + 72px))' }}>
      <Primitive.Root pressed={selected} aria-label={name} disabled={disabled} className="press-hit-layer flex min-h-12 w-full min-w-0 items-center rounded-[12px] px-2 py-1 text-left disabled:opacity-40 orbit-list-row-body group/picker motion-safe:enabled:active:scale-[0.96]" onPressedChange={onToggle}>
        <span className={`block w-full min-w-0${proposed ? ' text-[var(--fg-3)] group-enabled/picker:group-hover/picker:text-[var(--fg-2)] group-enabled/picker:group-active/picker:text-[var(--fg-2)]' : ''}`}><PersonalText onClampedChange={setClamped} fill leading="readable">{name}</PersonalText></span>
      </Primitive.Root>
      <div className="flex items-center justify-between gap-2">
        <span aria-hidden={valueHidden || undefined} className="min-w-0 flex-1"><Text role="meta" tone="fg2" fit="label">{value}</Text></span>
        <PersonalTextDetails iconOnly clamped={clamped}>{name}</PersonalTextDetails>
        {children}
      </div>
    </div>
  )
}
