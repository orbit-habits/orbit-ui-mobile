'use client'

import { IconButton } from '@/components/ui/icon-button'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { updateScrollToTopState } from '@orbit/shared/utils'
import { useShellScroller } from '@/components/shell/shell-scroller-context'
import { getShellHeading } from '@/components/shell/shell-heading'
import { ArrowUp } from '@/components/ui/icons'

function ScrollerButton({ scroller }: Readonly<{ scroller: HTMLElement }>) {
  const t = useTranslations()
  const scrollState = useRef({ offset: 0, visible: false })
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const read = () => {
      const next = updateScrollToTopState(scrollState.current, scroller.scrollTop, scroller.clientHeight)
      if (next.visible !== scrollState.current.visible) setVisible(next.visible)
      scrollState.current = next
    }
    // WHY: the capture phase runs before the list draws its new rows, so this read finds a clean layout and forces none. https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener#usecapture
    const options = { capture: true, passive: true }
    // eslint-disable-next-line local/no-scroll-listener-motion -- React state changes only when the button comes or goes, and the scroll reader of motion measures the whole page on each frame
    scroller.addEventListener('scroll', read, options)
    return () => scroller.removeEventListener('scroll', read, options)
  }, [scroller])
  if (!visible) return null
  return (
    <span className="flex rounded-full bg-[var(--bg-elev)]"><IconButton label={t('common.backToTop')} onClick={() => {
        scroller.scrollTo({ top: 0, behavior: 'instant' })
        const heading = getShellHeading(document)
        const target = heading ?? scroller
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
        target.focus({ preventScroll: true })
        scrollState.current = { offset: 0, visible: false }
        setVisible(false)
      }}><ArrowUp size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></span>
  )
}

export function ScrollToTopButton() {
  const scroller = useShellScroller()
  return scroller ? <ScrollerButton scroller={scroller} /> : null
}
