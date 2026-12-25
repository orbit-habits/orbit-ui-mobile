'use client'

import { useMemo } from 'react'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { dialRing } from '@orbit/shared/utils'
import { useIsWideDesktop } from './use-is-desktop'
import { useViewportMatch } from './use-viewport-match'

type DialOptions = SceneSpec['options']

const WIDE = { size: 2.7, thing: 1.7 }
const LARGE = { size: 3.4, thing: 2.1 }

/** How large Orbit and the front habit stand in the ring of the day. The ring takes its size from `.k-dial` at the same widths, and `radius` is the one that fits the height. */
export function useDialSize(radius = dialRing('wide').radius): DialOptions {
  const wide = useIsWideDesktop()
  const large = useViewportMatch('(min-width: 1600px) and (min-height: 860px)')
  return useMemo(() => {
    if (!wide && !large) return undefined
    const { size, thing } = large ? LARGE : WIDE
    return { size: Math.round(size * radius / dialRing('wide').radius * 100) / 100, thing }
  }, [wide, large, radius])
}
