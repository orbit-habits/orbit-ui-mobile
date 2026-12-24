import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { NotificationRow } from './notification-row'

/** The notices as one plain column. The empty, loading and error states are whole screens of the inbox. */
export function NotificationList({ items, onOpen, onDelete }: Readonly<{
  items: NotificationItem[]
  onOpen: (item: NotificationItem) => void
  onDelete: (item: NotificationItem) => void
}>) {
  const { t } = useTranslation()
  return (
    <View accessibilityLabel={t('notifications.title')} testID="notification-rows">
      {items.map((item, index) => <NotificationRow key={item.id} item={item} index={index} onOpen={onOpen} onDelete={onDelete} />)}
    </View>
  )
}
