vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
import { Suspense, useState, type ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TodayView } from '@/app/(app)/use-today-page'
import { getTodayBoundary } from '@orbit/shared/utils'
import type { TodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import { useHabitViewSearch } from '@/hooks/use-habit-view-search'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'

let chunks: ReturnType<typeof createChunks>
let todayComponents: typeof import('@/app/(app)/today-page-view')
let TodayDayRow: typeof import('@/components/today/today-top')['TodayDayRow']
let SelectTop: typeof import('@/components/today/today-top')['SelectTop']
let DestinationShell: typeof import('@/components/shell/destination-shell')['DestinationShell']

function createChunks() {
  let resolveSelection!: () => void
  let resolveConfirmation!: () => void
  let markSelectionReady!: () => void
  let markConfirmationReady!: () => void
  return {
    selection: {
      promise: new Promise<void>((resolve) => { resolveSelection = resolve }),
      resolve: () => resolveSelection(),
      ready: new Promise<void>((resolve) => { markSelectionReady = resolve }),
      markReady: () => markSelectionReady(),
    },
    confirmation: {
      promise: new Promise<void>((resolve) => { resolveConfirmation = resolve }),
      resolve: () => resolveConfirmation(),
      ready: new Promise<void>((resolve) => { markConfirmationReady = resolve }),
      markReady: () => markConfirmationReady(),
    },
  }
}

vi.mock('next/dynamic', async () => ({
  default: (await import('next/dist/shared/lib/app-dynamic')).default,
}))
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/hooks/use-is-desktop', () => ({
  useIsDesktop: () => false,
  useIsWideDesktop: () => false,
}))
vi.mock('@/hooks/use-keyboard-shortcuts', () => ({ useKeyboardShortcuts: vi.fn() }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { name: 'Test', email: 'test@example.com' } }),
}))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null }))
vi.mock('@/components/shell/shell-412', () => ({
  Shell412: ({ children, header, composer, tabBar }: {
    children: ReactNode
    header?: ReactNode
    composer?: ReactNode
    tabBar?: ReactNode
  }) => <main>{header}{children}{composer}{tabBar}</main>,
}))
vi.mock('@/components/shell/shell-wide', () => ({
  ShellWide: ({ children, header, composer, conversationEntryRow, tabBar }: {
    children: ReactNode
    header?: ReactNode
    composer?: ReactNode
    conversationEntryRow?: { label: string; onOpen: () => void }
    tabBar?: ReactNode
  }) => <main>{header}{children}{composer}<div data-shell-page=""><div data-shell-page-content="" /></div>{conversationEntryRow ? <button type="button" onClick={conversationEntryRow.onOpen}>{conversationEntryRow.label}</button> : null}{tabBar}</main>,
}))
vi.mock('@/components/habits/habit-list', () => ({
  HabitList: () => <p>Morning walk</p>,
}))

function menu(view: TodayView) {
  return {
    ...view.nav.dateNav, moreLabel: 'habits.listOptions', menuHeading: 'common.options', searchLabel: 'nav.search', onSearch: () => {},
    selectLabel: 'common.select', collapseLabel: 'habits.collapseAll', allCollapsed: false, refreshLabel: 'habits.refresh', completedLabel: 'habits.showCompletedMenu',
    showCompleted: true, isFetching: false, onToggleSelect: view.toggleSelectMode, onToggleCollapse: () => {}, onRefresh: () => {}, onToggleCompleted: () => {},
  } as unknown as TodayDateControlProps
}

function TodayHarness() {
  const { TodayHabitsPanel, TodayOverlays } = todayComponents
  const search = useHabitViewSearch('today')
  const [today, setToday] = useState('2026-09-13')
  const [isSelectMode, setSelectMode] = useState(false)
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false)
  const [showBulkSkipSheet, setShowBulkSkipSheet] = useState(false)
  const [selectedHabitIds, setSelectedHabitIds] = useState(new Set(['walk']))
  const [lastAction, setLastAction] = useState('none')
  const view = {
    activeView: 'today',
    search,
    nav: {
      dateStr: '2026-09-06',
      today,
      selectedDate: new Date('2026-09-06T00:00:00'),
      dateNav: {
        dayName: 'Sunday', numericDate: '06/09/2026', rowDate: { weekday: '', date: '06/09/2026' }, isTodaySelected: true,
        nextDisabled: false, previousLabel: 'Previous day',
        nextLabel: 'Next day',
      },
    },
    data: { filters: {} },
    habitListRef: { current: null },
    isSelectMode,
    selectedHabitIds,
    toggleSelectMode: () => setSelectMode((selected) => !selected),
    selection: {
      allSelected: selectedHabitIds.size === 2,
      completionReadOnly: getTodayBoundary('2026-09-06', today) === 'read-only',
      selectAll: () => setSelectedHabitIds(new Set(['walk', 'read'])),
      deselectAll: () => setSelectedHabitIds(new Set()),
      showBulkDeleteConfirm,
      setShowBulkDeleteConfirm,
      showBulkSkipSheet,
      setShowBulkSkipSheet,
      confirmBulkLog: async () => setLastAction('logged'),
      confirmBulkSkip: async (toDate?: string) => setLastAction(toDate ? `moved:${toDate}` : 'skipped'),
      confirmBulkDelete: async () => setLastAction('deleted'),
    },
  } as unknown as TodayView

  return (
    <Suspense fallback={null}>
      <DestinationShell onCreate={vi.fn()}>
        <h1>Today</h1>
        <output aria-label="Last action">{lastAction}</output>
        <button type="button" onClick={() => setToday('2026-09-14')}>Advance day</button>
        {isSelectMode ? <SelectTop count={selectedHabitIds.size} allSelected={view.selection.allSelected} onClose={view.toggleSelectMode} onSelectAll={view.selection.selectAll} onDeselectAll={view.selection.deselectAll} /> : null}
        <TodayDayRow nav={view.nav.dateNav} done={0} total={2} menu={menu(view)} />
        <TodayHabitsPanel view={view} onDialScene={() => {}} />
        <TodayOverlays view={view} />
      </DestinationShell>
    </Suspense>
  )
}

async function enterSelection() {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'habits.listOptions' }), { button: 0, ctrlKey: false })
  await waitForLazyContent()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'common.select' }))
}

function expectTodayVisible() {
  expect(screen.getByRole('heading', { name: 'Today' })).toBeVisible()
  expect(screen.getByText('Morning walk')).toBeVisible()
  expect(screen.getByRole('link', { name: 'nav.calendar' })).toBeVisible()
}

function conversationEntry() {
  const entry = screen.getAllByRole('button', { name: 'shell.conversationEntry.open' }).find((button) => !button.matches('.k-plus-talk'))
  if (!entry) throw new Error('The shell has no conversation entry')
  return entry
}

describe('Today lazy overlays', () => {
  beforeEach(async () => {
    vi.resetModules()
    chunks = createChunks()
    vi.doMock('@/components/habits/selection-tray', async (importOriginal) => {
      await chunks.selection.promise
      const original = await importOriginal<typeof import('@/components/habits/selection-tray')>()
      chunks.selection.markReady()
      return original
    })
    vi.doMock('@/components/ui/confirm-sheet', async (importOriginal) => {
      await chunks.confirmation.promise
      const original = await importOriginal<typeof import('@/components/ui/confirm-sheet')>()
      chunks.confirmation.markReady()
      return original
    })
    todayComponents = await import('@/app/(app)/today-page-view')
    const top = await import('@/components/today/today-top')
    TodayDayRow = top.TodayDayRow
    SelectTop = top.SelectTop
    DestinationShell = (await import('@/components/shell/destination-shell')).DestinationShell
  })

  afterEach(async () => {
    await act(async () => {
      chunks.selection.resolve()
      chunks.confirmation.resolve()
    })
  })

  it('keeps Today visible during each first chunk load and preserves the overlay actions', async () => {
    render(<QueryClientProvider client={new QueryClient()}><TodayHarness /></QueryClientProvider>)
    expect(screen.queryByTestId('bulk-action-bar')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(conversationEntry()).toBeVisible()

    await enterSelection()
    try {
      expectTodayVisible()
      expect(screen.queryByTestId('bulk-action-bar')).not.toBeInTheDocument()
    } finally {
      await act(async () => { chunks.selection.resolve() })
    }

    await waitForLazyContent(chunks.selection.ready)
    const tray = await screen.findByTestId('bulk-action-bar')
    expectTodayVisible()
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(screen.queryByTestId('bulk-action-bar')).not.toBeInTheDocument()
    expect(conversationEntry()).toBeVisible()
    await enterSelection()
    const reopenedTray = await screen.findByTestId('bulk-action-bar')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'common.selectAll' }))
    fireEvent.click(screen.getByRole('button', { name: 'common.deselectAll' }))
    expect(within(reopenedTray).getByRole('button', { name: 'habits.bulkBar.delete' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'common.selectAll' }))
    fireEvent.click(within(reopenedTray).getByRole('button', { name: 'habits.bulkBar.log' }))
    expect(screen.getByLabelText('Last action')).toHaveTextContent('logged')
    fireEvent.click(within(reopenedTray).getByRole('button', { name: 'habits.bulkBar.skip' }))
    await waitForLazyContent()
    const skipDialog = await screen.findByRole('dialog', { name: 'habits.bulkSkip.title' })
    fireEvent.click(within(skipDialog).getByRole('button', { name: 'habits.bulkSkip.nextOccurrence' }))
    await waitForLazyContent()
    expect(screen.getByLabelText('Last action')).toHaveTextContent('skipped')
    fireEvent.click(within(reopenedTray).getByRole('button', { name: 'habits.bulkBar.delete' }))
    try {
      expectTodayVisible()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    } finally {
      await act(async () => { chunks.confirmation.resolve() })
    }

    await waitForLazyContent(chunks.confirmation.ready)
    const dialog = await screen.findByRole('dialog', { name: 'habits.bulkDeleteTitle' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.cancel' }))
    await screen.findByRole('heading', { name: 'Today' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Last action')).toHaveTextContent('skipped')
    fireEvent.click(within(reopenedTray).getByRole('button', { name: 'habits.bulkBar.delete' }))
    const reopened = await screen.findByRole('dialog', { name: 'habits.bulkDeleteTitle' })
    fireEvent.click(within(reopened).getByRole('button', { name: 'habits.bulkDeleteConfirm' }))
    await screen.findByRole('heading', { name: 'Today' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Last action')).toHaveTextContent('deleted')
  })

  it('refreshes the hosted tray when a pinned selection passes the logging limit', async () => {
    render(<QueryClientProvider client={new QueryClient()}><TodayHarness /></QueryClientProvider>)
    await enterSelection()
    await act(async () => { chunks.selection.resolve() })
    await waitForLazyContent(chunks.selection.ready)
    const tray = await screen.findByTestId('bulk-action-bar')
    expect(within(tray).getByRole('button', { name: 'habits.bulkBar.log' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Advance day' }))
    expect(within(tray).getByRole('button', { name: 'habits.bulkBar.log' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(tray).getByRole('button', { name: 'habits.bulkBar.skip' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(tray).getByRole('button', { name: 'habits.bulkBar.delete' })).toBeEnabled()
    fireEvent.click(within(tray).getByRole('button', { name: 'habits.bulkBar.log' }))
    fireEvent.click(within(tray).getByRole('button', { name: 'habits.bulkBar.skip' }))
    expect(screen.getByLabelText('Last action')).toHaveTextContent('none')
  })
})
