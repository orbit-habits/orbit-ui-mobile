'use client'

import { useEffect, useId, useRef, useSyncExternalStore, type RefObject } from 'react'
import {
  isTopModalFocusOwner,
  registerModalFocusOwner,
  subscribeToModalFocusOwners,
  unregisterModalFocusOwner,
} from '@/lib/overlay-stack'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.tabIndex >= 0 && getComputedStyle(element).visibility !== 'hidden' && !element.closest('[inert], [hidden], [aria-hidden="true"]'),
  )
}

function isOwnedMenuTarget(container: HTMLElement, target: Element): boolean {
  const menu = target.closest('[role="menu"][id]')
  return !!menu && Array.from(container.querySelectorAll('[aria-controls]')).some(
    (control) => !control.closest('[inert], [hidden], [aria-hidden="true"]')
      && control.getAttribute('aria-controls')?.split(/\s+/).includes(menu.id),
  )
}

export function useModalFocusTrap(
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  returnFocusTriggerRef?: RefObject<HTMLElement | null>,
  getInitialFocus?: (container: HTMLElement) => HTMLElement,
  initialFocusRef?: RefObject<HTMLElement | null>,
): void {
  const ownerId = useId()
  const returnTargetRef = useRef<HTMLElement | null>(null)
  const ownsFocus = useSyncExternalStore(
    subscribeToModalFocusOwners,
    () => isTopModalFocusOwner(ownerId),
    () => false,
  )

  useEffect(() => {
    if (!open) return
    registerModalFocusOwner(ownerId)
    return () => unregisterModalFocusOwner(ownerId)
  }, [open, ownerId])

  useEffect(() => {
    if (!open || !ownsFocus) return
    const dialog = dialogRef.current
    if (!dialog) return

    const focusFirst = () => {
      const firstFocusable = initialFocusRef?.current ?? getInitialFocus?.(dialog) ?? getFocusableElements(dialog)[0]
      ;(firstFocusable ?? dialog).focus({ preventScroll: true })
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopModalFocusOwner(ownerId)) return
      if (event.key !== 'Tab' || event.defaultPrevented) return
      const focusable = getFocusableElements(dialog)
      if (focusable.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }

      const first = focusable[0]
      const last = focusable.at(-1)
      if (event.shiftKey && (first?.matches(':focus') || document.activeElement === dialog)) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && last?.matches(':focus')) {
        event.preventDefault()
        first?.focus()
      }
    }

    const handleFocusIn = (event: FocusEvent) => {
      if (!isTopModalFocusOwner(ownerId)) return
      if (event.target instanceof Element && !dialog.contains(event.target) && !isOwnedMenuTarget(dialog, event.target)) focusFirst()
    }

    focusFirst()
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('focusin', handleFocusIn)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('focusin', handleFocusIn)
    }
  }, [dialogRef, getInitialFocus, initialFocusRef, open, ownerId, ownsFocus])

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    returnTargetRef.current = returnFocusTriggerRef?.current?.isConnected
      ? returnFocusTriggerRef.current
      : document.activeElement instanceof HTMLElement ? document.activeElement : null

    return () => {
      const returnTarget = returnTargetRef.current
      returnTargetRef.current = null
      const active = document.activeElement
      if (dialog && active instanceof Element && isOwnedMenuTarget(dialog, active)) return
      if (returnTarget?.isConnected) returnTarget.focus()
    }
  }, [dialogRef, open, returnFocusTriggerRef])
}
