import { personalText } from '@/__tests__/support/personal-text'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { UserCalendar } from '@orbit/shared/types/calendar'
import { ApiClientError } from '@orbit/shared/utils/error-utils'
const toastError = vi.hoisted(() => vi.fn())

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    if (params) return `${key}:${JSON.stringify(params)}`
    return key
  },
}))

const mutateAsync = vi.fn(() => Promise.resolve())
const useCalendarsMock = vi.fn()

vi.mock('@/hooks/use-calendars', () => ({
  useCalendars: () => useCalendarsMock(),
  useSetSelectedCalendars: () => ({ mutateAsync }),
}))

vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: toastError }) }))

import { CalendarPickerSection } from '@/components/calendar-sync/calendar-picker-section'

function buildCalendar(overrides: Partial<UserCalendar> = {}): UserCalendar {
  return {
    id: 'cal-1',
    name: 'Personal',
    accessRole: 'owner',
    primary: true,
    backgroundColor: '#C4530F',
    isSynced: true,
    ...overrides,
  }
}

describe('CalendarPickerSection', () => {
  beforeEach(() => {
    mutateAsync.mockClear()
    toastError.mockReset()
    useCalendarsMock.mockReset()
  })

  it('renders nothing when disabled', () => {
    useCalendarsMock.mockReturnValue({ data: undefined, isLoading: false, isError: false })
    const { container } = render(<CalendarPickerSection enabled={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders a check row per calendar reflecting its synced state', () => {
    useCalendarsMock.mockReturnValue({
      data: [
        buildCalendar({ id: 'cal-1', name: 'Personal', isSynced: true }),
        buildCalendar({ id: 'cal-2', name: 'Work', primary: false, isSynced: false }),
      ],
      isLoading: false,
      isError: false,
    })

    render(<CalendarPickerSection enabled />)

    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(2)
    expect(switches[0]).toHaveAttribute('aria-checked', 'true')
    expect(switches[1]).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('Personal')).toBeInTheDocument()
    expect(screen.getByText('Work')).toBeInTheDocument()
  })

  it('pages a long calendar list while keeping the total visible', () => {
    useCalendarsMock.mockReturnValue({ data: Array.from({ length: 21 }, (_, index) =>
      buildCalendar({ id: `cal-${index}`, name: `Calendar ${index}` })), isLoading: false, isError: false })
    render(<CalendarPickerSection enabled />)
    expect(screen.getAllByRole('switch')).toHaveLength(20)
    expect(screen.getByText('calendar.showingCount:{"shown":20,"total":21}')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'calendar.showMore' }))
    expect(screen.getAllByRole('switch')).toHaveLength(21)
  })

  it('shows the full Google calendar name on one switch row', () => {
    const name = ('Calendário dos compromissos de toda a família ' + 'encontros '.repeat(12)).trim()
    useCalendarsMock.mockReturnValue({ data: [buildCalendar({ name })], isLoading: false, isError: false })
    render(<CalendarPickerSection enabled />)
    expect(screen.getAllByText(personalText(name))).toHaveLength(1)
    expect(screen.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('persists the flipped synced value on toggle', () => {
    useCalendarsMock.mockReturnValue({
      data: [buildCalendar({ id: 'cal-1', isSynced: true })],
      isLoading: false,
      isError: false,
    })

    render(<CalendarPickerSection enabled />)

    fireEvent.click(screen.getByRole('switch'))
    expect(mutateAsync).toHaveBeenCalledWith({ id: 'cal-1', isSynced: false })
  })

  it('shows textless recovery when saving a calendar is blocked', async () => {
    useCalendarsMock.mockReturnValue({
      data: [buildCalendar()],
      isLoading: false,
      isError: false,
    })
    mutateAsync.mockRejectedValueOnce(new ApiClientError(403, 'Forbidden'))
    render(<CalendarPickerSection enabled />)

    fireEvent.click(screen.getByRole('switch'))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('errors.api.edgeBlockedRetry'))
    expect(toastError).not.toHaveBeenCalled()
  })

  it('shows the loading state', () => {
    useCalendarsMock.mockReturnValue({ data: undefined, isLoading: true, isError: false })
    render(<CalendarPickerSection enabled />)
    expect(screen.getByRole('progressbar', { name: 'calendar.calendars.loading' })).toBeInTheDocument()
  })

  it('shows the error state', () => {
    useCalendarsMock.mockReturnValue({ data: undefined, isLoading: false, isError: true })
    render(<CalendarPickerSection enabled />)
    expect(screen.getByText('calendar.calendars.error')).toBeInTheDocument()
  })

  it('shows the empty state', () => {
    useCalendarsMock.mockReturnValue({ data: [], isLoading: false, isError: false })
    render(<CalendarPickerSection enabled />)
    expect(screen.getByText('calendar.calendars.empty')).toBeInTheDocument()
  })
})
