'use client'

import { useTranslations } from 'next-intl'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ThemeToggle } from '@/components/ui/theme-toggle'

/** The top line of the first profile page: its name, the theme and the notifications. */
export function ProfileTop() {
  const t = useTranslations()
  return <TopBar title={t('nav.profile')} tools={<div className="flex items-center lg:hidden"><ThemeToggle /><NotificationBell /></div>} />
}

/** The first profile page while its data waits. The top line stays the same when the page arrives. */
export function ProfileLoading() {
  const t = useTranslations()
  return <div className="contents lg:[&_.k-top]:hidden"><PageSkeleton name={t('nav.profile')} shape="settings" top={<ProfileTop />} label={t('profile.loading')} /></div>
}
