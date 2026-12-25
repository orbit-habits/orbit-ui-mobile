'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { PaperTone } from '@orbit/shared/theme'
import { Paper } from '@/components/kit/paper'
import { readOverlayOpener } from '@/lib/overlay-opener'

interface MomentOverlayProps {
  label: string
  description?: string
  paper?: PaperTone
  initialFocus?: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  dataAttributes?: Readonly<Record<string, string>>
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * A moment or a question that covers the whole window: one `MomentScreen` with its own scene, in place of a dialog.
 * It holds the focus until it closes, and Escape closes it.
 */
export function MomentOverlay({ label, description, paper = 'page', initialFocus, onClose, children, dataAttributes }: Readonly<MomentOverlayProps>) {
  const root = useRef<HTMLDivElement>(null)
  const descriptionId = useId()
  const [opener] = useState(readOverlayOpener)
  useEffect(() => {
    // WHY: the overlay covers the whole window, so a focus in it needs no scroll, and a focus that may scroll lays the page out inside the press. https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/focus#preventscroll
    ;(initialFocus?.current ?? root.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true })
    return () => opener?.focus()
  }, [initialFocus, opener])
  useEffect(() => {
    // WHY: a control that leaves the page gives its focus to the body, and then Escape and Tab go past the overlay. https://developer.mozilla.org/en-US/docs/Web/API/Document/activeElement
    if (document.activeElement === document.body) root.current?.focus({ preventScroll: true })
  })
  if (typeof document === 'undefined') return null
  const hold = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); return }
    if (event.key !== 'Tab' || !root.current) return
    const items = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const first = items[0]
    const last = items.at(-1)
    if (!first || !last) return
    if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }
  return createPortal(
    <Paper ref={root} tabIndex={-1} tone={paper} role="dialog" aria-modal="true" aria-label={label} aria-describedby={description ? descriptionId : undefined} {...dataAttributes} className="fixed inset-0 z-modal flex flex-col bg-[var(--bg)] pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]" onKeyDown={hold}>
      {description ? <span id={descriptionId} className="sr-only">{description}</span> : null}
      {children}
    </Paper>,
    document.body,
  )
}
