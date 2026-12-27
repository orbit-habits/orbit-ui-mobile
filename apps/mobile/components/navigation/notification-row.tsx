import { View, Text, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { formatNotificationRelativeTime, getNotificationTargetKey, noticeNote } from '@orbit/shared/utils'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { PersonalText } from '@/components/ui/personal-text'
import { X } from '@/components/ui/icons'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { kitType } from '@/lib/theme'

/** One notice: its title with a dot while it is unread, its words and its age, and a way to delete it. */
export function NotificationRow({ item, index = 0, onOpen, onDelete }: Readonly<{
  item: NotificationItem
  index?: number
  onOpen: (item: NotificationItem) => void
  onDelete: (item: NotificationItem) => void
}>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('row', index)
  const targetKey = getNotificationTargetKey(item.url, item.habitId)
  const unread = !item.isRead
  const age = formatNotificationRelativeTime(item.createdAtUtc, (key, values) => t(`notifications.${key}`, values))
  return (
    <View ref={anchor} collapsable={false} testID={item.isRead ? 'notification-read' : 'notification-unread'} style={styles.row}>
      <Press accessibilityRole="button" onPress={() => onOpen(item)} style={styles.open}
        accessibilityLabel={`${item.title}. ${t(item.isRead ? 'notifications.read' : 'notifications.unread')}${targetKey ? `. ${t(targetKey)}` : ''}`}>
        <View style={styles.title}>
          <View style={styles.name}><PersonalText testID="notification-title" size="base" leading="readable" weight={unread ? 500 : 400} tone={unread ? 'fg1' : 'fg2'}>{item.title}</PersonalText></View>
          {unread ? <View testID="notification-unread-dot" style={[styles.dot, { backgroundColor: tokens.primaryText }]} /> : null}
        </View>
        <Text data-fit="prose" style={[kitType.note, { color: tokens.fg3 }]}>{noticeNote(item.body, age, targetKey ? t(targetKey) : null)}</Text>
      </Press>
      <Press accessibilityRole="button" accessibilityLabel={t('notifications.deleteNotification', { title: item.title })} onPress={() => onDelete(item)} style={styles.delete}>
        <X size={16} color={tokens.fg3} />
      </Press>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64 },
  open: { flex: 1, minWidth: 0, paddingVertical: 12 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1, minWidth: 0 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  delete: { width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
})
