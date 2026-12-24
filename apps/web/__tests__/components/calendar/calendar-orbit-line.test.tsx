import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { CalendarOrbitLine, type CalendarOrbitLineProps } from '@/app/(app)/calendar/_components/calendar-orbit-line'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

const state = vi.hoisted(() => ({ flag: true, profile: {} as Record<string, unknown>, reducedMotion: false }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => state.flag }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: state.profile }) }))

const TODAY = '2026-11-13'

function entry(status: CalendarDayEntry['status'], habitId: string): CalendarDayEntry {
  return { habitId, title: habitId, emoji: null, status, isOneTime: false, isRecurring: true, dueTime: null } as unknown as CalendarDayEntry
}

function props(overrides: Partial<CalendarOrbitLineProps> = {}): CalendarOrbitLineProps {
  return {
    view: 'month', currentMonth: new Date(2026, 10, 1), monthDisplayState: 'ready', selectedDay: TODAY, todayKey: TODAY,
    displayMonthDayMap: new Map([[TODAY, [entry('completed', 'a'), entry('upcoming', 'b'), entry('upcoming', 'c')]], ['2026-11-12', []]]),
    displayRangeDayMap: new Map(), rangeLoading: false,
    weekStart: new Date(2026, 10, 9), weekEnd: new Date(2026, 10, 15), agendaStart: new Date(2026, 10, 13), agendaEnd: new Date(2026, 10, 19),
    rangeModel: { start: new Date(2026, 9, 15), end: new Date(2026, 10, 13) }, isOnline: true, ...overrides,
  }
}

function stubMatchMedia() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true, writable: true,
    value: vi.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' && state.reducedMotion, media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false })),
  })
}

function renderLine(lineProps: CalendarOrbitLineProps, locale: 'en' | 'pt-BR' = 'en') {
  const messages = locale === 'en' ? en : ptBR
  const ui = (next: CalendarOrbitLineProps) => <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><CalendarOrbitLine {...next} /></NextIntlClientProvider>
  const view = render(ui(lineProps))
  return { ...view, update: (next: CalendarOrbitLineProps) => view.rerender(ui(next)) }
}

const fetchSpy = vi.fn()
beforeEach(() => {
  state.flag = true
  state.reducedMotion = false
  state.profile = { ...createMockProfile(), aiMessagesUsed: 0, aiMessagesLimit: 50, hasProAccess: true }
  stubMatchMedia()
  vi.stubGlobal('fetch', fetchSpy)
  useUIStore.getState().setAstraConversationOpen(false)
  useChatStore.getState().setDraft('')
})
afterEach(() => { vi.unstubAllGlobals(); fetchSpy.mockReset() })

describe('the Calendário Orbit line', () => {
  it.each([
    ['en', 'The 13th: 1 of 3 done.'],
    ['pt-BR', 'Dia 13: 1 de 3 feitos.'],
  ] as const)('states the selected day for the screen reader, with the sentence as the accessible name in %s', (locale, sentence) => {
    renderLine(props(), locale)
    const row = screen.getByRole('button', { name: sentence })
    expect(row).toBeEnabled()
    expect(screen.getByTestId('calendar-orbit-line')).toHaveClass('sr-only')
  })

  it('changes the sentence on a day select and starts no request', () => {
    const view = renderLine(props())
    view.update(props({ selectedDay: '2026-11-12' }))
    expect(screen.getByRole('button', { name: 'Nothing planned that day.' })).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('states the future month and the empty month in the line', () => {
    const view = renderLine(props({ monthDisplayState: 'future', currentMonth: new Date(2027, 0, 1), selectedDay: '2027-01-01' }))
    expect(screen.getByRole('button', { name: 'This month has not arrived yet.' })).toBeInTheDocument()
    view.update(props({ monthDisplayState: 'empty' }))
    expect(screen.getByRole('button', { name: 'Nothing planned in November.' })).toBeInTheDocument()
  })

  it('opens the conversation with the selected day offered above the composer', () => {
    renderLine(props())
    fireEvent.click(screen.getByRole('button', { name: 'The 13th: 1 of 3 done.' }))
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    expect(useChatStore.getState().draft).toBe('Tell me about November 13 in my calendar.')
  })

  it.each([
    ['at the message limit', { aiMessagesUsed: 50, aiMessagesLimit: 50 }, true],
    ['at the free plan limit that the profile does not name', { aiMessagesUsed: 5, aiMessagesLimit: undefined, hasProAccess: false }, true],
    ['offline', {}, false],
  ] as const)('disables the row with the reason %s, while the day sentence still shows', (_case, profile, isOnline) => {
    state.profile = { ...state.profile, ...profile }
    renderLine(props({ isOnline }))
    const row = screen.getByRole('button', { name: 'The 13th: 1 of 3 done.' })
    expect(row).toBeDisabled()
    const reason = isOnline ? en.conversation.restLimit : en.todayAstra.guided.offline
    expect(reason).toBe(isOnline ? en.conversation.restLimit : en.todayAstra.guided.offline)
    expect(row).toHaveAccessibleDescription(reason)
  })

  it('states nothing while the month loads', () => {
    const { container } = renderLine(props({ monthDisplayState: 'loading' }))
    expect(container.innerHTML).toBe('')
  })

  it('states the selected day in the week view and closes up when the day is outside the week', () => {
    const week = new Map([[TODAY, [entry('completed', 'a')]]])
    const view = renderLine(props({ view: 'week', displayRangeDayMap: week }))
    expect(screen.getByRole('button', { name: 'The 13th: all done.' })).toBeInTheDocument()
    view.update(props({ view: 'week', displayRangeDayMap: week, weekStart: new Date(2026, 10, 16), weekEnd: new Date(2026, 10, 22) }))
    expect(screen.queryByTestId('calendar-orbit-line')).toBeNull()
  })
})
