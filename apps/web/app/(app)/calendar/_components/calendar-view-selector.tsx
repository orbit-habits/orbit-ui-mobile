'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { SegmentedControl } from '@/components/ui/segmented-control'

interface CalendarViewSelectorProps {
  view: CalendarView
  onChange: (view: CalendarView) => void
}

export function CalendarViewSelector({ view, onChange }: Readonly<CalendarViewSelectorProps>) {
  const t = useTranslations()
  const viewOptions = useMemo(
    () => [
      { value: 'month' as const, label: t('calendar.view.month') },
      { value: 'week' as const, label: t('calendar.view.week') },
      { value: 'range' as const, label: t('calendar.view.range') },
      { value: 'agenda' as const, label: t('calendar.view.agenda') },
    ] as const,
    [t],
  )
  return <SegmentedControl<CalendarView> fullWidth options={viewOptions} value={view} onChange={onChange} label={t('calendar.view.switchLabel')} />
}
