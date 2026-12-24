import { createContext, useContext, type ReactNode } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

const TopInsetTaken = createContext(false)

/** Says that the parts around the children already stand below the bar of the system, or that a new window starts and they do not. */
export function TopInset({ taken, children }: Readonly<{ taken: boolean; children: ReactNode }>) {
  return <TopInsetTaken value={taken}>{children}</TopInsetTaken>
}

/** The height of the bar of the system that a screen leaves free, or 0 when a part around it does. */
export function useTopInset() {
  const { top } = useSafeAreaInsets()
  return useContext(TopInsetTaken) ? 0 : top
}
