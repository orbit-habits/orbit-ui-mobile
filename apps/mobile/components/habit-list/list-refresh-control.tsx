import type { PropsWithChildren } from 'react'
import { Platform, RefreshControl, View, type RefreshControlProps } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

type Props = PropsWithChildren<RefreshControlProps>

function AndroidPull({ enabled = true, refreshing, children, style, onRefresh }: Readonly<Props>) {
  const start = useSharedValue(0)
  const pull = usePanGesture({
    enabled: enabled && !refreshing,
    activeOffsetY: 10,
    failOffsetY: -8,
    failOffsetX: [-12, 12],
    maxPointers: 1,
    onBegin: event => {
      'worklet'
      start.value = event.absoluteY
    },
    onDeactivate: event => {
      'worklet'
      if (onRefresh && !event.canceled && event.absoluteY - start.value >= 100) scheduleOnRN(onRefresh)
    },
  })
  return <GestureDetector gesture={pull}><View style={style} collapsable={false}>{children}</View></GestureDetector>
}

/** Android passes the list and its style to the refresh control. A downward pan at the top replaces the native wheel. */
export const ListRefreshControl = Platform.OS === 'android' ? AndroidPull : RefreshControl
