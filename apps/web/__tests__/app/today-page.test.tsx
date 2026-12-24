import React from 'react'
import { act, fireEvent, within, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { getTodayBoundary } from '@orbit/shared/utils'
import {
  boundaryKey,
  buildSelectionRefreshKey,
  TodayHabitsPanel,
} from '@/app/(app)/today-page-view'
import { TodayHeader, TodayHeaderRegion } from '@/__tests__/support/today-day-row'
import { Icon } from '@/components/ui/icon'
import type { TodayView } from '@/app/(app)/use-today-page'
import { useHabitViewSearch } from '@/hooks/use-habit-view-search'
import { useUIStore } from '@/stores/ui-store'

vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }))

const TestIntlProvider = NextIntlClientProvider as React.ComponentType<{
  locale: string
  messages: typeof en
  children?: React.ReactNode
}>

const motionTestState = vi.hoisted(() => ({
  animations: [] as Array<{
    from: number
    target: number
    options: { duration?: number; ease?: readonly number[]; onComplete?: () => void }
    stop: ReturnType<typeof vi.fn>
    value: { get: () => number; set: (value: number) => void }
  }>,
  completeAnimations: true,
  reducedMotion: false,
}))

vi.mock('@/components/ui/icons', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/icons')>()),
  ChevronLeft: () => null,
  ChevronRight: () => null,
  MoreVertical: () => <svg data-testid="adjustments-icon" />,
}))

vi.mock('motion/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('motion/react')>()
  const ReactModule = await import('react')
  const resolveStyleValue = (value: unknown) => (
    typeof value === 'object' && value !== null && 'get' in value
      ? (value as { get: () => number }).get()
      : value
  )

  return {
    ...actual,
    AnimatePresence: ({ children }: { children?: React.ReactNode }) => children,
    animate: (
      value: { get: () => number; set: (nextValue: number) => void },
      target: number,
      options: { duration?: number; ease?: readonly number[]; onComplete?: () => void } = {},
    ) => {
      const stop = vi.fn()
      motionTestState.animations.push({
        from: value.get(),
        target,
        options,
        stop,
        value,
      })
      if (motionTestState.completeAnimations) {
        value.set(target)
        options.onComplete?.()
      }
      return { stop }
    },
    motion: {
      span: actual.motion.span,
      div: ({
        children,
        style,
        ...props
      }: {
        children?: React.ReactNode
        style?: { opacity?: unknown; y?: unknown }
        [key: string]: unknown
      }) => {
        return ReactModule.createElement('div', {
          ...props,
          'data-motion-y': resolveStyleValue(style?.y),
          style: { opacity: resolveStyleValue(style?.opacity) },
        }, children)
      },
    },
    useReducedMotion: () => motionTestState.reducedMotion,
  }
})

const planTestState = vi.hoisted(() => ({ plan: 'trial' }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: {
    plan: planTestState.plan,
    hasProAccess: planTestState.plan !== 'free',
    isTrialActive: planTestState.plan === 'trial',
  } }),
}))

vi.mock('@/components/habits/habit-list', () => ({
  HabitList: function MockHabitList(props: {
    showCompleted?: boolean
    onSeeUpcoming?: () => void
    onCreate?: () => void
    createRefusal?: boolean
    filters?: { tagIds?: string[] }
    searchQuery?: string
  }) {
    return (
      <div data-testid="today-habit-list" data-show-completed={String(props.showCompleted)} data-tag-ids={props.filters?.tagIds?.join(',') ?? ''} data-search-query={props.searchQuery ?? ''}>
        <section key={props.searchQuery ?? ''} data-testid="today-habit-list-body" />
        {props.onSeeUpcoming ? (
          <button type="button" onClick={props.onSeeUpcoming}>See upcoming</button>
        ) : null}
        <button type="button" onClick={props.onCreate}>Create manually</button>
        <div aria-live="polite">{props.createRefusal ? en.offline.create.reason : null}</div>
      </div>
    )
  },
}))
afterEach(() => { Reflect.deleteProperty(navigator, 'onLine') })
vi.mock('@/components/habits/bulk-action-bar-v2', () => ({ BulkActionBarV2: () => null }))
vi.mock('@/components/ui/confirm-sheet', () => ({ ConfirmSheet: () => null }))
vi.mock('@/components/ui/capacity-notice', () => ({
  CapacityNotice: ({ message }: { message: string }) => <div>{message}</div>,
}))

const baseProps = {
  dayName: 'Wednesday',
  numericDate: '08/04/2026',
  isTodaySelected: true,
  isTomorrow: false,
  nextDisabled: false,
  onGoToPreviousDay: vi.fn(),
  onGoToToday: vi.fn(),
  onGoToNextDay: vi.fn(),
  previousLabel: 'Previous day',
  goToTodayLabel: 'Go to today',
  nextLabel: 'Next day',
  moreLabel: 'List options',
  searchLabel: 'Search',
  onSearch: vi.fn(),
  selectLabel: 'Select',
  collapseLabel: 'Collapse all',
  allCollapsed: false,
  refreshLabel: 'Refresh',
  completedLabel: 'Show completed',
  showCompleted: false,
  isFetching: false,
  onToggleSelect: vi.fn(),
  onToggleCollapse: vi.fn(),
  onRefresh: vi.fn(),
  onToggleCompleted: vi.fn(),
}

function createMotionView(
  dateStr: string,
  isFetching = false,
): TodayView {
  return {
    activeView: 'today',
    search: { open: false, toggle: vi.fn(), query: '' } as unknown as ReturnType<typeof useHabitViewSearch>,
    changeView: vi.fn(),
    data: { filters: {}, isFetching, habitsById: new Map() },
    habitListRef: { current: null },
    isSelectMode: false,
    nav: {
      dateStr,
      selectedDate: new Date(`${dateStr}T00:00:00`),
      goToNextDay: vi.fn(),
      dateNav: { nextDisabled: false },
    },
    selectedHabitIds: new Set<string>(),
    selection: { handleToggleSelection: vi.fn() },
    setHabitListAllCollapsed: vi.fn(),
    setListSurfaceOpen: vi.fn(),
    setShowCreateModal: vi.fn(),
    setShowCompleted: vi.fn(),
    showCompleted: false,
    toggleSelectMode: vi.fn(),
  } as unknown as TodayView
}

describe('Hoje date control', () => {
  it('offers search as a link to the search page, which keeps its own field and scope', () => {
    const view = createMotionView('2026-04-08')
    view.nav.dateNav = { ...baseProps, shortDayName: 'Wed' }
    view.nav.today = '2026-04-08'
    render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}><TodayHeaderRegion view={view} /></NextIntlClientProvider>)
    expect(screen.getByRole('link', { name: ptBr.nav.search })).toHaveAttribute('href', '/search')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it.each(['all', 'general'] as const)('offers the saved %s view above a hidden date pager', async (activeView) => {
    const view = { ...createMotionView('2026-04-08'), activeView, changeView: vi.fn() }
    view.nav.dateNav = { ...baseProps, shortDayName: 'Wed' }
    view.nav.today = '2026-04-08'
    render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}><TodayHeaderRegion view={view} /></NextIntlClientProvider>)
    const chosen = activeView === 'all' ? ptBr.habits.viewAll : ptBr.habits.viewGeneral
    const views = screen.getByRole('radiogroup', { name: ptBr.habits.viewsLabel })
    expect(within(views).getByRole('radio', { name: chosen })).toBeChecked()
    expect(screen.queryByRole('button', { name: 'Previous day' })).toBeNull()
    expect(screen.getByRole('button', { name: ptBr.habits.listOptions })).toBeVisible()
    fireEvent.click(within(views).getByRole('radio', { name: ptBr.habits.viewToday }))
    expect(view.changeView).toHaveBeenCalledWith('today')
  })

  beforeEach(() => {
    useUIStore.setState({ activeFilters: {} })
    motionTestState.animations.length = 0
    motionTestState.completeAnimations = true
    motionTestState.reducedMotion = false
  })

  it.each([['en', en], ['pt-BR', ptBr]] as const)('restores every frequency choice in %s', async (locale, messages) => {
    render(<NextIntlClientProvider locale={locale} messages={messages}><TodayHeader {...baseProps} /></NextIntlClientProvider>)
    const openFrequencies = async () => {
      fireEvent.pointerDown(screen.getByRole('button', { name: baseProps.moreLabel }), { button: 0, ctrlKey: false })
      await waitForLazyContent()
      fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp('^' + messages.habits.frequencyFilter) }))
    }
    for (const [unit, label] of [
      ['Day', messages.habits.filter.daily], ['Week', messages.habits.filter.weekly],
      ['Month', messages.habits.filter.monthly], ['Year', messages.habits.filter.yearly],
      ['none', messages.habits.filter.oneTime],
    ]) {
      await openFrequencies()
      expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(6)
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: label }))
      expect(useUIStore.getState().activeFilters.frequencyUnit).toBe(unit)
      await openFrequencies()
      expect(screen.getByRole('menuitemcheckbox', { name: label })).toBeChecked()
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: messages.common.all }))
      expect(useUIStore.getState().activeFilters.frequencyUnit).toBeUndefined()
    }
  })

  it('keeps frequency choices usable while refresh is disabled', async () => {
    render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...baseProps} isFetching /></NextIntlClientProvider>)
    fireEvent.pointerDown(screen.getByRole('button', { name: baseProps.moreLabel }), { button: 0, ctrlKey: false })
    expect(await screen.findByRole('menuitem', { name: baseProps.refreshLabel })).toBeDisabled()
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp('^' + en.habits.frequencyFilter) }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: en.habits.filter.weekly }))
    expect(useUIStore.getState().activeFilters.frequencyUnit).toBe('Week')
  })

  it('keeps the same selection key under en and pt-BR', () => {
    expect(buildSelectionRefreshKey).toHaveLength(3)

    const selectedHabitIds = new Set(['habit-2', 'habit-1'])
    const keysByLocale = [
      ['en', buildSelectionRefreshKey(selectedHabitIds, false, false)],
      ['pt-BR', buildSelectionRefreshKey(selectedHabitIds, false, false)],
    ]

    expect(new Set(keysByLocale.map(([, key]) => key))).toEqual(
      new Set(['habit-1,habit-2:some:loggable']),
    )
  })

  it('uses a different selection key for a different selection', () => {
    const firstKey = buildSelectionRefreshKey(new Set(['habit-1']), false, false)
    const secondKey = buildSelectionRefreshKey(new Set(['habit-2']), false, false)

    expect(firstKey).not.toBe(secondKey)
  })

  it('names the date button by its day and date, between the two arrows, and shuts it on today', () => {
    render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...baseProps} /></NextIntlClientProvider>)
    const date = screen.getByRole('button', { name: 'Wednesday, 08/04/2026' })
    expect(date).toHaveAttribute('data-today-date')
    expect(date).toHaveAttribute('aria-disabled', 'true')
    expect(date).not.toHaveAttribute('title')
    expect(screen.getByRole('button', { name: 'Previous day' }).nextElementSibling).toBe(date)
    expect(date.nextElementSibling).toBe(screen.getByRole('button', { name: 'Next day' }))
    expect(date.closest('[data-today-date-row]')).not.toBeNull()
  })

  it('names an off-today date with its way back to today, and keeps the arrows and the list menu in one row', () => {
    render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...baseProps} dayName="Quarta-feira" isTodaySelected={false} /></NextIntlClientProvider>)
    const date = screen.getByRole('button', { name: 'Quarta-feira, 08/04/2026, Go to today' })
    expect(date).toHaveAttribute('aria-disabled', 'false')
    const row = date.closest('[data-today-date-row]')!
    expect(row).toContainElement(screen.getByRole('button', { name: 'Previous day' }))
    expect(row).toContainElement(screen.getByRole('button', { name: 'Next day' }))
    expect(row).toContainElement(screen.getByRole('button', { name: baseProps.moreLabel }))
    fireEvent.click(date)
    expect(baseProps.onGoToToday).toHaveBeenCalled()
  })

  it('disables the forward step at the instance horizon', () => {
    render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...baseProps} nextDisabled /></NextIntlClientProvider>)
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
  })

  it('draws the date arrows as kit icon buttons, which own the hover token', () => {
    render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...baseProps} /></NextIntlClientProvider>)

    for (const name of ['Previous day', 'Next day']) {
      expect(screen.getByRole('button', { name })).toHaveClass('k-ib')
    }
  })

  it('connects the list options button to its menu', async () => {
    render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...baseProps} /></NextIntlClientProvider>)
    const button = screen.getByRole('button', { name: 'List options' })
    fireEvent.pointerDown(button, { button: 0, ctrlKey: false })
    expect(await screen.findByRole('menu')).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById(button.getAttribute('aria-controls')!)).toHaveAttribute('role', 'menu')
  })

  it.each(['trial', 'free', 'pro'])('keeps the plan line off Hoje for a %s account', (plan) => {
    planTestState.plan = plan
    const view = {
      activeView: 'today',
    search: { open: false, toggle: vi.fn(), query: '' } as unknown as ReturnType<typeof useHabitViewSearch>,
      changeView: vi.fn(),
      data: { isFetching: false, refetch: vi.fn(), habitsById: new Map() },
      habitListAllCollapsed: false,
      habitListRef: { current: null },
      isSelectMode: false,
      nav: {
        dateStr: '2026-04-08',
        today: '2026-04-08',
        dateNav: { ...baseProps, dayName: 'Today' },
      },
      setShowCompleted: vi.fn(),
      showCompleted: false,
      toggleSelectMode: vi.fn(),
    } as unknown as TodayView
    const { container } = render(
      <TestIntlProvider locale="en" messages={en}>
        <TodayHeaderRegion view={view} />
      </TestIntlProvider>,
    )
    expect(container.querySelector('[data-trial-line]')).toBeNull()
  })

  it('resolves the read-only boundary to its notice sentence', () => {
    const key = boundaryKey(getTodayBoundary('2026-03-31', '2026-04-08'))
    expect(key).toBe('habits.todayBoundary.readOnly')
    expect(en.habits.todayBoundary.readOnly).toBe('Logging stops 7 days back. You can still edit, move and delete here.')
    expect(ptBr.habits.todayBoundary.readOnly).toBeTruthy()
  })

  it('ignores an upgraded showCompleted true payload when rendering Today', async () => {
    globalThis.localStorage.setItem(
      'orbit-ui-store',
      JSON.stringify({
        state: { activeFilters: {}, activeView: 'today', showCompleted: true },
        version: 4,
      }),
    )
    await useUIStore.persist.rehydrate()

    const view = {
      activeView: 'today',
    search: { open: false, toggle: vi.fn(), query: '' } as unknown as ReturnType<typeof useHabitViewSearch>,
      changeView: vi.fn(),
      data: { filters: {} },
      habitListRef: { current: null },
      isSelectMode: false,
      nav: {
        selectedDate: new Date('2026-04-08T00:00:00'),
        goToNextDay: vi.fn(),
        dateNav: { nextDisabled: false },
      },
      selectedHabitIds: new Set<string>(),
      selection: { handleToggleSelection: vi.fn() },
      setHabitListAllCollapsed: vi.fn(),
      setShowCreateModal: vi.fn(),
      setShowCompleted: vi.fn(),
      showCompleted: false,
      toggleSelectMode: vi.fn(),
    } as unknown as TodayView

    render(<TodayHabitsPanel view={view} onDialScene={() => {}} />)

    expect(screen.getByTestId('today-habit-list')).toHaveAttribute(
      'data-show-completed',
      'false',
    )
    expect(useUIStore.getState()).not.toHaveProperty('showCompleted')
    globalThis.localStorage.clear()
  })

  it('passes a valid tag selection to the redesigned Today habit list', () => {
    const view = createMotionView('2026-04-08')
    view.data.filters = { tagIds: ['tag-1'] }

    render(<TodayHabitsPanel view={view} onDialScene={() => {}} />)

    expect(screen.getByTestId('today-habit-list')).toHaveAttribute('data-tag-ids', 'tag-1')
  })

  it('explains an offline empty-list create request beside the action', () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    const view = createMotionView('2026-04-08')
    render(<TestIntlProvider locale="en" messages={en}><TodayHabitsPanel view={view} onDialScene={() => {}} /></TestIntlProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Create manually' }))
    expect(screen.getByText(en.offline.create.reason)).toBeVisible()
    expect(view.setShowCreateModal).not.toHaveBeenCalled()
    act(() => { useUIStore.getState().resetToday() })
    expect(screen.queryByText(en.offline.create.reason)).toBeNull()
  })

  it('never dims or moves the list during a background refetch', () => {
    motionTestState.completeAnimations = false
    const { rerender } = render(<TodayHabitsPanel view={createMotionView('2026-04-08')} onDialScene={() => {}} />)
    motionTestState.animations.length = 0

    rerender(<TodayHabitsPanel view={createMotionView('2026-04-08', true)} onDialScene={() => {}} />)

    expect(screen.queryByTestId('today-refetch-motion')).toBeNull()
    expect(motionTestState.animations).toEqual([])
  })

  it('opens the four list actions from the header row', async () => {
    render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...baseProps} /></NextIntlClientProvider>)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'List options' }), { button: 0, ctrlKey: false })

    expect(await screen.findByRole('menu', { name: 'List options' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Select' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Collapse all' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Refresh' })).toBeInTheDocument()
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show completed' })).toBeInTheDocument()
  })

  it('renders the Portuguese list options labels in both list states', async () => {
    const labels = ptBr.habits
    expect([labels.collapseAll, labels.expandAll]).toEqual(['Recolher tudo', 'Expandir tudo'])
    const controlProps = {
      ...baseProps,
      moreLabel: labels.listOptions,
      selectLabel: ptBr.common.select,
      collapseLabel: labels.collapseAll,
      refreshLabel: labels.refresh,
      completedLabel: labels.showCompleted,
    }
    const { rerender } = render(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...controlProps} /></NextIntlClientProvider>)
    fireEvent.pointerDown(screen.getByRole('button', { name: labels.listOptions }), { button: 0, ctrlKey: false })
    const menu = await screen.findByRole('menu', { name: labels.listOptions })
    expect(menu).toBeInTheDocument()
    for (const label of [ptBr.common.select, labels.collapseAll, labels.refresh]) expect(screen.getByRole('menuitem', { name: label })).toBeInTheDocument()
    expect(screen.getByRole('menuitemcheckbox', { name: labels.showCompleted })).not.toBeChecked()
    rerender(<NextIntlClientProvider locale="en" messages={en}><TodayHeader {...controlProps} allCollapsed showCompleted collapseLabel={labels.expandAll} completedLabel={labels.showCompleted} /></NextIntlClientProvider>)
    expect(screen.getByRole('menuitem', { name: labels.expandAll })).toBeInTheDocument()
    expect(screen.getByRole('menuitemcheckbox', { name: labels.showCompleted })).toBeChecked()
  })
})

vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))

it('keeps the search link and the alerts bell in the top bar, and the date arrows in the day row', () => {
  const view = createMotionView('2026-04-08')
  view.nav.dateNav = { ...baseProps, shortDayName: 'Wed', isTodaySelected: false }
  view.nav.today = '2026-04-08'
  render(<NextIntlClientProvider locale="en" messages={en}><TodayHeaderRegion view={view} /></NextIntlClientProvider>)
  const row = screen.getByRole('button', { name: 'Previous day' }).closest('[data-today-date-row]')!
  expect(row).not.toContainElement(screen.getByRole('link', { name: 'Search' }))
  expect(screen.getByRole('button', { name: 'Alerts' })).toBeInTheDocument()
})
