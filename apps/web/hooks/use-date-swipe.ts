'use client'

import { useRef, type MouseEvent, type TouchEvent } from 'react'
import { CALENDAR_HORIZONTAL_SWIPE_DIRECTION_RATIO, CALENDAR_MONTH_SWIPE_THRESHOLD } from '@orbit/shared/utils'
import { DATE_DRAG_START, DATE_SWIPE_EDGE } from '@orbit/shared/utils/date-swipe'
import { hasOpenPromptBlockingOverlay } from '@orbit/shared/stores'
import { useUIStore } from '@/stores/ui-store'
import { useIsWideDesktop } from './use-is-desktop'

interface DateSwipe {
  onPrevious: () => void
  onNext?: () => void
  enabled: boolean
}

export function useDateSwipe({ onPrevious, onNext, enabled }: DateSwipe) {
  const wide = useIsWideDesktop()
  const start = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)
  const blocked = () => !enabled || hasOpenPromptBlockingOverlay(useUIStore.getState())
  return {
    onTouchStartCapture(event: TouchEvent) {
      const point = event.touches[0]
      const target = event.target as Element
      start.current = null
      dragged.current = false
      if (!point || event.touches.length !== 1 || blocked() || !event.currentTarget.contains(target)) return
      if (wide ? !target.closest('.k-month-swipe') : target.closest('.k-top, .k-daytop')) return
      start.current = { x: point.clientX, y: point.clientY }
    },
    onTouchMoveCapture(event: TouchEvent) {
      const point = event.touches[0]
      const from = start.current
      if (!point || !from) return
      const dx = Math.abs(point.clientX - from.x)
      const dy = Math.abs(point.clientY - from.y)
      if (dx > DATE_DRAG_START && dx > dy) dragged.current = true
      if (!dragged.current && dy > DATE_DRAG_START) start.current = null
    },
    onTouchCancelCapture() { start.current = null },
    onTouchEndCapture(event: TouchEvent) {
      const point = event.changedTouches[0]
      const from = start.current
      start.current = null
      if (!point || !from || blocked()) return
      const dx = point.clientX - from.x
      const dy = point.clientY - from.y
      if (Math.abs(dx) <= Math.abs(dy) * CALENDAR_HORIZONTAL_SWIPE_DIRECTION_RATIO || Math.abs(dx) <= DATE_DRAG_START) return
      dragged.current = true
      if (Math.abs(dx) <= CALENDAR_MONTH_SWIPE_THRESHOLD || (!wide && (from.x <= DATE_SWIPE_EDGE || from.x >= window.innerWidth - DATE_SWIPE_EDGE))) return
      if (dx < 0) onNext?.()
      else onPrevious()
    },
    onPointerDownCapture() { dragged.current = false },
    onClickCapture(event: MouseEvent) {
      if (!dragged.current || !event.detail) return
      event.preventDefault()
      event.stopPropagation()
      dragged.current = false
    },
  }
}
