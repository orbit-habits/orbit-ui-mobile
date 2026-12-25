'use client'

import { useTranslations } from 'next-intl'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'

/** The top line of Progress: its name, the share of the page and the notifications. */
export function ProgressTop({ share = true }: Readonly<{ share?: boolean }>) {
  const t = useTranslations()
  return <TopBar views={<b className="k-place lg:sr-only">{t('nav.progress')}</b>} tools={<>{share ? <ShareCardEntryButton variant="button" /> : null}<span className="lg:hidden"><NotificationBell /></span></>} />
}

/** Progress while its data waits. The top line stays the same when the page arrives. */
export function ProgressLoading() {
  const t = useTranslations()
  return <PageSkeleton name={t('progressScreen.title')} shape="sun" top={<ProgressTop />} label={t('progressScreen.loading')} />
}
