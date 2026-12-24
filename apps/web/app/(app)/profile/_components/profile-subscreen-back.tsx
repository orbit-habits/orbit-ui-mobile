'use client'

import { useTranslations } from 'next-intl'
import { TopBar } from '@/components/kit/top-bar'

/** The top of a view inside a profile page: the way back to the page. */
export function ProfileSubscreenBack({ onBack }: Readonly<{ onBack: () => void }>) {
  const t = useTranslations()
  return <TopBar onBack={onBack} backLabel={t('common.back')} />
}
