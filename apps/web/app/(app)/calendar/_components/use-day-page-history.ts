import { useCallback, useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'

interface DayPageHistoryInput {
  open: boolean
  selectedDay: string
  onClose: () => void
}

/** The day page has its own entry in the history, so Back returns to the month. The entry waits for the address to hold the day. */
export function useDayPageHistory({ open, selectedDay, onClose }: Readonly<DayPageHistoryInput>): () => void {
  const addressDay = useSearchParams().get('date')
  const close = useRef(onClose)
  const entered = useRef(false)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!open || entered.current || addressDay !== selectedDay) return
    entered.current = true
    window.history.pushState(null, '', window.location.href)
  }, [open, addressDay, selectedDay])
  useEffect(() => {
    if (!open) return undefined
    const leave = () => {
      if (!entered.current) return
      entered.current = false
      close.current()
    }
    window.addEventListener('popstate', leave)
    return () => window.removeEventListener('popstate', leave)
  }, [open])
  return useCallback(() => {
    if (entered.current) {
      entered.current = false
      window.history.back()
    }
    close.current()
  }, [])
}
