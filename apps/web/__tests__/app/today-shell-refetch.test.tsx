vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
import { beforeEach, expect, it, vi } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen } from '@testing-library/react'
import { useTodayPage } from '@/app/(app)/use-today-page'
import { DestinationShell } from '@/components/shell/destination-shell'
import { useUIStore } from '@/stores/ui-store'

const state = vi.hoisted(() => ({
  paints: [] as boolean[],
  pathname: '/',
  width: 412,
  habits: { hasFetched: true, habitsCount: 1, isFetching: false, showLoadError: false },
  accountHabits: undefined as number | undefined,
}))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname, useParams: () => ({}), useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('@/hooks/use-keyboard-shortcuts', () => ({ useKeyboardShortcuts: () => {} }))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null }))
vi.mock('@/app/(app)/use-today-navigation', () => ({ useTodayNavigation: () => ({ dateStr: '2026-09-04' }) }))
vi.mock('@/app/(app)/use-today-selection', () => ({ useTodaySelection: () => ({}) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabitCountLoaded: () => ({ count: state.accountHabits ?? state.habits.habitsCount, isLoaded: true }) }))
vi.mock('@/app/(app)/use-today-habits-data', () => ({ useTodayHabitsData: () => state.habits }))

const createControls = () => screen.queryAllByRole('button', { name: 'nav.createHabit' })
const barCreate = () => document.querySelector('[data-shell-tab-bar] [data-scene="plus"]')

function FirstPaint() {
  useLayoutEffect(() => { state.paints.push(barCreate() !== null) })
  return null
}

function TodayShell({ mounted = true }: { mounted?: boolean }) {
  return <DestinationShell onCreate={() => {}}><FirstPaint />{mounted ? <TodayPage /> : null}</DestinationShell>
}

function TodayPage() {
  useTodayPage('2026-09-04', null)
  return <h1>Today</h1>
}

beforeEach(() => {
  state.habits = { hasFetched: true, habitsCount: 1, isFetching: false, showLoadError: false }
  state.accountHabits = undefined
  state.paints = []
  state.pathname = '/'
  state.width = 412
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: state.width >= Number(query.match(/min-width: (\d+)px/)?.[1]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  useUIStore.setState(useUIStore.getInitialState())
})

function conversationEntry() {
  const entry = screen.getAllByRole('button', { name: 'shell.astraButton.open' }).find((button) => button.matches('[data-shell-astra-row]'))
  if (!entry) throw new Error('The side column has no conversation entry')
  return entry
}

it('keeps the create control of the bar, and the conversation entry of the side column, through a pending habits refresh', () => {
  state.width = 1280
  const { rerender } = render(<TodayShell />)
  const create = createControls()
  expect(create.length).toBeGreaterThan(0)
  const entry = conversationEntry()
  state.habits = { ...state.habits, isFetching: true }
  rerender(<TodayShell />)
  expect(createControls()).toEqual(create)
  expect(conversationEntry()).toBe(entry)
  state.habits = { ...state.habits, isFetching: false, showLoadError: false }
  rerender(<TodayShell />)
  expect(createControls()).toEqual(create)
  expect(conversationEntry()).toBe(entry)
  expect(screen.queryByRole('textbox')).toBeNull()
})

it.each([
  { hasFetched: false, habitsCount: 0, isFetching: true, showLoadError: false },
  { hasFetched: false, habitsCount: 3, isFetching: true, showLoadError: false },
  { hasFetched: false, habitsCount: 0, isFetching: false, showLoadError: true },
  { hasFetched: true, habitsCount: 0, isFetching: false, showLoadError: false },
  { hasFetched: true, habitsCount: 2, isFetching: false, showLoadError: false },
])('draws the create control in the bar on the first frame, in every Today state: %j', (habits) => {
  state.habits = habits
  render(<TodayShell />)
  expect(state.paints).toEqual([true])
  expect(barCreate()).toBeVisible()
})

it('keeps the create control in place when the list arrives and again after returning to Today', () => {
  state.habits = { hasFetched: false, habitsCount: 0, isFetching: true, showLoadError: false }
  const view = render(<TodayShell />)
  const create = barCreate()
  expect(create).not.toBeNull()
  state.habits = { hasFetched: true, habitsCount: 2, isFetching: false, showLoadError: false }
  view.rerender(<TodayShell />)
  expect(barCreate()).toBe(create)
  state.paints = []
  view.rerender(<TodayShell mounted={false} />)
  view.rerender(<TodayShell />)
  expect(state.paints.every(Boolean)).toBe(true)
})

it.each([412, 1280])('draws the whole shell, including the create control, at %i with every query pending', (width) => {
  state.width = width
  state.habits = { hasFetched: false, habitsCount: 0, isFetching: true, showLoadError: false }
  const view = render(<TodayShell />)
  expect(screen.getAllByRole('button', { name: 'nav.createHabit' }).length).toBeGreaterThan(0)
  expect(view.container.querySelector('[data-shell-sidebar]')).not.toBeNull()
  expect(view.container.querySelector('[data-shell-tab-bar]')).not.toBeNull()
})

it.each([412, 1280].flatMap(width => [false, true].map(showLoadError => ({ width, showLoadError }))))(
  'keeps the bar, its create control and no floating viewport for a settled Today at $width with load error=$showLoadError', ({ width, showLoadError }) => {
    state.width = width
    state.habits = { hasFetched: !showLoadError, habitsCount: 0, isFetching: false, showLoadError }
    const view = render(<TodayShell />)
    expect(view.container.querySelector('[data-shell-fab]')).toBeNull()
    expect(createControls().length).toBeGreaterThan(0)
    expect(view.container.querySelector('[data-floating="true"]')).toBeNull()
    state.habits = { ...state.habits, isFetching: true }
    view.rerender(<TodayShell />)
    expect(createControls().length).toBeGreaterThan(0)
    expect(view.container.querySelector('[data-floating="true"]')).toBeNull()
  },
)

it.each(['/calendar', '/progress', '/profile', '/habits/habit-1'])(
  'uses its own chrome on %s while Today is pending', (pathname) => {
    state.pathname = pathname
    const view = render(<TodayShell mounted={false} />)
    expect(view.container.querySelector('[data-shell-fab]')).toBeNull()
    expect(view.container.querySelector('[data-floating="true"]')).toBeNull()
  },
)
