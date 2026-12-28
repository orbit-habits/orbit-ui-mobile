import type { ReactNode } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler'

/** The band at the left edge where a swipe back starts, as the native stack of iOS reads it. */
export const EDGE_SWIPE_BAND = 24
const START = 12
const DISTANCE = 48
const SPEED = 500

interface EdgeSwipeBackProps {
  onBack: () => void
  enabled?: boolean
  children: ReactNode
}

/**
 * The swipe from the left edge of the iPhone, for a page that is not a route: a page inside a route, a `Modal` or a moment.
 * It does what the back key of Android does there, one step each time, and moves nothing while the finger moves.
 * It only reads a drag that starts in the band at the left edge (`hitSlop`), so a press anywhere, the band too, reaches the page.
 * It has its own gesture root, because a `Modal` is another native window. Inside another root this one does nothing.
 * Android has its back key and the web its browser, so there it gives the page as it is.
 */
export function EdgeSwipeBack({ onBack, enabled = true, children }: Readonly<EdgeSwipeBackProps>) {
  if (Platform.OS !== 'ios') return <>{children}</>
  return <IosEdgeSwipeBack onBack={onBack} enabled={enabled}>{children}</IosEdgeSwipeBack>
}

function IosEdgeSwipeBack({ onBack, enabled = true, children }: Readonly<EdgeSwipeBackProps>) {
  const swipe = usePanGesture({
    enabled,
    runOnJS: true,
    hitSlop: { left: 0, width: EDGE_SWIPE_BAND },
    activeOffsetX: START,
    failOffsetX: -START,
    failOffsetY: [-2 * START, 2 * START],
    onDeactivate: (event) => {
      if (!event.canceled && (event.translationX >= DISTANCE || event.velocityX >= SPEED)) onBack()
    },
  })
  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={swipe}><View collapsable={false} style={styles.root}>{children}</View></GestureDetector>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({ root: { flex: 1 } })
