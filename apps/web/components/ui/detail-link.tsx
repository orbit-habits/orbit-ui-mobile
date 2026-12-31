'use client'

import type { HTMLAttributes, RefCallback } from 'react'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'

interface DetailLinkProps extends HTMLAttributes<HTMLElement> {
  href?: string
  disabled?: boolean
  ref?: RefCallback<HTMLElement>
}

/** A window offers the browser's link actions. A plain press keeps the screen's own navigation or disclosure. */
export function DetailLink({ href, disabled, onClick, onKeyDown, ref, ...props }: Readonly<DetailLinkProps>) {
  const wide = useIsWideDesktop()
  if (!wide || !href || disabled) {
    return <button {...props} type="button" ref={ref} disabled={disabled} onClick={onClick} onKeyDown={onKeyDown} />
  }
  return (
    <a {...props} href={href} ref={ref} draggable={false}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        onClick?.(event)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.key !== ' ' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        if (!event.repeat) event.currentTarget.click()
      }}
    />
  )
}

// WHY: dnd-kit stops propagation of the click after a drag, but the browser still follows the link. https://developer.mozilla.org/docs/Web/API/Event/stopPropagation
export function preventDragNavigation({ activatorEvent }: { activatorEvent: Event }) {
  const target = activatorEvent.target
  const link = target instanceof Element && target.closest('a[href]')
  if (!link) return
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  const clear = () => controller.abort()
  document.addEventListener('click', (event) => {
    // Escape can cancel the drag before mouseup. Only the pointer click belongs to that press. https://developer.mozilla.org/docs/Web/API/UIEvent/detail
    if (event.detail === 0) return
    if (event.composedPath().includes(link)) event.preventDefault()
    clear()
  }, options)
  document.addEventListener('pointerdown', clear, options)
}
