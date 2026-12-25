'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { deskScene } from '@orbit/shared/utils'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { observeResize } from '@/lib/shared-resize-observer'
import { SceneSlot } from './scene-slot'

const SHORT_WINDOW = '(max-width: 1023px) and (max-height: 520px)'

/** Orbit of a sentence screen. In a short window the keyboard leaves no room for Orbit, so the screen draws only the parts on the answers, as the phone does. */
export function SentenceScene({ scene, talk }: Readonly<{ scene?: SceneSpec; talk?: boolean }>) {
  const short = useViewportMatch(SHORT_WINDOW)
  return <SceneSlot scene={short ? deskScene(scene) : scene} talk={talk} />
}

/** The sentence of a screen. Where the room limits it, the sentence scrolls and shows its end, where the answer word stands. With the keyboard open and no active word, the title stays whole at the top, as on the phone. */
export function SentenceMid({ children }: Readonly<{ children: ReactNode }>) {
  const mid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = mid.current!
    return observeResize(element, () => {
      if (element.scrollHeight <= element.clientHeight) return
      const typing = Boolean(element.closest('[style*="--keyboard-viewport-height"]')) || window.matchMedia(SHORT_WINDOW).matches
      const keepTitle = typing && element.querySelector('.k-ask') !== null && element.querySelector('.k-on') === null
      element.scrollTop = keepTitle ? 0 : element.scrollHeight
    })
  })
  return <div ref={mid} className="k-mid">{children}</div>
}
