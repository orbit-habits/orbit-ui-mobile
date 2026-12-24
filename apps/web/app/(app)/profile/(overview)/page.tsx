'use client'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getProfileSectionDestination } from '@orbit/shared/utils/profile-routes'
import { useTranslations } from 'next-intl'
import { PageScreen } from '@/components/kit/screens'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ProfileRows } from '@/components/profile/profile-rows'
import { ProfileUsage } from '@/components/profile/profile-usage'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { useProfile } from '@/hooks/use-profile'

export default function ProfilePage() {
  const t = useTranslations()
  const router = useRouter()
  const searchParams = useSearchParams()
  useEffect(() => {
    const destination = getProfileSectionDestination(searchParams.toString(), globalThis.location.hash)
    if (destination) router.replace(destination)
  }, [router, searchParams])
  const { profile, isLoading, error } = useProfile()
  // WHY: A failed read starts again when a row mounts its own observer, which sets the query back to pending. The skeleton shows only before the first end of a read, so the rows stay mounted. https://tanstack.com/query/v5/docs/framework/react/guides/query-retries
  const [read, setRead] = useState(false)
  if (!isLoading && !read) setRead(true)
  if (isLoading && !read) return <PageSkeleton name={t('nav.profile')} shape="settings" label={t('profile.loading')} />
  const plan = profile?.hasProAccess ? `${t('common.appName')} Pro` : t('profile.allowance.free')
  return (
    <div data-profile-home="" className="contents lg:[&_.k-top]:hidden lg:[&_[data-screen=page]]:justify-center lg:[&_.k-columns]:!flex-none">
    <PageScreen
      name={t('nav.profile')}
      top={<TopBar title={t('nav.profile')} tools={<div className="flex items-center lg:hidden"><ThemeToggle /><NotificationBell /></div>} />}
      title={`${profile?.name ?? t('nav.profile')}|${plan}`}
      scene={{ act: 'perch', options: { target: 'lane', x: 1, size: 0.46, looks: [['lane', 0.5, 0.5], ['cell', 0.3, 0.5, 0], ['cell', 0.3, 0.5, 2]] } }}
      talk
    >
      <div className="flex flex-col pt-8 lg:pt-16" style={{ gap: 24 }}>
        {error ? (
          <p className="m-0 text-[14px] text-[var(--status-bad-text)]">
            {process.env.NODE_ENV === 'development' && error instanceof Error ? error.message : t('errors.loadProfile')}
          </p>
        ) : null}
        {profile ? <ProfileUsage profile={profile} /> : null}
        <div className="lg:hidden"><ProfileRows /></div>
      </div>
    </PageScreen>
    </div>
  )
}
