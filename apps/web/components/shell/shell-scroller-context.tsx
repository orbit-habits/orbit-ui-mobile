'use client'

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
  type RefCallback,
} from 'react'

interface ShellScrollerContextValue {
  scroller: HTMLElement | null
  registerScroller: (scroller: HTMLElement | null) => void
  registerPage: (scroller: HTMLElement | null) => void
}

const ShellScrollerContext = createContext<ShellScrollerContextValue | null>(null)

export function ShellScrollerProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [shell, registerScroller] = useState<HTMLElement | null>(null)
  const [page, registerPage] = useState<HTMLElement | null>(null)
  const value = useMemo(() => ({ scroller: page ?? shell, registerScroller, registerPage }), [page, shell])

  return (
    <ShellScrollerContext.Provider value={value}>
      {children}
    </ShellScrollerContext.Provider>
  )
}

/** The element that scrolls: the scrolling area of the page, or the shell when the page has none. */
export function useShellScroller(): HTMLElement | null {
  return useContext(ShellScrollerContext)?.scroller ?? null
}

export function useShellScrollerRegistration(): ((scroller: HTMLElement | null) => void) | undefined {
  const context = useContext(ShellScrollerContext)
  return context?.registerScroller
}

/** The ref of the scrolling area of a page. "Back to top" and a second press on a tab then move this area. */
export function usePageScroller(): RefCallback<HTMLElement> {
  const register = useContext(ShellScrollerContext)?.registerPage
  return useCallback((element: HTMLElement | null) => {
    register?.(element)
    return () => register?.(null)
  }, [register])
}
