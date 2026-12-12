import { useState } from 'react'
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { runServerAction } from '@/lib/client-action'
import { setApiFetchTranslate } from '@/lib/api-fetch'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { HabitRow } from '@/components/habits/habit-row'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { apiKeySchema } from '@orbit/shared/types/api-key'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import { MoveParentOverlay } from '@/components/habits/habit-list/move-parent-overlay'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { NotificationDetailModal } from '@/components/navigation/notification-detail-modal'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { useUIStore } from '@/stores/ui-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { WidgetInfoOverlay } from '@/components/advanced/advanced-sections'

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string, values?: { name?: string }) =>
  key === 'profile.apiKeys.revokeNamedQuestion'
    ? en.profile.apiKeys.revokeNamedQuestion.replace('{name}', values?.name ?? '') : key }))

function NestedReloadSheets() {
  const [upperOpen, setUpperOpen] = useState(true)
  return <><UpdateAvailableBanner /><AppToastHost /><Sheet title="Lower sheet">
    {upperOpen ? <Sheet title="Upper sheet" onClose={() => setUpperOpen(false)}>
      <button type="button" onClick={() => { void runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action'))) }}>Save</button>
    </Sheet> : null}
  </Sheet></>
}

const namedKey = apiKeySchema.parse({
  id: 'long-key', name: 'Personal integration '.repeat(10).slice(0, 200), keyPrefix: 'orbit_sk_prefix',
  scopes: [], isReadOnly: false, expiresAtUtc: null, createdAtUtc: '2026-10-01T00:00:00Z',
  lastUsedAtUtc: null, isRevoked: false,
})
const keyActions = vi.hoisted(() => ({ revoke: vi.fn() }))
vi.mock('@/hooks/use-api-key-management', () => ({
  useApiKeyManagement: () => {
    const [revokingKeyId, setRevokingKeyId] = useState<string | null>(null)
    return {
      apiKeysQuery: { isLoading: false, error: null, refetch: vi.fn() }, apiKeys: [namedKey],
      canCreateKey: true, createGrantAvailable: true, createKeyError: null,
      clearCreateKeyError: vi.fn(), clearRevokeKeyError: vi.fn(), revokingKeyId, setRevokingKeyId,
      revokeKeyMutation: { mutate: keyActions.revoke, isPending: false }, handleCreateKey: vi.fn(),
    }
  },
}))

const habitMenuActionCases = [
  ['habits.actions.addSubHabit', 'onAddSubHabit'],
  ['habits.actions.moveUnder', 'onMoveParent'],
  ['habits.actions.skip', 'onSkip'],
  ['habits.actions.rescheduleAstra', 'onReschedule'],
  ['common.edit', 'onEdit'],
  ['habits.actions.duplicate', 'onDuplicate'],
  ['common.select', 'onEnterSelectMode'],
  ['habits.actions.openSubHabits', 'onDrillInto'],
  ['habits.actions.delete', 'onDelete'],
] as const

describe('Sheet', () => {
  afterEach(() => vi.restoreAllMocks())
  it('renders a fitting notification title as plain heading text without a tooltip or disclosure', () => {
    const title = '1 novo evento do calendário'
    render(<QueryClientProvider client={new QueryClient()}><NotificationDetailModal open
      notification={createMockNotification({ title })} onOpenChange={vi.fn()}
      onMarkAsRead={vi.fn()} onDelete={vi.fn()} /></QueryClientProvider>)
    const heading = screen.getByRole('heading', { name: title })
    expect(heading.querySelector('[title]')).toBeNull()
    expect(screen.queryByRole('button', { name: title })).toBeNull()
    expect(document.querySelector('.orbit-sheet-full-title')).toBeNull()
  })

  it('keeps focus inside the real move dialog without undoing the current-parent scroll', async () => {
    const top = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.currentParent === 'true' ? 640 : 0
    })
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(64)
    try {
      render(<MoveParentOverlay t={(key) => key} open isMoving={false} movingHabitTitle="Nested habit"
        movingHabitParentId="p9" selectedMoveParentId="p9" canSubmit={false}
        onClose={vi.fn()} onConfirm={vi.fn()} onSelectOption={vi.fn()}
        options={[{ id: null, label: 'Top level', emoji: null, depth: 0, childCount: 0, disabled: false, reason: null },
          ...Array.from({ length: 12 }, (_, index) => ({ id: `p${index}`, label: `Parent ${index}`, emoji: null,
            depth: 0, childCount: 0, disabled: index === 9, reason: index === 9 ? 'Already here' : null }))]} />)
      const dialog = await screen.findByRole('dialog', { name: 'habits.moveParent.title' })
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
      const scroll = dialog.querySelector<HTMLElement>('[data-slot="move-destinations-scroll"]')!
      expect(scroll.scrollTop).toBe(576)
      expect(screen.getByRole('radio', { name: /Parent 9/ })).not.toHaveFocus()
      expect(scroll.style.scrollBehavior).not.toBe('smooth')
    } finally { top.mockRestore(); height.mockRestore() }
  })

  it('opens the complete typed title with one press and preserves the underlying sheet', async () => {
    measureClampedPersonalText()
    const title = 'Ler um capítulo inteiro do livro de história antes de dormir e anotar as ideias para conversar com meus amigos amanhã cedo.'
    const onClose = vi.fn()
    render(<Sheet title={title} titleMode="typed" onClose={onClose}><input aria-label="Draft" defaultValue="Keep this" /></Sheet>)
    const trigger = screen.getByRole('button', { name: title })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.type(screen.getByRole('textbox', { name: 'Draft' }), ' edited')
    const body = screen.getByRole('dialog', { name: title }).querySelector<HTMLElement>('[data-slot="sheet-body"]')!
    body.scrollTop = 120
    await userEvent.click(trigger)
    expect(body.scrollTop).toBe(0)
    const dialog = screen.getByRole('dialog', { name: title })
    expect(dialog.querySelector('[data-slot="sheet-body"]')).toHaveTextContent(title)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(body.scrollTop).toBe(120)
    expect(trigger).toHaveFocus()
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('Keep this edited')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('keeps product titles as noninteractive headings', () => {
    render(<Sheet title="Options" />)
    expect(screen.getByRole('heading', { name: 'Options' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Options' })).toBeNull()
  })

  it('discloses a long personal API key name in the real revoke confirmation', async () => {
    measureClampedPersonalText()
    keyActions.revoke.mockClear()
    render(<QueryClientProvider client={new QueryClient()}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked /></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'profile.apiKeys.revokeNamed' }))
    const title = en.profile.apiKeys.revokeNamedQuestion.replace('{name}', namedKey.name)
    await waitForLazyContent()
    const dialog = await screen.findByRole('dialog', { name: title })
    const heading = screen.getByRole('button', { name: title })
    expect(heading).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(heading)
    expect(dialog.querySelector('[data-slot="sheet-body"]')).toHaveTextContent(title)
    expect(heading).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'orbitMcp.revoke' }))
    await waitFor(() => expect(keyActions.revoke).toHaveBeenCalledExactlyOnceWith(namedKey.id))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it.each(habitMenuActionCases)('keeps %s reachable in a long habit menu at compact width and 200% text', async (label, actionName) => {
    measureClampedPersonalText()
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const title = 'Read a chapter before bed '.repeat(8).slice(0, 200)
    expect(title).toHaveLength(200)
    const actions = { onAddSubHabit: vi.fn(), onMoveParent: vi.fn(), onSkip: vi.fn(),
      onReschedule: vi.fn(), onEdit: vi.fn(), onDuplicate: vi.fn(),
      onEnterSelectMode: vi.fn(), onDrillInto: vi.fn(), onDelete: vi.fn() }
    const labels = habitMenuActionCases.map(([actionLabel]) => actionLabel)
    const stylesheet = document.createElement('style')
    stylesheet.textContent = readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8')
    document.head.append(stylesheet)
    const { unmount } = render(<HabitRow habit={createMockHabit({ title, isOverdue: true })} state="overdue"
      hasSubHabits actions={actions} />)
    try {
      fireEvent.pointerDown(screen.getByRole('button', { name: 'habits.actions.more' }), { button: 0, ctrlKey: false })
      await waitForLazyContent()
      const dialog = await screen.findByRole('dialog', { name: title })
      dialog.style.width = '320px'
      dialog.style.fontSize = '200%'
      const heading = screen.getByRole('button', { name: title })
      const headingStyle = getComputedStyle(heading)
      expect(Number.parseFloat(headingStyle.minWidth)).toBe(0)
      expect(headingStyle.width).toBe('fit-content')
      expect(heading.firstElementChild).toHaveClass('line-clamp-2')
      const items = screen.getAllByRole('menuitem')
      expect(items).toHaveLength(labels.length)
      for (const [index, label] of labels.entries()) expect(items[index]).toHaveAccessibleName(label)
      expect(items.map((item) => item.textContent)).toEqual(labels)
      expect(items[3]!.querySelectorAll('[data-asset^="orbit-mascot"]')).toHaveLength(1)
      for (const item of items) {
        expect(item).toBeEnabled()
        expect(item.closest('[data-slot="sheet-body"]')).not.toBeNull()
        item.focus()
        expect(item).toHaveFocus()
      }
      await userEvent.click(heading)
      expect(dialog.querySelector('[data-slot="sheet-body"]')).toHaveTextContent(title)
      expect(heading).toHaveAttribute('aria-expanded', 'true')
      await userEvent.click(heading)
      expect(heading).toHaveAttribute('aria-expanded', 'false')
      fireEvent.click(screen.getByRole('menuitem', { name: label }))
      await waitFor(() => expect(actions[actionName]).toHaveBeenCalledOnce())
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    } finally {
      unmount()
      stylesheet.remove()
      vi.unstubAllGlobals()
    }
  })

  it('returns focus to its trigger after ordinary dismissal without a focus policy', async () => {
    const user = userEvent.setup()
    function Host() {
      const [open, setOpen] = useState(false)
      return <>
        <button type="button" onClick={() => setOpen(true)}>Open sheet</button>
        {open ? <Sheet title="Options" onClose={() => setOpen(false)}><button type="button">Action</button></Sheet> : null}
      </>
    }
    render(<Host />)
    const trigger = screen.getByRole('button', { name: 'Open sheet' })
    await user.click(trigger)
    const dialog = screen.getByRole('dialog')
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('leaves the short widget sheet bottom inset to the primitive', () => {
    render(<WidgetInfoOverlay open onOpenChange={vi.fn()} t={(key) => key} />)
    expect(screen.getByRole('dialog', { name: 'profile.widgetQuestion' })).toBeInTheDocument()
    const body = screen.getByRole('dialog').querySelector('[data-slot="sheet-body"]')!
    const caller = body.firstElementChild!
    expect(Number.parseFloat(getComputedStyle(caller).paddingBottom) || 0).toBe(0)
  })
  it('announces a stale action once inside the active dialog', async () => {
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    setApiFetchTranslate((key) => key)

    render(<><UpdateAvailableBanner /><AppToastHost /><Sheet title="Options"><button type="button" onClick={() => { void runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action'))) }}>Save</button></Sheet></>)
    const dialog = screen.getByRole('dialog')
    const region = dialog.querySelector('[data-update-live-region]')
    expect(region).toBeEmptyDOMElement()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
    expect(region).toHaveTextContent('errors.api.appUpdated')
    expect(screen.getAllByText('errors.api.appUpdated')).toHaveLength(1)
    expect(dialog).toContainElement(screen.getByRole('button', { name: 'errors.api.reload' }))
    expect(document.querySelectorAll('[data-update-banner]')).toHaveLength(1)
  })

  it('keeps one reload notice in the topmost sheet and restores the lower host on close', async () => {
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    setApiFetchTranslate((key) => key)
    render(<NestedReloadSheets />)
    await act(async () => {})
    const lower = screen.getByRole('dialog', { name: 'Lower sheet', hidden: true }).querySelector('[data-update-live-region]')
    const upper = screen.getByRole('dialog', { name: 'Upper sheet' }).querySelector('[data-update-live-region]')
    expect(lower).toBeEmptyDOMElement()
    expect(upper).toBeEmptyDOMElement()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
    expect(lower).toBeEmptyDOMElement()
    expect(upper).toHaveTextContent('errors.api.appUpdated')
    expect(document.querySelectorAll('[data-update-banner]')).toHaveLength(1)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Upper sheet' })).toBeNull())
    expect(lower).toHaveTextContent('errors.api.appUpdated')
    expect(document.querySelectorAll('[data-update-banner]')).toHaveLength(1)
  })

  it('holds an actionable toast outside every nested sheet', async () => {
    useUIStore.setState({ openOverlayIds: [] })
    useAppToastStore.setState({ currentToast: null, queue: [] })
    render(<><AppToastHost /><Sheet title="Lower sheet"><Sheet title="Upper sheet" /></Sheet></>)
    act(() => { useAppToastStore.getState().showQueued('Removed', 'Undo', vi.fn()) })
    await act(async () => { await vi.dynamicImportSettled() })
    expect(document.querySelector('[data-kind]')).toBeNull()
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('Removed')
  })
  it('uses an accessible title without showing a visible heading', () => {
    render(<Sheet open accessibleTitle="Reschedule with AI"><p>Plan</p></Sheet>)
    expect(screen.getByRole('dialog', { name: 'Reschedule with AI' })).toBeInTheDocument()
    expect(screen.getByText('Reschedule with AI')).toHaveClass('sr-only')
  })
  it('registers while open and releases its overlay slot on unmount', () => {
    useUIStore.setState({ openOverlayIds: [] })
    const { unmount } = render(<Sheet open title="Options" />)
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
    unmount()
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0)
  })
  it('keeps the body and fixed action row in separate slots', () => {
    render(
      <Sheet open title="Delete habit" actions={<button type="button">Delete</button>}>
        <p>Permanent action</p>
      </Sheet>,
    )

    expect(screen.getByText('Permanent action').closest('[data-slot="sheet-body"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Delete' }).closest('[data-slot="sheet-actions"]')).not.toBeNull()
  })

  describe('shared sheet spacing', () => {
    let browser: Browser
    let browserLaunch: BrowserLaunch
    const stylesheet = readFileSync(resolve(process.cwd(), '../../packages/shared/src/theme/spacing.css'), 'utf8')
      + readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8').replace(/^@import .*$/gm, '')
    registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
    afterAll(async () => { await closeChrome(browserLaunch) })

    it.each([1, 14])('separates footer actions from a %i-row body with space only', async (rowCount) => {
      render(
        <Sheet open title="Options" actions={<button type="button">Save</button>}>
          {Array.from({ length: rowCount }, (_, index) => <p key={index}>Row {index + 1}</p>)}
        </Sheet>,
      )
      const dialog = screen.getByRole('dialog')
      const body = dialog.querySelector('[data-slot="sheet-body"]')!
      const footer = screen.getByRole('button', { name: 'Save' }).closest<HTMLElement>('[data-slot="sheet-actions"]')!
      expect(body).not.toContainElement(footer)
      const page = await browser.newPage()
      try {
        await page.setContent(`<style>${stylesheet}</style>${dialog.outerHTML}`)
        expect(await page.locator('[data-slot="sheet-body"]').evaluate((element) => getComputedStyle(element).paddingBottom)).toBe('24px')
        const footerStyle = await page.locator('[data-slot="sheet-actions"]').evaluate((element) => {
          const style = getComputedStyle(element)
          return { top: style.paddingTop, border: Number.parseFloat(style.borderTopWidth) || 0, shadow: style.boxShadow }
        })
        expect(footerStyle).toEqual({ top: '16px', border: 0, shadow: 'none' })
      } finally { await page.close() }
    })

    it('keeps the space before the name Orbit in a label title', async () => {
      render(<Sheet open title="Como funciona o widget do Orbit?" />)
      const dialog = screen.getByRole('dialog', { name: 'Como funciona o widget do Orbit?' })
      const page = await browser.newPage()
      try {
        await page.setContent(`<style>${stylesheet}</style>${dialog.outerHTML}`)
        const measured = await page.locator('.orbit-sheet-title').evaluate((heading) => {
          const name = heading.querySelector('[translate="no"]')!
          const before = name.previousSibling!
          const range = document.createRange()
          range.setStart(before, before.textContent!.length - 2)
          range.setEnd(before, before.textContent!.length - 1)
          const lastLetter = range.getBoundingClientRect()
          range.selectNodeContents(name)
          const nameBox = range.getBoundingClientRect()
          range.selectNodeContents(name.nextSibling!)
          const mark = range.getBoundingClientRect()
          return { spaceBefore: nameBox.left - lastLetter.right, gapAfter: mark.left - nameBox.right, nameWidth: nameBox.width, sameLine: Math.abs(nameBox.top - lastLetter.top) <= 1 && Math.abs(mark.top - nameBox.top) <= 1 }
        })
        expect(measured.nameWidth).toBeGreaterThan(0)
        expect(measured.sameLine).toBe(true)
        expect(measured.spaceBefore).toBeGreaterThan(2)
        expect(Math.abs(measured.gapAfter)).toBeLessThanOrEqual(1)
      } finally { await page.close() }
    })

    it.each(['Como funciona o widget do Orbit?', 'How does the Orbit widget work?', 'Orbit: o que muda?'])('names the dialog with the exact sentence when a mark follows the name Orbit: %s', async (title) => {
      render(<Sheet open title={title} />)
      const dialog = screen.getByRole('dialog', { name: title })
      const page = await browser.newPage()
      try {
        await page.setContent(`<style>${stylesheet}</style>${dialog.outerHTML}`)
        expect(await page.getByRole('dialog', { name: title, exact: true }).count()).toBe(1)
        expect(await page.getByRole('heading', { name: title, exact: true }).count()).toBe(1)
        expect(await page.locator('.orbit-sheet-title [translate="no"]').evaluate((name) => getComputedStyle(name).display)).toBe('inline')
      } finally { await page.close() }
    })
  })

  it('finishes its exit before reporting close', async () => {
    const onClose = vi.fn()
    render(<Sheet open title="Options" onClose={onClose} />)

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('does not expose a dismiss control when no close handler exists', () => {
    render(<Sheet open title="Required action" />)
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'common.close' })).toBeNull()
  })

  it('closes on Escape from its focused content', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<Sheet open title="Options" onClose={onClose}><button type="button">Action</button></Sheet>)
    await user.click(screen.getByRole('button', { name: 'Action' }))
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('cancels a confirmation on Escape without confirming the action', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ConfirmSheet
        open
        title="Delete habit"
        message="Permanent action"
        confirmLabel="Delete"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    )
    screen.getByRole('button', { name: 'Delete' }).focus()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('starts a destructive confirmation on its safe cancel action', async () => {
    render(<ConfirmSheet open title="Delete habit" message="Permanent action" confirmLabel="Delete habit" destructive onCancel={vi.fn()} onConfirm={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.cancel' })).toHaveFocus())
  })
})

describe('Sheet close path', () => {
  function Host({
    onClose,
    exitAction,
  }: Readonly<{ onClose: () => void; exitAction?: () => void }>) {
    const { sheetRef, closeSheet } = useSheetHost()
    return (
      <Sheet ref={sheetRef} open title="Options" onClose={onClose}>
        <button type="button" onClick={() => closeSheet(exitAction)}>
          request-close
        </button>
      </Sheet>
    )
  }

  it('reports close only once the exit finishes', async () => {
    const onClose = vi.fn()
    render(<Host onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: 'request-close' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('runs a scheduled exit action in place of onClose', async () => {
    const onClose = vi.fn()
    const navigate = vi.fn()
    render(<Host onClose={onClose} exitAction={navigate} />)

    fireEvent.click(screen.getByRole('button', { name: 'request-close' }))
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
    expect(onClose).not.toHaveBeenCalled()
  })
})

function DirtyForm({ onOpenChange }: Readonly<{ onOpenChange: (open: boolean) => void }>) {
  const [title, setTitle] = useState('')
  const { sheetRef, closeSheet } = useSheetHost()
  const guard = useDismissGuard({ isDirty: title.length > 0, onDismiss: () => closeSheet(() => onOpenChange(false)) })
  return <>
    <Sheet ref={sheetRef} title="Create habit" onClose={guard.canDismiss ? () => onOpenChange(false) : undefined} onAttemptDismiss={guard.requestDismiss}>
      <input aria-label="Title" value={title} onChange={(event) => setTitle(event.target.value)} />
      <button type="button" onClick={guard.requestDismiss}>Cancel</button>
    </Sheet>
    <DiscardChangesSheet open={guard.showDiscardDialog} onKeepEditing={guard.cancelDismiss} onDiscard={guard.confirmDismiss} />
  </>
}

function DiscardHost({ onOpenChange }: Readonly<{ onOpenChange: (open: boolean) => void }>) {
  const [open, setOpen] = useState(true)
  return open ? <DirtyForm onOpenChange={(nextOpen) => { onOpenChange(nextOpen); setOpen(nextOpen) }} /> : <button type="button" onClick={() => setOpen(true)}>Reopen</button>
}

describe('dirty sheet dismissal', () => {
  it('routes the close control and Escape to the guard without closing', async () => {
    const user = userEvent.setup()
    const attempt = vi.fn()
    render(<Sheet title="Create habit" onAttemptDismiss={attempt}><button type="button">Field</button></Sheet>)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' }))
    expect(attempt).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Field' }))
    await user.keyboard('{Escape}')
    expect(attempt).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('routes a backdrop press to the guard without closing', async () => {
    const user = userEvent.setup()
    const attempt = vi.fn()
    render(<Sheet title="Create habit" onAttemptDismiss={attempt}><button type="button">Field</button></Sheet>)
    const viewport = document.querySelector('.orbit-sheet-viewport')
    expect(viewport).not.toBeNull()
    await user.click(viewport!)
    expect(attempt).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it.each(['Escape', 'Cancel'])('discards through %s, closes both sheets once and reopens empty', async (trigger) => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<DiscardHost onOpenChange={onOpenChange} />)
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Run Monday')
    if (trigger === 'Escape') await user.keyboard('{Escape}')
    else await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('dialog', { name: 'common.discardChangesTitle' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
    await waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0))
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
    await user.click(screen.getByRole('button', { name: 'Reopen' }))
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('')
  })

  it('keeps the title when editing continues and focuses the keep pill', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<DiscardHost onOpenChange={onOpenChange} />)
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Run Monday')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.keepEditing' })).toHaveFocus())
    expect(screen.getByRole('button', { name: 'common.discardChangesAction' })).toHaveAttribute('data-variant', 'destructive')
    await user.click(screen.getByRole('button', { name: 'common.keepEditing' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'common.discardChangesTitle' })).toBeNull())
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Run Monday')
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})
