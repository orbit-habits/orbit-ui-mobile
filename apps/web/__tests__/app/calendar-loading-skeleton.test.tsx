import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, describe, expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { buildCalendarMonthModel } from '@orbit/shared/utils'
import { CALENDAR_MONTH_GRID_GEOMETRY } from '@orbit/shared/utils/calendar-month-state'
import { CalendarGridSkeleton } from '@/app/(app)/calendar/_components/calendar-loading-skeleton'

afterEach(cleanup)

describe('Calendário loading skeleton', () => {
  it('draws one day cell for each day of a month that spans 6 weeks', () => {
    const { gridDays: augustFromSunday } = buildCalendarMonthModel(new Date(2026, 7, 1), new Map(), 0, '2026-08-01')
    expect(augustFromSunday).toHaveLength(CALENDAR_MONTH_GRID_GEOMETRY.maximumRows * CALENDAR_MONTH_GRID_GEOMETRY.columns)

    render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><CalendarGridSkeleton /></NextIntlClientProvider>)

    expect(screen.getByTestId('month-grid-days').children).toHaveLength(augustFromSunday.length)
  })
})
