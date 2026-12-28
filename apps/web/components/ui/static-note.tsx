'use client'

import type { ReactNode } from 'react'
import { SPACING } from '@orbit/shared/theme'

/**
 * A note with the look of a toast and no lazy chunk, for a word that must show when the connection is already gone (#3160).
 * It changes or ends by itself, so it has no control.
 */
export function StaticNote({ mark, message, kind }: Readonly<{ mark?: ReactNode; message: string; kind: string }>) {
  'use no memo' // WHY: this runs on the first page of Today, whose script has a byte budget, and its memo caches would save no work, https://react.dev/reference/react-compiler/directives/use-no-memo
  return (
    <p role="status" data-static-note={kind} data-paper="flip" className="k-note" style={{ paddingInlineEnd: SPACING.s16 }}>
      {mark}
      <span className="text-[0.9375rem] leading-[22px]">{message}</span>
    </p>
  )
}
