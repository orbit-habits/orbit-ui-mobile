'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { PaperTone } from '@orbit/shared/theme'
import { Paper } from '@/components/kit/paper'
import { useModalFocusTrap } from '@/components/shell/use-modal-focus-trap'
import { readOverlayOpener } from '@/lib/overlay-opener'

interface MomentOverlayProps {
  label: string
  description?: string
  paper?: PaperTone
  initialFocus?: RefObject<HTMLElement | null>
  onClose: () => void
  opener?: HTMLElement | null
  children: ReactNode
  dataAttributes?: Readonly<Record<string, string>>
}

/**
 * A moment or a question that covers the whole window: one `MomentScreen` with its own scene, in place of a dialog.
 * It holds the focus until it closes, and Escape closes it.
 */
export function MomentOverlay({ label, description, paper = 'page', initialFocus, onClose, opener, children, dataAttributes }: Readonly<MomentOverlayProps>) {
  const root = useRef<HTMLDivElement>(null)
  const descriptionId = useId()
  const [returnTarget] = useState(() => opener ?? readOverlayOpener())
  const trigger = useRef(returnTarget)
  useModalFocusTrap(true, root, trigger, undefined, initialFocus)
  useEffect(() => {
    // WHY: a control can disappear between the loading and the ready view. https://developer.mozilla.org/en-US/docs/Web/API/Document/activeElement
    if (document.activeElement === document.body) root.current?.focus({ preventScroll: true })
  })
  if (typeof document === 'undefined') return null
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }
  return createPortal(
    <Paper ref={root} tabIndex={-1} tone={paper} role="dialog" aria-modal="true" aria-label={label} aria-describedby={description ? descriptionId : undefined} {...dataAttributes} className="fixed inset-0 z-modal flex flex-col bg-[var(--bg)] pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]" onKeyDown={closeOnEscape}>
      {description ? <span id={descriptionId} className="sr-only">{description}</span> : null}
      {children}
    </Paper>,
    document.body,
  )
}
