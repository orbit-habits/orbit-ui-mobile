'use client'

import { useTranslations } from 'next-intl'
import { PageSkeleton } from '@/components/kit/page-skeleton'

export default function Loading() {
  const t = useTranslations()
  return <PageSkeleton name={t('nav.profile')} shape="settings" label={t('profile.loading')} />
}
