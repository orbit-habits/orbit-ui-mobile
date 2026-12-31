import { useLayoutEffect } from 'react'
import { create } from 'zustand'
import { useIsScreenInFront } from '@/components/scene/use-screen-in-front'

const useMomentPages = create<{ open: number; change: (by: number) => void }>((set) => ({
  open: 0,
  change: (by) => set((state) => ({ open: state.open + by })),
}))

/** A page on the orange paper tells the shell, so the bar takes the same paper. */
export function useDeclareMomentPage(moment: boolean) {
  const inFront = useIsScreenInFront()
  const change = useMomentPages((state) => state.change)
  // WHY: Suspense cleans up layout effects when the tab freezes, but its passive effects stay live. https://react.dev/reference/react/Suspense#caveats
  useLayoutEffect(() => {
    if (!moment || !inFront) return
    change(1)
    return () => change(-1)
  }, [change, inFront, moment])
}

/** True while the page in front stands on the orange paper. */
export function useHasMomentPage() {
  return useMomentPages((state) => state.open > 0)
}
