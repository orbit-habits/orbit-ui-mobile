import { View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Bell } from '@/components/ui/icons'
import { IconButton } from '@/components/ui/icon-button'
import { useNotificationInbox } from '@/hooks/use-notification-inbox'
import { requestHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { plural } from '@/lib/plural'
import { createStyles } from './notification-bell.styles'
import { useUIStore } from '@/stores/ui-store'

export function NotificationBell() {
  const router = useRouter()
  const pathname = usePathname()
  const { visibleUnreadCount: count } = useNotificationInbox()
  return <NotificationBellDisplay count={count} onPress={pathname === '/notifications' ? undefined : () => requestHabitCreateNavigation(
      () => {
        useUIStore.getState().setAstraConversationOpen(false)
        router.push('/notifications')
      },
      () => {
        useUIStore.getState().setAstraConversationOpen(false)
        router.replace('/notifications')
      },
    )} />
}

/** One small point on the bell when a notice waits. The number lives in the label for a screen reader. */
export function NotificationBellDisplay({ count, onPress }: { count: number; onPress?: () => void }) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const styles = createStyles(tokens)
  const label = count > 0 ? plural(t('notifications.bellWithCount', { count }), count) : t('notifications.bell')
  const glyph = <View style={styles.bellGlyph}><Bell size={24} color={tokens.fg2} strokeWidth={2} />{count > 0 ? <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" testID="notification-dot" style={styles.dot} /> : null}</View>
  return onPress ? <View style={styles.bellAction}><IconButton label={label} onClick={onPress}>{glyph}</IconButton></View>
    : <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.bellDisplay}>{glyph}</View>
}
