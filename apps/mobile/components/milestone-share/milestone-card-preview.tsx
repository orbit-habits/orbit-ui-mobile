import { useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { MILESTONE_SHARE_CARD_WIDTH } from './milestone-share-card'

/** Scales the card to the width of its column, and to `room` points of height when a screen gives one. Only the preview shrinks: the card keeps its 360 width for the capture. */
export function MilestoneCardPreview({ children, room }: Readonly<{ children: ReactNode; room?: number }>) {
  const [frameWidth, setFrameWidth] = useState(0)
  const [cardHeight, setCardHeight] = useState(0)
  const fitHeight = room !== undefined && cardHeight > 0 ? room / cardHeight : 1
  const scale = Math.max(0, Math.min(1, frameWidth > 0 ? frameWidth / MILESTONE_SHARE_CARD_WIDTH : 1, fitHeight))
  // WHY: both sizes come after the native layout, so the card shows once it fits and never shrinks on the screen. https://reactnative.dev/docs/view#onlayout
  const fitted = frameWidth > 0 && cardHeight > 0
  return (
    <View
      testID="milestone-card-preview"
      onLayout={(event) => setFrameWidth(event.nativeEvent.layout.width)}
      style={[styles.previewFrame, cardHeight > 0 ? { height: cardHeight * scale } : null, { opacity: fitted ? 1 : 0 }]}
    >
      <View
        testID="milestone-card-scale"
        onLayout={(event) => setCardHeight(event.nativeEvent.layout.height)}
        style={{ width: MILESTONE_SHARE_CARD_WIDTH, transform: [{ scale }], transformOrigin: 'top center' }}
      >
        {children}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  previewFrame: { width: '100%', alignItems: 'center', overflow: 'hidden' },
})
