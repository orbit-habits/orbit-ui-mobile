'use client'

import type { NotificationItem } from '@orbit/shared/types/notification'
import { useTranslations } from 'next-intl'
import { ListMotionItem, ListPresence, ListScope } from '@/components/motion/list-motion'
import { NotificationRow } from './notification-row'

interface NotificationListProps {
  items: NotificationItem[]
  scope: string
  onOpen: (item: NotificationItem) => void
  onDelete: (item: NotificationItem) => void
}

/** The notices as one plain column. The empty, loading and error states are whole screens of the inbox. */
export function NotificationList({ items, scope, onOpen, onDelete }: Readonly<NotificationListProps>) {
  const t = useTranslations()
  return (
    <ul tabIndex={-1} aria-label={t('notifications.title')} className="k-list m-0 list-none p-0 lg:max-w-[640px]">
      <ListScope scope={scope}><ListPresence>
        {items.map((item) => <ListMotionItem as="li" key={item.id}><NotificationRow element="div" item={item} onOpen={onOpen} onDelete={onDelete} /></ListMotionItem>)}
      </ListPresence></ListScope>
    </ul>
  )
}
