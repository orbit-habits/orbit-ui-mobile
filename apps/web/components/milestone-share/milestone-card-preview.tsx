'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { MILESTONE_SHARE_CARD_WIDTH } from './milestone-share-card'

/** Scales the card to the width of its column, and to `room` pixels of height when a screen gives one. `start` puts it on the left edge of the column, on the line of the controls around it. Only the preview shrinks: the card keeps its 360 width for the capture. */
export function MilestoneCardPreview({ children, room, start = false }: Readonly<{ children: ReactNode; room?: number; start?: boolean }>) {
  const frameRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ scale: number; height: number | undefined }>({ scale: 1, height: undefined })
  useLayoutEffect(() => {
    const frame = frameRef.current
    const card = cardRef.current
    if (!frame || !card || typeof ResizeObserver === 'undefined') return undefined
    function measure() {
      if (!frame || !card || frame.clientWidth === 0 || card.offsetHeight === 0) return
      const fitHeight = room === undefined ? 1 : room / card.offsetHeight
      const scale = Math.max(0, Math.min(1, frame.clientWidth / MILESTONE_SHARE_CARD_WIDTH, fitHeight))
      const height = card.offsetHeight * scale
      // WHY: the size comes before the paint, so the first picture of the card already fits its frame. https://react.dev/reference/react-dom/flushSync
      flushSync(() => setFit((current) => (current.scale === scale && current.height === height ? current : { scale, height })))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(card)
    return () => observer.disconnect()
  }, [room])
  return (
    <div ref={frameRef} data-milestone-card-preview="" data-preview-scale={fit.scale} className={`flex w-full items-start overflow-hidden ${start ? 'justify-start' : 'justify-center'}`} style={{ height: fit.height }}>
      <div ref={cardRef} style={{ width: MILESTONE_SHARE_CARD_WIDTH, flex: '0 0 auto', transform: `scale(${fit.scale})`, transformOrigin: start ? 'top left' : 'top center' }}>{children}</div>
    </div>
  )
}
