'use client'

import { startTransition, useMemo, useOptimistic } from 'react'
import { useTranslations } from 'next-intl'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { SegmentedControl } from '@/components/ui/segmented-control'

interface CalendarViewSelectorProps {
  view: CalendarView
  onChange: (view: CalendarView) => void
}

export function CalendarViewSelector({ view, onChange }: Readonly<CalendarViewSelectorProps>) {
  const t = useTranslations()
  const [shown, setShown] = useOptimistic(view)
  const viewOptions = useMemo(
    () => [
      { value: 'month' as const, label: t('calendar.view.month') },
      { value: 'week' as const, label: t('calendar.view.week') },
      { value: 'range' as const, label: t('calendar.view.range') },
      { value: 'agenda' as const, label: t('calendar.view.agenda') },
    ] as const,
    [t],
  )
  // WHY: a new view draws a whole week or agenda, so the press marks its word at once and the view comes in short steps that a next press can stop. https://react.dev/reference/react/useOptimistic
  const change = (next: CalendarView) => startTransition(() => {
    setShown(next)
    onChange(next)
  })
  return <SegmentedControl<CalendarView> options={viewOptions} value={shown} onChange={change} label={t('calendar.view.switchLabel')} />
}
