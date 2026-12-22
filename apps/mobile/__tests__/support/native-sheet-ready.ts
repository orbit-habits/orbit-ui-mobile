import type { ReactElement } from 'react'
import type { LayoutChangeEvent, ViewProps } from 'react-native'
import type { MountEvent, TrueSheetProps } from '@lodev09/react-native-true-sheet'

/** Sends what the native sheet sends before it opens: its mount and the height of its footer. */
export function reportNativeSheetReady({ onMount, footer }: Pick<TrueSheetProps, 'onMount' | 'footer'>) {
  onMount?.({ nativeEvent: null } as MountEvent)
  const layout = { x: 0, y: 0, width: 360, height: 76 }
  const actions = footer as ReactElement<ViewProps> | undefined
  actions?.props.onLayout?.({ nativeEvent: { layout } } as LayoutChangeEvent)
}
