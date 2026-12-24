'use client'

import { useEffect } from 'react'

/** WHY: a page or a menu that a pointer opens moves focus to its first control by script, and Chrome then draws the key ring. The root element tells the CSS which input came last. https://developer.mozilla.org/docs/Web/CSS/:focus-visible */
function watchInput() {
  const set = (value: string) => { document.documentElement.dataset.input = value }
  const point = () => set('pointer')
  const press = () => set('key')
  if (!document.documentElement.dataset.input) point()
  document.addEventListener('pointerdown', point, true)
  document.addEventListener('keydown', press, true)
  return () => {
    document.removeEventListener('pointerdown', point, true)
    document.removeEventListener('keydown', press, true)
  }
}

export function InputWatcher() {
  useEffect(watchInput, [])
  return null
}
