'use client'

import { useEffect } from 'react'

const RINGLESS = '.orbit-menu-item, [data-flow-screen] *'

/** WHY: a page or a menu that a pointer opens moves focus to its first control by script, and Chrome then draws the key ring. Only the control with focus is told which input came last, because a mark on the root element restyles the whole page inside the press. https://developer.mozilla.org/docs/Web/CSS/:focus-visible */
function watchInput() {
  let pointer = true
  const mark = (target: EventTarget | null) => {
    if (target instanceof Element && target.matches(RINGLESS)) target.toggleAttribute('data-pointer-focus', pointer)
  }
  const point = () => { pointer = true; mark(document.activeElement) }
  const press = () => { pointer = false; mark(document.activeElement) }
  const focus = (event: FocusEvent) => mark(event.target)
  mark(document.activeElement)
  document.addEventListener('pointerdown', point, true)
  document.addEventListener('keydown', press, true)
  document.addEventListener('focusin', focus, true)
  return () => {
    document.removeEventListener('pointerdown', point, true)
    document.removeEventListener('keydown', press, true)
    document.removeEventListener('focusin', focus, true)
  }
}

export function InputWatcher() {
  useEffect(watchInput, [])
  return null
}
