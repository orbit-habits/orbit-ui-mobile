import { useState } from 'react'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { settlesInOneTask, waitForLazyContent } from '@/__tests__/support/lazy-content'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/hooks/use-habit-queries', () => ({
  useSearchHabits: () => {
    const habit = createMockHabit({ id: 'running', title: 'Run' })
    return {
      data: { topLevelHabits: [habit], habitsById: new Map([[habit.id, habit]]), childrenByParent: new Map() },
      isPending: false,
      isSuccess: true,
    }
  },
}))
vi.mock('@/hooks/use-habits', () => ({
  useLogHabit: () => ({ mutate: vi.fn() }),
  useSkipHabit: () => ({ mutate: vi.fn() }),
}))

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn() }),
  useSkipHabit: () => ({ mutate: vi.fn() }) }
})

await Promise.all([import('@/components/command/command-palette'), import('@/components/ui/sheet')])

let releaseMenu = () => {}

beforeEach(() => vi.resetModules())
afterEach(async () => {
  cleanup()
  releaseMenu()
  await vi.dynamicImportSettled()
})

async function openSheetOverPendingPalette() {
  let markMenuReady = () => {}
  const pendingMenu = new Promise<void>((resolve) => { releaseMenu = resolve })
  const menuReady = new Promise<void>((resolve) => { markMenuReady = resolve })
  const menuImportStarted = vi.fn()
  vi.doMock('@/components/command/command-menu', async (importOriginal) => {
    menuImportStarted()
    const commandMenu = await importOriginal<typeof import('@/components/command/command-menu')>()
    await pendingMenu
    markMenuReady()
    return commandMenu
  })
  const { CommandPalette, CommandPaletteBackground } = await import('@/components/command/command-palette')
  const { Sheet } = await import('@/components/ui/sheet')
  const { AppToastHost } = await import('@/components/ui/app-toast-host')
  const { useShellStore } = await import('@/stores/shell-store')
  const { useUIStore } = await import('@/stores/ui-store')
  const { useAppToastStore } = await import('@/stores/app-toast-store')
  const user = userEvent.setup()
  function Harness() {
    const [sheetOpen, setSheetOpen] = useState(false)
    return <CommandPaletteBackground>
      <div data-shell-notice-content=""><AppToastHost /></div>
      <button type="button" onClick={() => useShellStore.getState().setPaletteOpen(true)}>Search</button>
      <button type="button" onClick={() => setSheetOpen(true)}>Open sheet</button>
      <CommandPalette navItems={[]} onCreateHabit={vi.fn()} />
      {sheetOpen && <Sheet title="Options" onClose={() => setSheetOpen(false)}>
        <input aria-label="Sheet field" />
      </Sheet>}
    </CommandPaletteBackground>
  }
  render(<Harness />)
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() => expect(menuImportStarted).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Open sheet' }))
  const sheet = await screen.findByRole('dialog', { name: 'Options' })
  await waitFor(() => expect(sheet).toContainElement(document.activeElement as HTMLElement))
  await user.click(within(sheet).getByRole('textbox', { name: 'Sheet field' }))
  act(() => { useAppToastStore.getState().showQueued('Still here', 'Undo', vi.fn()) })
  await act(async () => { await import('@/components/ui/toast') })
  expect(document.querySelector('[data-kind]')).toBeNull()
  expect(useAppToastStore.getState().currentToast?.toast.message).toBe('Still here')
  return {
    user, sheet, useShellStore, useUIStore, useAppToastStore,
    release: () => { releaseMenu(); return waitForLazyContent(menuReady) },
  }
}

it('keeps focus in the newer Sheet and holds its notice when the pending menu import resolves', async () => {
  const { sheet, release, useShellStore, useUIStore, useAppToastStore } = await openSheetOverPendingPalette()
  await release()
  expect(await settlesInOneTask(import('@/components/command/command-palette-dialog'))).toBe(true)
  await waitFor(() => expect(within(sheet).getByRole('textbox')).toHaveFocus())
  expect(document.querySelector('[data-kind]')).toBeNull()
  expect(useAppToastStore.getState().currentToast?.toast.message).toBe('Still here')
  expect(useShellStore.getState().paletteOpen).toBe(false)
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
})

it('dismisses the newer Sheet with Escape while the superseded palette stays closed', async () => {
  const { user, release, useShellStore, useUIStore } = await openSheetOverPendingPalette()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Options' })).not.toBeInTheDocument())
  expect(useShellStore.getState().paletteOpen).toBe(false)
  expect(useUIStore.getState().openOverlayIds).toEqual([])
  await waitFor(() => expect(document.querySelector('[data-shell-notice-content] [data-kind]')).toHaveTextContent('Still here'))
  await release()
  expect(await settlesInOneTask(import('@/components/command/command-palette-dialog'))).toBe(true)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open sheet' })).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await waitForLazyContent()
  const input = await screen.findByRole('combobox', { name: 'command.placeholder' })
  await waitFor(() => expect(input).toHaveFocus())
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
