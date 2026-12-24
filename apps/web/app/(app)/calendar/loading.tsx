'use client'

import { useTranslations } from 'next-intl'
import { CalendarLoading } from '@/components/calendar-loading'

export default function Loading() {
  return <CalendarLoading label={useTranslations()('common.loading')} />
}
