'use client'

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefCallback,
} from 'react'
import { usePathname } from 'next/navigation'
import { restoreScrollAfterPop } from '@/lib/scroll-memory'

interface ShellScrollerContextValue {
  scroller: HTMLElement | null
  registerScroller: (scroller: HTMLElement | null) => void
  registerPage: (scroller: HTMLElement) => () => void
}

const PAGE_VIEWPORT_SCROLL = '[data-shell-scroller] [data-page-viewport] *'
const ShellScrollerContext = createContext<ShellScrollerContextValue | null>(null)

export function ShellScrollerProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [shell, registerScroller] = useState<HTMLElement | null>(null)
  const [pages, setPages] = useState<HTMLElement[]>([])
  const registerPage = useCallback((scroller: HTMLElement) => {
    setPages((current) => (current.includes(scroller) ? current : [...current, scroller]))
    return () => {
      setPages((current) => (current.includes(scroller) ? current.filter((item) => item !== scroller) : current))
    }
  }, [])
  const page = pages.at(-1) ?? null
  const value = useMemo(() => ({ scroller: page ?? shell, registerScroller, registerPage }), [page, registerPage, shell])
  useScrollMemory()

  return (
    <ShellScrollerContext.Provider value={value}>
      {children}
    </ShellScrollerContext.Provider>
  )
}

function useScrollMemory() {
  const pathname = usePathname()
  useLayoutEffect(() => {
    queueMicrotask(restoreScrollAfterPop)
  }, [pathname])
}

/** The element that scrolls: the scrolling area of a docked page, or the shell when the page scrolls as one. */
export function useShellScroller(): HTMLElement | null {
  return useContext(ShellScrollerContext)?.scroller ?? null
}

export function useShellScrollerRegistration(): ((scroller: HTMLElement | null) => void) | undefined {
  const context = useContext(ShellScrollerContext)
  return context?.registerScroller
}

/** The ref of the scrolling area of a page. Only a page inside `[data-page-viewport]` scrolls there instead of the shell. */
export function usePageScroller(): RefCallback<HTMLElement> {
  const registerPage = useContext(ShellScrollerContext)?.registerPage
  const elementRef = useRef<HTMLElement | null>(null)
  const releaseRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => () => {
    releaseRef.current?.()
    releaseRef.current = null
  }, [registerPage])

  useLayoutEffect(() => {
    const element = elementRef.current
    if (registerPage && element?.matches(PAGE_VIEWPORT_SCROLL)) {
      releaseRef.current ??= registerPage(element)
      return
    }
    releaseRef.current?.()
    releaseRef.current = null
  })

  return useCallback((element: HTMLElement | null) => {
    if (elementRef.current === element) return
    releaseRef.current?.()
    releaseRef.current = null
    elementRef.current = element
  }, [])
}
