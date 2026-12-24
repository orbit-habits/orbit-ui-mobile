'use client'

import { useId, useState, type ReactNode } from 'react'
import { PersonalText } from '@/components/ui/personal-text'

/** One habit of a block: its emoji, its name and its note on a straight line, and its own control at the end. */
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
  return <div data-habit-block-row="" className="cv-row">
    <button type="button" aria-label={label ?? title} aria-expanded={shownExpanded} aria-controls={shownExpanded == null ? undefined : textId} disabled={disabled} onClick={open} className="flex min-h-[50px] min-w-0 flex-1 items-center gap-3 border-0 bg-transparent text-start k-press disabled:opacity-60">
      <span aria-hidden="true" className={emoji ? 'w-6 shrink-0 text-center text-xl' : 'w-6 shrink-0 text-center text-base font-medium text-[var(--fg-3)]'}>{emoji ?? Array.from(title.trim())[0]?.toLocaleUpperCase() ?? ''}</span>
      <span className="cv-row-words">
        <span className="cv-row-label" data-proposed={proposed ? '' : undefined}><PersonalText id={textId} expanded={shownExpanded} size="base" weight={500}>{title}</PersonalText></span>
        {error ? <span role="alert" className="text-[13px] text-[var(--status-bad-text)]">{error}</span> : null}
        {meta ? <span data-habit-block-meta="" className="cv-row-meta">{meta}</span> : null}
        {reason ? <span title={reason} className="cv-row-meta truncate">{reason}</span> : null}
      </span>
    </button>
    {control ? <div className="flex shrink-0 items-center">{control}</div> : null}
  </div>
}
