import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { StyleSheet, type LayoutChangeEvent, type ViewProps, type ViewStyle } from 'react-native'
import type { MountEvent, TrueSheetProps } from '@lodev09/react-native-true-sheet'

/** Sends what the native sheet sends before it opens: its mount and the height of its footer. */
export function reportNativeSheetReady({ onMount, footer }: Pick<TrueSheetProps, 'onMount' | 'footer'>) {
  onMount?.({ nativeEvent: null } as MountEvent)
  const layout = { x: 0, y: 0, width: 360, height: 76 }
  const actions = footer as ReactElement<ViewProps> | undefined
  actions?.props.onLayout?.({ nativeEvent: { layout } } as LayoutChangeEvent)
}

function findFooterSpace(node: ReactNode): ReactElement<ViewProps> | null {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode; testID?: string }>(child)) continue
    if (child.props.testID === 'sheet-footer-space') return child as ReactElement<ViewProps>
    const found = findFooterSpace(child.props.children)
    if (found) return found
  }
  return null
}

/** Reports the layout of sheet-footer-space once the sheet reserves a positive footer height. */
export function reportNativeSheetSpaceReady(children: ReactNode, lastHeight: number): number {
  const space = findFooterSpace(children)
  if (!space) return 0
  const flattened = StyleSheet.flatten<ViewStyle>(space.props.style)
  const height = typeof flattened.height === 'number' ? flattened.height : 0
  if (height > 0 && height !== lastHeight) {
    space.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } } as LayoutChangeEvent)
  }
  return height
}
