import { useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { isSmallScreen, SCREEN_MARGIN } from '@orbit/shared/theme'

/** The size of the screen, its side margin, and the scale of the letters of the person. `left` and `right` are the margin of the content at each side: the page margin plus the side safe area of a phone on its side. The papers still reach the edge of the glass. */
export function useScreen() {
  const { width, height, fontScale } = useWindowDimensions()
  const inset = useSafeAreaInsets()
  const small = isSmallScreen(width, height)
  const margin = small ? SCREEN_MARGIN.small : SCREEN_MARGIN.phone
  return { width, height, fontScale, small, margin, inset: { left: inset.left || 0, right: inset.right || 0 }, left: margin + (inset.left || 0), right: margin + (inset.right || 0) } as const
}
