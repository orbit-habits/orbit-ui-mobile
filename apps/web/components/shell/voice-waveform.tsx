'use client'

import { memo, useEffect, useRef, useState } from 'react'
import { nextVoiceBars, subscribeComposerVoiceLevel, voiceBarCount, voiceBarScale } from '@orbit/shared/hooks'
import { useViewportMatch } from '@/hooks/use-viewport-match'

/**
 * A row of thin bars that follows the voice level. The bars move outside React:
 * each sample writes `style.transform` through refs, so a sample renders nothing.
 * React renders again only when the measured width changes the bar count.
 */
export const VoiceWaveform = memo(function VoiceWaveform() {
  const hostRef = useRef<HTMLDivElement>(null)
  const barRefs = useRef<(HTMLSpanElement | null)[]>([])
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const [count, setCount] = useState(0)

  useEffect(() => {
    const host = hostRef.current!
    const observer = new ResizeObserver(() => {
      setCount(voiceBarCount(host.getBoundingClientRect().width))
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (count === 0) return
    let bars = Array<number>(count).fill(0)
    return subscribeComposerVoiceLevel((level) => {
      bars = nextVoiceBars(bars, level, count, reducedMotion)
      bars.forEach((value, index) => {
        const bar = barRefs.current[index]
        if (bar) bar.style.transform = `scaleY(${voiceBarScale(value)})`
      })
    })
  }, [count, reducedMotion])

  const floorScale = `scaleY(${voiceBarScale(0)})`
  return (
    <div ref={hostRef} data-composer-waveform aria-hidden="true" className="relative h-12 min-w-0 flex-1">
      <div className="absolute inset-0 flex items-center justify-end overflow-hidden">
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className="flex h-6 w-1.5 shrink-0 justify-end">
            <span ref={(bar) => { barRefs.current[index] = bar }} data-voice-bar style={{ transform: floorScale }}
              className="block h-6 w-[3px] rounded-[2px] bg-[var(--fg-2)] motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-[var(--ease-standard)]" />
          </span>
        ))}
      </div>
    </div>
  )
})
