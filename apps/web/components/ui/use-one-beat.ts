'use client'

import { useLayoutEffect } from 'react'
import { skeletonBeat, skeletonPulseIterations } from '@orbit/shared/theme'

const BEAT = 'k-wave-in'
const RUN = skeletonBeat * skeletonPulseIterations

let shapes = 0
let startedAt = -RUN

/** Each waiting shape of the app beats on one clock and comes to rest after a few beats. A shape that mounts during a run is in step with the others, and one that mounts after it starts a new run. */
export function useOneBeat() {
  useLayoutEffect(() => {
    if (!('getAnimations' in document)) return
    const now = Number(document.timeline.currentTime ?? 0)
    shapes += 1
    if (shapes === 1 || now - startedAt >= RUN) startedAt = now
    for (const animation of document.getAnimations()) {
      if (animation instanceof CSSAnimation && animation.animationName === BEAT) animation.startTime = startedAt
    }
    return () => { shapes -= 1 }
  }, [])
}
