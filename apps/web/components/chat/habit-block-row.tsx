'use client'

import { useId, useState, type ReactNode } from 'react'
import { HabitRowLeading } from '@/components/habits/habit-row-leading'
import { PersonalText } from '@/components/ui/personal-text'

export function HabitBlockRow({ title, emoji, meta, reason, error, label, onOpen, disabled = false, control, expanded, proposed = false }: Readonly<{
  title: string
  emoji?: string | null
  proposed?: boolean
  expanded?: boolean
  meta?: string
  reason?: string
  error?: string
  label?: string
  onOpen?: () => void
  disabled?: boolean
  control?: ReactNode
}>) {
  const textId = useId()
  const [disclosed, setDisclosed] = useState(false)
  const open = onOpen ?? (() => setDisclosed(!disclosed))
  const shownExpanded = onOpen ? expanded : disclosed
  const content = <><HabitRowLeading title={title} emoji={emoji ?? null} emojiSize={22} wellSize={46} wellRadius={16} />
    <span className="flex min-w-0 flex-1 flex-col gap-1"><span className={`block min-w-0 ${proposed ? 'text-[var(--orbit-list-row-secondary,var(--fg-3))]' : 'text-[var(--fg-1)]'}`}><PersonalText id={textId} expanded={shownExpanded} size="base" weight={500}>{title}</PersonalText></span>
    {error ? <span role="alert" className="text-xs text-[var(--status-bad-text)]">{error}</span> : null}
    {meta ? <span data-habit-block-meta="" className="text-xs leading-[1.5] text-[var(--fg-2)]">{meta}</span> : null}
    {reason ? <span title={reason} className="truncate text-xs text-[var(--fg-2)]">{reason}</span> : null}</span></>
  return <div data-habit-block-row="" className="orbit-list-action-surface flex min-w-0 items-center gap-2 rounded-[20px] bg-[var(--bg-card)] p-2">
     <button type="button" aria-label={label ?? title} aria-expanded={shownExpanded} aria-controls={shownExpanded == null ? undefined : textId} disabled={disabled} onClick={open} className="orbit-list-row-body flex min-h-[48px] min-w-0 flex-1 items-center gap-2 rounded-[12px] border-0 bg-transparent text-start transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] focus-visible:outline-2 disabled:opacity-60">{content}</button>
    {control ? <div className="flex shrink-0 items-center">{control}</div> : null}
  </div>
}
