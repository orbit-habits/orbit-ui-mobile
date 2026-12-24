'use client'

import type { ReactNode } from 'react'
import { useViewportMatch } from '@/hooks/use-viewport-match'

/** From 1024 points a page puts its figures in the column at the right. On a phone they follow the main part in one column. */
export function useWide() {
  return useViewportMatch('(min-width: 1024px)')
}

export function pageParts(wide: boolean, main: ReactNode, rest: ReactNode) {
  return wide ? { children: <div className="flex min-h-full flex-col justify-center">{main}</div>, side: rest } : { children: <>{main}{rest}</> }
}
