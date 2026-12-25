'use client'

import type { ReactNode } from 'react'
import { usePageScroller } from '@/components/shell/shell-scroller-context'

/** The scrolling area of a page. A `low` one leaves room for what stands under it. */
export function PageScroll({ low = false, children }: Readonly<{ low?: boolean; children: ReactNode }>) {
  return <div ref={usePageScroller()} className={low ? 'k-scroll k-low' : 'k-scroll'}>{children}</div>
}
