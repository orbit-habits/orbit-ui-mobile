'use client'

import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { useIsWideDesktop } from './use-is-desktop'
import { useViewportMatch } from './use-viewport-match'

type DialOptions = SceneSpec['options']

const WIDE: DialOptions = { size: 2.7, thing: 1.7 }
const LARGE: DialOptions = { size: 3.4, thing: 2.1 }

/** How large Orbit and the front habit stand in the ring of the day. The ring itself takes its size from `.k-dial` at the same widths. */
export function useDialSize(): DialOptions {
  const wide = useIsWideDesktop()
  const large = useViewportMatch('(min-width: 1600px) and (min-height: 860px)')
  if (large) return LARGE
  return wide ? WIDE : undefined
}
