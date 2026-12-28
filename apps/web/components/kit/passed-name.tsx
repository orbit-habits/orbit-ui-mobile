'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

/** The name of a page in its bar. It shows only after the big title went under the bar, and a screen reader skips it, because the title already says it. */
export function PassedName({ title, children }: Readonly<{ title: RefObject<HTMLElement | null>; children: string }>) {
  const place = useRef<HTMLSpanElement>(null)
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    const heading = title.current
    const bar = place.current?.closest<HTMLElement>('.k-top')
    if (!heading || !bar) return
    const above = bar.closest('[data-shell-scroller]')?.getBoundingClientRect().top ?? 0
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setPassed(!entry.isIntersecting && entry.boundingClientRect.bottom <= bar.getBoundingClientRect().bottom)
    }, { rootMargin: `-${Math.ceil(Math.max(above, 0) + bar.offsetHeight)}px 0px 0px 0px` })
    observer.observe(heading)
    return () => observer.disconnect()
  }, [title, children])
  return <span ref={place} className="k-top-name" aria-hidden="true">{passed ? <b>{children}</b> : null}</span>
}
