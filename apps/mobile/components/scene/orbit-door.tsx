import { StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'
import type { Rect } from '@orbit/scene'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { Press } from '@/components/kit/press'
import { useUIStore } from '@/stores/ui-store'

const AWAY = -9999

/** The way into the conversation: a tap on Orbit. The scene draws Orbit and says where it is, and this part is its press. */
export function OrbitDoor({ place }: Readonly<{ place: SharedValue<Rect | null> }>) {
  const { t } = useTranslation()
  const openConversation = useUIStore((state) => state.setAiConversationOpen)
  const blocked = useUIStore((state) => state.showCreateModal || state.isSelectMode || state.openOverlayIds.length > 0 || state.aiConversationOpen)
  const seat = useAnimatedStyle(() => {
    const at = place.value
    const width = Math.max(at?.width ?? 0, at ? TOUCH_TARGET_MIN : 0)
    const height = Math.max(at?.height ?? 0, at ? TOUCH_TARGET_MIN : 0)
    return { width, height, transform: [{ translateX: at ? at.left - (width - at.width) / 2 : AWAY }, { translateY: at ? at.top - (height - at.height) / 2 : AWAY }] }
  })
  if (blocked) return null
  return (
    <Animated.View pointerEvents="box-none" style={[styles.seat, seat]}>
      <Press testID="conversation-entry-button" accessibilityRole="button" accessibilityLabel={t('shell.conversationEntry.open')} onPress={() => { openConversation(true) }} style={styles.press} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({ seat: { position: 'absolute', left: 0, top: 0 }, press: { ...StyleSheet.absoluteFill, borderRadius: 9999 } })
