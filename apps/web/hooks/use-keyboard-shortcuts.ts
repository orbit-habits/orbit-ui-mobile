'use client'

import { useEffect, useRef } from 'react'
import { requestHabitCreateNavigation } from './use-habit-create-navigation-guard'
import { useRouter } from 'next/navigation'
import { resetRouteTransitionIntent, setRouteTransitionIntent } from '@/lib/motion/route-intent'
import { useShellStore } from '@/stores/shell-store'
import { useUIStore } from '@/stores/ui-store'
import { hasOpenModalFocusOwner, hasOpenOverlay } from '@/lib/overlay-stack'
import { useShellScroller } from '@/components/shell/shell-scroller-context'

const CHORD_TIMEOUT_MS = 1200

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function useKeyboardShortcuts(enabled = true): void {
  const router = useRouter()
  const togglePalette = useShellStore((state) => state.togglePalette)
  const paletteOpen = useShellStore((state) => state.paletteOpen)
  const resetToday = useUIStore((state) => state.resetToday)
  const scroller = useShellScroller()
  const setAstraConversationOpen = useUIStore((state) => state.setAstraConversationOpen)
  const chordArmed = useRef(false)
  const chordTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // react-doctor-disable-next-line effect-needs-cleanup -- FP: the cleanup runs clearChord, which clears chordTimer; RD does not follow a timer armed in a key handler. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  useEffect(() => {
    if (!enabled) return

    function clearChord() {
      chordArmed.current = false
      if (chordTimer.current) {
        clearTimeout(chordTimer.current)
        chordTimer.current = null
      }
    }

    function navigate(path: string, view?: 'today') {
      requestHabitCreateNavigation(() => {
        if (view) {
          resetToday()
          scroller?.scrollTo({ top: 0, behavior: 'instant' })
          if (window.location.pathname === path) {
            resetRouteTransitionIntent()
            window.history.replaceState(null, '', path)
            return
          }
        }
        setRouteTransitionIntent('instant')
        router.push(path)
      })
    }

    function runChord(key: string): boolean {
      switch (key) {
        case 't':
          navigate('/', 'today')
          return true
        case 'c':
          navigate('/calendar')
          return true
        case 'a':
          setAstraConversationOpen(true)
          return true
        case 'i':
          navigate('/progress')
          return true
        case 'p':
          navigate('/profile')
          return true
        default:
          return false
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault()
        if (!paletteOpen && hasOpenModalFocusOwner()) return
        togglePalette()
        return
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isTypingTarget(event.target) || hasOpenOverlay()) {
        clearChord()
        return
      }

      if (chordArmed.current) {
        const handled = runChord(event.key.toLowerCase())
        clearChord()
        if (handled) event.preventDefault()
        return
      }

      if (event.key.toLowerCase() === 'g') {
        chordArmed.current = true
        chordTimer.current = setTimeout(clearChord, CHORD_TIMEOUT_MS)
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      clearChord()
    }
  }, [enabled, paletteOpen, router, togglePalette, resetToday, scroller, setAstraConversationOpen])
}
