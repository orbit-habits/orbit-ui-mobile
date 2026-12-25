import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { runServerAction } from '@/lib/client-action'
import { setApiFetchTranslate } from '@/lib/api-fetch'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import { useState, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import type { NormalizedHabit } from '@orbit/shared/types/habit'

Element.prototype.scrollIntoView = vi.fn()

const mockPush = vi.fn()
const mockSetPaletteOpen = vi.fn()
const mockSetActiveView = vi.fn()
const mockLogHabitMutate = vi.fn()
const mockSkipHabitMutate = vi.fn()

interface NormalizedHabitQueryData {
  topLevelHabits: NormalizedHabit[]
  habitsById: Map<string, NormalizedHabit>
  childrenByParent: Map<string, string[]>
}

interface HabitsQueryState {
  data?: NormalizedHabitQueryData
  isPending: boolean
  isSuccess: boolean
}

let habitsQuery: HabitsQueryState

function buildQueryData(habits: NormalizedHabit[]): NormalizedHabitQueryData {
  const habitsById = new Map(habits.map((habit) => [habit.id, habit]))
  const childrenByParent = new Map<string, string[]>()
  for (const habit of habits) {
    if (habit.parentId === null) continue
    const siblings = childrenByParent.get(habit.parentId) ?? []
    siblings.push(habit.id)
    childrenByParent.set(habit.parentId, siblings)
  }
  return {
    habitsById,
    childrenByParent,
    topLevelHabits: habits.filter((habit) => habit.parentId === null),
  }
}

vi.mock('next-intl', () => ({ useLocale: () => 'en',
  useTranslations: () => (key: string) =>
    key === 'command.groups.destinations' ? 'Destinations' : key,
}))

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: mockPush }),
}))

vi.mock('@/hooks/use-is-client', () => ({
  useIsClient: () => true,
}))

vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useSearchHabits: () => habitsQuery }))
vi.mock('@/hooks/use-habits', () => ({
  useLogHabit: () => ({ mutate: mockLogHabitMutate }),
  useSkipHabit: () => ({ mutate: mockSkipHabitMutate }),
}))

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: mockLogHabitMutate }),
  useSkipHabit: () => ({ mutate: mockSkipHabitMutate }) }
})

import {
  CommandPalette,
  CommandPaletteBackground,
} from '@/components/command/command-palette'
import { Sheet } from '@/components/ui/sheet'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { useKeyboardShortcuts } from '@/hooks/use-keyboard-shortcuts'
import { useHabitCreateNavigationGuard } from '@/hooks/use-habit-create-navigation-guard'
import { getCurrentRouteTransitionIntent, resetRouteTransitionIntent } from '@/lib/motion/route-intent'
import { useShellStore } from '@/stores/shell-store'
import { useUIStore } from '@/stores/ui-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { ACCOUNT_CHANGED_ERROR_CODE } from '@/app/actions/action-result'

const NavIcon = () => <svg data-testid="nav-icon" />
const navItems = [
  { id: 'hoje', label: 'Today', icon: NavIcon, onSelect: () => mockPush('/') },
  { id: 'calendario', label: 'Calendar', icon: NavIcon, onSelect: () => mockPush('/calendar') },
  { id: 'progresso', label: 'Progress', icon: NavIcon, onSelect: () => mockPush('/progress') },
  { id: 'perfil', label: 'Profile', icon: NavIcon, onSelect: () => mockPush('/profile') },
] as const

function DraftGuard({ leaving, onNavigate }: Readonly<{ leaving: boolean; onNavigate: (action: () => void) => void }>) {
  useHabitCreateNavigationGuard({ active: true, dirty: true, leaving, onNavigate, onReturn: () => {} })
  return null
}

async function renderPaletteContent(content: ReactNode) {
  const view = render(content)
  await waitForLazyContent()
  if (useShellStore.getState().paletteOpen) await screen.findByRole('combobox')
  return view
}

async function renderPalette() {
  return renderPaletteContent(<CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />)
}

beforeEach(() => {
  useUIStore.setState({ openOverlayIds: [], setActiveView: mockSetActiveView })
  useAppToastStore.setState({ currentToast: null, queue: [] })
  mockSetPaletteOpen.mockImplementation((value: boolean) => {
    useShellStore.setState({ paletteOpen: value })
  })
  useShellStore.setState({
    paletteOpen: true,
    setPaletteOpen: mockSetPaletteOpen,
  })
  habitsQuery = {
    data: buildQueryData([
      createMockHabit({ id: 'h1', title: 'Run', emoji: '🏃', isOverdue: true }),
    ]),
    isPending: false,
    isSuccess: true,
  }
  mockPush.mockClear()
  mockLogHabitMutate.mockClear()
  mockSkipHabitMutate.mockClear()
  mockSetPaletteOpen.mockClear()
  mockSetActiveView.mockClear()
})

describe('CommandPalette', () => {
  it('excludes General habits only from the Skip page', async () => {
    habitsQuery.data = buildQueryData([
      createMockHabit({ id: 'general', title: 'Undated routine', isGeneral: true, frequencyUnit: null }),
      createMockHabit({ id: 'daily', title: 'Daily walk' }),
    ])
    await renderPaletteContent(<CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />)
    const user = userEvent.setup()
    await user.type(screen.getByRole('combobox'), 'Undated')
    expect(await screen.findByRole('option', { name: 'Undated routine' })).toBeInTheDocument()
    await user.clear(screen.getByRole('combobox'))
    fireEvent.click(screen.getByText('command.skipHabit'))
    const daily = await screen.findByRole('option', { name: 'Daily walk' })
    expect(screen.queryByRole('option', { name: 'Undated routine' })).toBeNull()
    fireEvent.click(daily)
    expect(mockSkipHabitMutate).toHaveBeenCalledWith({ habitId: 'daily' }, expect.any(Object))
  })

  it('announces a stale action once inside the active dialog', async () => {
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    setApiFetchTranslate((key) => key)
    mockSkipHabitMutate.mockImplementation(() => { void runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action'))) })
    await renderPaletteContent(<CommandPaletteBackground><UpdateAvailableBanner /><AppToastHost /><CommandPalette navItems={navItems} onCreateHabit={vi.fn()} /></CommandPaletteBackground>)
    const dialog = screen.getByRole('dialog')
    const region = dialog.querySelector('[data-update-live-region]')
    expect(region).toBeEmptyDOMElement()
    fireEvent.click(screen.getByText('command.skipHabit'))
    await act(async () => { fireEvent.click(screen.getByText('Run')) })
    expect(region).toHaveTextContent('errors.api.appUpdated')
    expect(screen.getAllByText('errors.api.appUpdated')).toHaveLength(1)
    expect(dialog).toContainElement(screen.getByRole('button', { name: 'errors.api.reload' }))
    expect(document.querySelectorAll('[data-update-banner]')).toHaveLength(1)
    expect(dialog.querySelector('[data-update-banner]')).not.toBeNull()
    expect(dialog.querySelectorAll('[data-asset="orbit-mascot"], [data-orbit-state]')).toHaveLength(0)
  })

  it('renders the search input when the palette is open', async () => {
    await renderPalette()
    expect(
      screen.getByRole('combobox', { name: 'command.placeholder' }),
    ).toHaveAttribute('placeholder', 'command.placeholder')
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
  })

  it('names the dialog after the palette title instead of the input placeholder', async () => {
    await renderPalette()
    expect(screen.getByRole('dialog', { name: 'command.title' })).toBeInTheDocument()
  })

  it('names the focusable menu root and keeps keyboard selection in the input', async () => {
    const user = userEvent.setup()
    await renderPalette()
    const input = screen.getByRole('combobox', { name: 'command.placeholder' })
    const menu = input.closest<HTMLElement>('[cmdk-root]')!
    expect(menu).toHaveAccessibleName('command.title')
    expect(screen.getByRole('group', { name: 'command.title' })).toBe(menu)
    expect(menu).toHaveAttribute('tabindex', '-1')
    const previous = input.getAttribute('aria-activedescendant')
    menu.focus()
    expect(menu).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(input).toHaveFocus()
    expect(input).not.toHaveAttribute('aria-activedescendant', previous)
    expect(document.getElementById(input.getAttribute('aria-activedescendant')!)).toHaveAttribute('aria-selected', 'true')
  })

  it('does not render the menu when the palette is closed', async () => {
    useShellStore.setState({ paletteOpen: false })
    await renderPalette()
    expect(screen.queryByPlaceholderText('command.placeholder')).not.toBeInTheDocument()
  })

  it('runs a navigate command through router.push and closes', async () => {
    await renderPalette()
    fireEvent.click(screen.getByText('Calendar'))
    expect(mockPush).toHaveBeenCalledWith('/calendar')
    expect(mockSetPaletteOpen).toHaveBeenCalledWith(false)
  })

  it('renders actions and destinations in that order, with no habit before a query is typed', async () => {
    await renderPalette()
    const groupNames = () => Array.from(document.querySelectorAll<HTMLElement>('[data-command-group]')).map((group) => group.dataset.commandGroup)

    expect(groupNames()).toEqual(['actions', 'destinations'])
    expect(screen.getByText('Destinations')).toBeInTheDocument()
  })

  it('offers exactly the four shell destinations', async () => {
    await renderPalette()
    const destinationGroup = document.querySelector<HTMLElement>(
      '[data-command-group="destinations"]',
    )

    expect(destinationGroup).not.toBeNull()
    expect(
      Array.from(destinationGroup?.querySelectorAll('[cmdk-item]') ?? []).map(
        (item) => item.textContent,
      ),
    ).toEqual(['Today', 'Calendar', 'Progress', 'Profile'])
  })

  it('jumps to a searched habit via router.push', async () => {
    await renderPalette()
    await userEvent.setup().type(screen.getByRole('combobox'), 'Run')
    fireEvent.click(await screen.findByText('Run'))
    expect(mockPush).toHaveBeenCalledWith('/habits/h1')
  })

  it.each([
    ['a searched habit', 'Run', '/habits/h1'],
    ['a destination', 'Calendar', '/calendar'],
  ])('writes the instant intent for %s only after the draft guard approves', async (_row, label, route) => {
    history.replaceState(null, '', '/habits/new')
    resetRouteTransitionIntent()
    const held: (() => void)[] = []
    let pushedIntent: string | undefined
    mockPush.mockImplementationOnce(() => { pushedIntent = getCurrentRouteTransitionIntent() })
    const palette = (leaving: boolean) => <>
      <DraftGuard leaving={leaving} onNavigate={(action) => held.push(action)} />
      <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
    </>
    try {
      const view = await renderPaletteContent(palette(false))
      if (label === 'Run') await userEvent.setup().type(screen.getByRole('combobox'), 'Run')

      fireEvent.click(await screen.findByText(label))

      expect(held).toHaveLength(1)
      expect(mockPush).not.toHaveBeenCalled()
      expect(getCurrentRouteTransitionIntent()).toBe('neutral')

      view.rerender(palette(true))
      act(() => held[0]!())

      expect(mockPush).toHaveBeenCalledExactlyOnceWith(route)
      expect(pushedIntent).toBe('instant')
    } finally {
      mockPush.mockReset()
      resetRouteTransitionIntent()
      history.replaceState(null, '', '/')
    }
  })

  it('leaves a failed log to the mutation error toast', async () => {
    await renderPalette()
    fireEvent.click(screen.getByText('command.logHabit'))
    fireEvent.click(screen.getByText('Run'))
    expect(mockLogHabitMutate).toHaveBeenCalledWith(
      { habitId: 'h1', intent: 'log' },
      { onSuccess: expect.any(Function) },
    )
  })

  it('keeps the reason of a refused Skip inside the palette while its mutation settles', async () => {
    mockSkipHabitMutate.mockImplementation((_input, callbacks: { onError?: (error: Error) => void }) => {
      useAppToastStore.getState().showError('This habit has ended.')
      callbacks.onError?.(new Error('Skip failed'))
    })
    await renderPaletteContent(
      <CommandPaletteBackground>
        <div data-shell-notice=""><AppToastHost /></div>
        <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
      </CommandPaletteBackground>,
    )

    fireEvent.click(screen.getByText('command.skipHabit'))
    fireEvent.click(screen.getByText('Run'))

    const palette = screen.getByRole('dialog', { name: 'command.title' })
    expect(document.querySelector('[data-command-palette-background]')).toHaveAttribute('inert')
    await waitFor(() => expect(palette.querySelector('[role="alert"]')).toHaveTextContent('This habit has ended.'))
    expect(palette.querySelector('[role="alert"]')).toHaveAttribute('aria-live', 'polite')
    expect(mockSkipHabitMutate).toHaveBeenCalledOnce()
  })

  it('shows the account-change Reload notice from a failed Skip mutation inside the palette', async () => {
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useAccountScopedMutation({
      mutationFn: async (_input: { habitId: string }) => {
        throw Object.assign(new Error('Account changed'), { code: ACCOUNT_CHANGED_ERROR_CODE, status: 409 })
      },
    }), { wrapper })
    mockSkipHabitMutate.mockImplementation((input, callbacks) => result.current.mutate(input, callbacks))
    await renderPaletteContent(
      <CommandPaletteBackground>
        <div data-shell-notice=""><AppToastHost /></div>
        <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
      </CommandPaletteBackground>,
    )

    fireEvent.click(screen.getByText('command.skipHabit'))
    fireEvent.click(screen.getByText('Run'))

    const palette = screen.getByRole('dialog', { name: 'command.title' })
    await waitFor(() => expect(palette.querySelector('[role="alert"]')).toHaveTextContent('errors.api.accountChanged'))
    expect(palette).toContainElement(screen.getByRole('button', { name: 'errorScreen.reload' }))
    expect(document.querySelector('[data-command-palette-background]')).toHaveAttribute('inert')
  })

  it('keeps account-change Reload operable inside the open palette', async () => {
    const user = userEvent.setup()
    const reload = vi.fn()
    mockSkipHabitMutate.mockImplementation(() => {
      useAppToastStore.getState().showError('Account changed', 'Reload', reload)
    })
    await renderPaletteContent(
      <CommandPaletteBackground>
        <div data-shell-notice=""><AppToastHost /></div>
        <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
      </CommandPaletteBackground>,
    )

    fireEvent.click(screen.getByText('command.skipHabit'))
    fireEvent.click(screen.getByText('Run'))

    const palette = screen.getByRole('dialog', { name: 'command.title' })
    const background = document.querySelector('[data-command-palette-background]')
    expect(background).toHaveAttribute('inert')
    expect(mockSkipHabitMutate).toHaveBeenCalledWith(
      { habitId: 'h1' }, { onSuccess: expect.any(Function) },
    )
    await waitFor(() => expect(palette.querySelector('[role="alert"]')).toHaveTextContent('Account changed'))
    const reloadButton = screen.getByRole('button', { name: 'Reload' })
    reloadButton.focus()
    expect(reloadButton).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(reload).toHaveBeenCalledOnce()
    expect(palette.querySelector('[role="alert"]')?.closest('[aria-hidden="true"][inert]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull()
    await waitFor(() => expect(palette.querySelector('[role="alert"]')).toBeNull())
    expect(screen.getByRole('dialog', { name: 'command.title' })).toBeInTheDocument()
  })

  it('closes when Escape is pressed in the focused search input', async () => {
    const user = userEvent.setup()
    await renderPalette()
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveFocus())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mockSetPaletteOpen).toHaveBeenCalledWith(false)
  })

  it('backs out of a command page before Escape closes the overlay', async () => {
    const user = userEvent.setup()
    await renderPalette()
    await user.click(screen.getByText('command.logHabit'))

    await user.keyboard('{Escape}')

    expect(screen.getByText('command.createHabit')).toBeInTheDocument()
    expect(mockSetPaletteOpen).not.toHaveBeenCalled()
    expect(screen.getByRole('combobox')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each(['log', 'skip'] as const)('keeps the field focused after clicking %s', async (page) => {
    const user = userEvent.setup()
    await renderPalette()
    await user.click(screen.getByText(`command.${page}Habit`))
    const input = screen.getByRole('combobox')
    expect(input).toHaveFocus()
    await user.keyboard('ab')
    expect(input).toHaveValue('ab')
  })

  it('keeps the field focused after Enter opens the skip page', async () => {
    const user = userEvent.setup()
    await renderPalette()
    const input = screen.getByRole('combobox')
    await waitFor(() => expect(input).toHaveFocus())
    for (let step = 0; step < 12 && screen.getByText('command.skipHabit').closest('[cmdk-item]')?.getAttribute('aria-selected') !== 'true'; step++) await user.keyboard('{ArrowDown}')
    await user.keyboard('{Enter}')
    expect(screen.getByText('command.page.skip')).toBeInTheDocument()
    expect(input).toHaveFocus()
    await user.keyboard('ab')
    expect(input).toHaveValue('ab')
  })

  it('renders one keycap per hint', async () => {
    await renderPalette()
    expect(Array.from(document.querySelectorAll('kbd'), (key) => key.textContent)).toEqual(['↑↓', '↵', 'esc'])
    expect(screen.getByText('command.hints.select')).toBeInTheDocument()
  })

  it('shows the key-hint footer with the back hint only on a sub-page', async () => {
    await renderPalette()
    expect(screen.getByText('command.hints.navigate')).toBeInTheDocument()
    expect(screen.getByText('command.hints.select')).toBeInTheDocument()
    expect(screen.getByText('command.hints.close')).toBeInTheDocument()
    expect(screen.queryByText('command.hints.back')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('command.logHabit'))

    expect(screen.queryByText('command.hints.close')).not.toBeInTheDocument()
    expect(screen.getAllByText('command.hints.back')).toHaveLength(1)
  })

  it('does not open over a Sheet that already owns modal focus', async () => {
    function SheetFirstHarness() {
      const [sheetOpen, setSheetOpen] = useState(true)
      useKeyboardShortcuts()
      return (
        <>
          {sheetOpen ? (
            <Sheet title="Sheet owner" onClose={() => setSheetOpen(false)}>
              <button type="button" autoFocus>Sheet action</button>
            </Sheet>
          ) : null}
          <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
        </>
      )
    }

    useShellStore.setState({ paletteOpen: false })
    await renderPaletteContent(<SheetFirstHarness />)
    const sheetDialog = await screen.findByRole('dialog', { name: 'Sheet owner' })

    fireEvent.keyDown(document, { key: 'k', ctrlKey: true })

    expect(useShellStore.getState().paletteOpen).toBe(false)
    expect(screen.queryByRole('dialog', { name: 'command.title' })).not.toBeInTheDocument()
    expect(sheetDialog).toContainElement(document.activeElement as HTMLElement)
  })

  it('yields focus and Escape to a Sheet opened above the palette', async () => {
    const user = userEvent.setup()
    function PaletteFirstHarness() {
      const [sheetOpen, setSheetOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setSheetOpen(true)}>Open sheet</button>
          <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
          {sheetOpen ? (
            <Sheet title="Sheet owner" onClose={() => setSheetOpen(false)}>
              <button type="button">Sheet action</button>
            </Sheet>
          ) : null}
        </>
      )
    }

    await renderPaletteContent(<PaletteFirstHarness />)
    const paletteInput = screen.getByPlaceholderText('command.placeholder')
    await waitFor(() => expect(paletteInput).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }))
    const sheetDialog = await screen.findByRole('dialog', { name: 'Sheet owner' })
    act(() => { useAppToastStore.getState().showQueued('Still here', 'Undo', vi.fn()) })
    await act(async () => { await vi.dynamicImportSettled() })
    expect(sheetDialog.querySelector('[data-kind]')).toBeNull()
    expect(document.querySelector('[aria-label="command.title"] [data-kind]')).toBeNull()
    await waitFor(() =>
      expect(sheetDialog).toContainElement(document.activeElement as HTMLElement),
    )

    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sheet owner' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'command.title' }).querySelector('[data-kind]')).toBeNull()
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('Still here')
    expect(mockSetPaletteOpen).not.toHaveBeenCalledWith(false)
    await waitFor(() => expect(paletteInput).toHaveFocus())

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mockSetPaletteOpen).toHaveBeenCalledWith(false)
  })

  it('returns from a sub-page through the breadcrumb back button', async () => {
    await renderPalette()
    fireEvent.click(screen.getByText('command.skipHabit'))
    expect(screen.queryByText('command.createHabit')).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('common.back'))

    expect(screen.getByText('command.createHabit')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('command.placeholder')).toHaveFocus()
  })

  it('drops isolation and closes the palette when upgrade removes its owner', async () => {
    const route = (pathname: '/' | '/upgrade') => (
      <CommandPaletteBackground>
        <main>{pathname}</main>
        {pathname === '/' ? (
          <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
        ) : null}
      </CommandPaletteBackground>
    )
    const { rerender } = await renderPaletteContent(
      route('/'),
    )
    const background = document.querySelector('[data-command-palette-background]')

    expect(background).toHaveAttribute('inert')
    expect(background).toHaveAttribute('aria-hidden', 'true')

    rerender(route('/upgrade'))

    await waitFor(() => {
      expect(background).not.toHaveAttribute('inert')
      expect(background).not.toHaveAttribute('aria-hidden')
      expect(useShellStore.getState().paletteOpen).toBe(false)
    })

    rerender(route('/'))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(background).not.toHaveAttribute('inert')
  })

  it('does not expose the removed create goal command', async () => {
    await renderPalette()

    expect(screen.queryByText('command.createGoal')).not.toBeInTheDocument()
  })

  it('does not claim no results while the habits query is still loading', async () => {
    habitsQuery = { data: undefined, isPending: true, isSuccess: false }
    await renderPalette()
    fireEvent.click(screen.getByText('command.logHabit'))

    expect(screen.queryByText('command.empty')).not.toBeInTheDocument()
    expect(screen.queryByText('Run')).not.toBeInTheDocument()
  })

  it('focuses the search input on open and keeps Tab inside the panel', async () => {
    await renderPalette()
    const input = screen.getByPlaceholderText('command.placeholder')
    await waitFor(() => expect(input).toHaveFocus())

    fireEvent.keyDown(document, { key: 'Tab' })

    expect(input).toHaveFocus()
  })

  it('restores focus to the previously focused element on close', async () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()

    const { rerender } = await renderPalette()
    await waitFor(() =>
      expect(screen.getByPlaceholderText('command.placeholder')).toHaveFocus(),
    )

    useShellStore.setState({ paletteOpen: false })
    rerender(<CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />)

    expect(trigger).toHaveFocus()
    trigger.remove()
  })
})

describe.each([{ guided: false }, { guided: true }])('the command palette with orbit_guided_flows $guided', ({ guided }) => {
  beforeEach(() => { if (guided) enableTestFlags('orbit_guided_flows') })

  it('returns the focus to its opener in the page behind, which refuses the focus while it is inert', async () => {
    const focus = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'focus')!
    const plainFocus = focus.value as (this: HTMLElement, options?: FocusOptions) => void
    const guard = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
      if (!this.closest('[inert]')) plainFocus.call(this, options)
    })
    act(() => useShellStore.setState({ paletteOpen: false }))
    try {
      render(<QueryClientProvider client={new QueryClient()}><CommandPaletteBackground>
        <button type="button">Open search</button>
        <CommandPalette navItems={navItems} onCreateHabit={vi.fn()} />
      </CommandPaletteBackground></QueryClientProvider>)
      const opener = screen.getByRole('button', { name: 'Open search' })
      opener.focus()
      act(() => useShellStore.setState({ paletteOpen: true }))
      await waitForLazyContent()
      expect(await screen.findByRole('combobox')).toHaveFocus()
      act(() => useShellStore.setState({ paletteOpen: false }))
      await waitFor(() => expect(opener).toHaveFocus())
    } finally { guard.mockRestore() }
  })

  it('opens and closes in the commit of the press, with no animation to wait for and Orbit perched on its sheet', async () => {
    useShellStore.setState({ paletteOpen: false })
    await renderPalette()
    expect(screen.queryByRole('dialog')).toBeNull()

    act(() => { useShellStore.setState({ paletteOpen: true }) })
    const dialog = screen.getByRole('dialog', { name: 'command.title' })
    const layers = [dialog.parentElement!, dialog, ...dialog.parentElement!.querySelectorAll<HTMLElement>('*')]
    expect(layers.filter((layer) => layer.style.transition || layer.style.animation || layer.style.opacity || layer.style.transform)).toEqual([])
    expect(document.querySelectorAll('[data-motion], [data-list-motion], [data-state="closed"]')).toHaveLength(0)
    await screen.findByRole('combobox')
    await waitFor(() => expect(document.querySelectorAll('[data-asset="orbit-mascot"], [data-orbit-state]')).toHaveLength(1))
    expect(document.querySelectorAll('[data-command-group] [data-asset="orbit-mascot"], [data-command-group] [data-orbit-state]')).toHaveLength(0)

    act(() => { useShellStore.setState({ paletteOpen: false }) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: 'common.close' })).toBeNull()
  })

  it('keeps the groups, the hints, and the log and skip requests of a habit row', async () => {
    await renderPalette()
    expect(Array.from(document.querySelectorAll<HTMLElement>('[data-command-group]'), (group) => group.dataset.commandGroup)).toEqual(['actions', 'destinations'])
    expect(screen.getByText('command.hints.navigate')).toBeInTheDocument()
    fireEvent.click(screen.getByText('command.logHabit'))
    fireEvent.click(await screen.findByText('Run'))
    expect(mockLogHabitMutate).toHaveBeenCalledWith({ habitId: 'h1', intent: 'log' }, { onSuccess: expect.any(Function) })
    fireEvent.click(screen.getByLabelText('common.back'))
    fireEvent.click(screen.getByText('command.skipHabit'))
    fireEvent.click(await screen.findByText('Run'))
    expect(mockSkipHabitMutate).toHaveBeenCalledWith({ habitId: 'h1' }, expect.any(Object))
    expect(document.querySelectorAll('[data-command-group] [data-asset="orbit-mascot"], [data-command-group] [data-orbit-state]')).toHaveLength(0)
    for (const orbit of document.querySelectorAll('[data-asset="orbit-mascot"]')) expect(orbit.closest('[data-scene-layer]')).not.toBeNull()
  })
})
