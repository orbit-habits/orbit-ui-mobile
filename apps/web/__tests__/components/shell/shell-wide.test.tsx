import { useState, useLayoutEffect, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Composer } from '@/components/shell/composer'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { useAppToastStore } from '@/stores/app-toast-store'
import { Toast } from '@/components/ui/toast'
import en from '@orbit/shared/i18n/en.json'

const media = vi.hoisted(() => ({ width: 1023 }))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/components/ui/pill-button', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/components/ui/pill-button')>(),
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
}))

import { ShellWide } from '@/components/shell/shell-wide'

const items = [
  { id: 'hoje', href: '/', label: 'Hoje', icon: 'hoje' },
  { id: 'calendario', href: '/calendar', label: 'Calendário', icon: 'calendario' },
  { id: 'progresso', href: '/progress', label: 'Progresso', icon: 'progresso' },
  { id: 'perfil', href: '/profile', label: 'Perfil', icon: 'perfil' },
]

function BlurFocusedElement() {
  useLayoutEffect(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [])
  return null
}

describe('ShellWide', () => {
  beforeEach(() => {
    media.width = 1023
    useAppToastStore.setState({ currentToast: null, queue: [] })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: media.width >= Number(query.match(/min-width: (\d+)px/)?.[1]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  it('hosts the pill below the header outside the scroller and suppresses it during conversation', () => {
    const shell = (conversation?: ReactNode) => <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} items={items} activeId="hoje" navLabel="Main navigation"
      tabBar={<nav>Tabs</nav>}
      scrollToTop={<button type="button">Top</button>}
      conversation={conversation} conversationLabel="Conversation"><h1>Today</h1></ShellWide>
    const { container, rerender } = render(shell())
    const slot = container.querySelector<HTMLElement>('[data-shell-scroll-to-top]')!
    const scroller = container.querySelector<HTMLElement>('[data-shell-scroller]')!
    expect(slot.parentElement).toBe(scroller.parentElement)
    expect(scroller).not.toContainElement(slot)
    expect(container.querySelector<HTMLElement>('[data-shell-bottom]')).not.toContainElement(slot)
    rerender(shell(<button type="button">Reply</button>))
    expect(container.querySelector<HTMLElement>('[data-shell-scroll-to-top]')).toBeNull()
  })

  it('keeps resting Hoje without a pinned dock and retains the selection tray', () => {
    media.width = 1352
    const props = { items, activeId: 'hoje', navLabel: 'Navigation', conversationEntryRow: { label: 'Orbit', onOpen: vi.fn() } }
    const view = render(<ShellWide {...props} />)
    expect(screen.queryByLabelText('Draft')).not.toBeInTheDocument()
    expect(view.container.querySelector('[data-shell-pinned-slot]')).toBeNull()
    view.rerender(<ShellWide {...props} composer={<button type="button">Selection</button>} />)
    expect(view.container.querySelector('[data-shell-pinned-slot]')).toContainElement(screen.getByRole('button', { name: 'Selection' }))
    view.rerender(<ShellWide {...props} />)
    expect(view.container.querySelector('[data-shell-pinned-slot]')).toBeNull()
    expect(screen.queryByLabelText('Draft')).not.toBeInTheDocument()
    view.rerender(<ShellWide {...props} activeId="calendario" />)
    expect(view.container.querySelector('[data-shell-pinned-slot]')).toBeNull()
  })

  it('centres pinned controls within the shell column', () => {
    media.width = 900
    const { container } = render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} items={items} activeId="hoje" navLabel="Main navigation" notice={<div>Notice</div>} composer={<div>Composer</div>} tabBar={<nav>Tabs</nav>} />,
    )
    const bottom = container.querySelector<HTMLElement>('[data-shell-bottom]')
    const pinnedSlot = container.querySelector('[data-shell-pinned-slot]')
    const column = pinnedSlot?.closest<HTMLElement>('[data-shell-bottom] > div') ?? null
    expect(column).not.toHaveStyle({ maxWidth: '740px' })
    expect(column).toContainElement(container.querySelector('[data-shell-notice]'))
    expect(bottom).toContainElement(column)
    expect(bottom).not.toHaveClass('max-w-[740px]')
    expect(bottom).toHaveClass('pb-[var(--safe-bottom)]')
    for (const content of container.querySelectorAll('[data-shell-notice-content], [data-shell-pinned-content]')) expect(content).toHaveClass('max-w-[740px]')
  })

  it.each([412, 480, 840, 1100, 1352])('preserves composer focus, its clear action and expanded menu across notice changes at %ipx', async (width) => {
    media.width = width
    const onChangeValue = vi.fn()
    const onSend = vi.fn()
    function DraftComposer() {
      const [draft, setDraft] = useState('Keep this draft')
      return <Composer state="idle" value={draft} onChangeValue={value => { onChangeValue(value); setDraft(value) }} onSend={onSend} suggestions={[]}
        words={{ placeholder: 'Ask Orbit', send: 'Send', paste: 'Paste', nothingToPaste: 'Nothing to paste', clear: 'Clear message', actions: 'Attach', suggestionsLabel: 'Suggestions' }}
        onAttachFile={vi.fn()} attachWords={{ file: 'Document', image: 'Photo', trayLabel: 'Attachments', remove: name => `Remove ${name}` }} />
    }
    const composer = <DraftComposer />
    const shell = (notice?: ReactNode) => <ShellWide notice={notice} conversationEntryRow={{ label: 'Orbit', onOpen: vi.fn() }} items={items} activeId="hoje" navLabel="Main navigation"
      composer={composer} tabBar={<nav>Tabs</nav>} />
    const { rerender } = render(shell())
    const input = screen.getByRole('textbox')
    act(() => input.focus())
    for (const notice of [undefined, <></>, <div key="tall" style={{ height: 160 }}>Saved</div>, undefined]) {
      rerender(shell(notice))
      expect(screen.getByRole('textbox')).toBe(input)
      expect(input).toHaveValue('Keep this draft')
      expect(input).toHaveFocus()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }))
    await waitForLazyContent()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Clear message' }))
    expect(onChangeValue).toHaveBeenCalledExactlyOnceWith('')
    expect(input).toHaveValue('')
    expect(input).toHaveFocus()
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'Keep this draft' } })
    const trigger = screen.getByRole('button', { name: 'Attach' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    await waitForLazyContent()
    const menu = await screen.findByRole('menu', { name: 'Attach' })
    const item = within(menu).getByRole('menuitem', { name: 'Document' })
    act(() => item.focus())
    expect(item).toHaveFocus()
    for (const notice of [undefined, <></>, <div key="tall" style={{ height: 160 }}>Saved</div>, undefined]) {
      rerender(shell(notice))
      expect(screen.getByRole('textbox', { hidden: true })).toBe(input)
      expect(screen.getByRole('menu', { name: 'Attach' })).toBe(menu)
      expect(input.closest('[data-composer-root]')).toContainElement(trigger)
      expect(trigger).toHaveAttribute('aria-expanded', 'true')
      expect(item).toHaveFocus()
    }
  })

  it('keeps the wide pinned slot inside the existing content column', () => {
    media.width = 1440
    const { container } = render(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} items={items} activeId="hoje" navLabel="Main navigation" composer={<div>Composer</div>} />)
    const column = container.querySelector('[data-shell-scroller]')?.closest('[data-shell-column]')
    expect(column).toContainElement(container.querySelector('[data-shell-pinned-slot]'))
    expect(container.querySelector('[data-shell-page-content]')).toHaveClass('max-w-[740px]', 'has-[[data-screen]]:max-w-none')
    expect(container.querySelector('[data-shell-pinned-content]')).toHaveClass('max-w-[740px]')
  })

  it('owns the navigation, notice, and pinned composer', () => {
    const { container } = render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
        items={items}
        activeId="hoje"
        navLabel="Main navigation"
        notice={<div>Notice</div>}
        composer={<div>Composer</div>}
      >
        <h1>Today</h1>
      </ShellWide>,
    )

    expect(within(container.querySelector<HTMLElement>('[data-shell-sidebar]')!).getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
    expect(container.querySelector('[data-shell-notice]')).toHaveTextContent('Notice')
    expect(container.querySelector('[data-shell-pinned-slot]')).toHaveTextContent('Composer')
    expect(screen.getAllByRole('heading')).toHaveLength(1)
  })

  it('selects sidebar destinations and exposes the active one', () => {
    const onSelect = vi.fn()
    render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
        items={items}
        activeId="calendario"
        navLabel="Main navigation"
        onSelect={onSelect}
      />,
    )

    const calendar = screen.getByRole('link', { name: 'Calendário' })
    expect(calendar).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/', '/calendar', '/progress', '/profile'])
    calendar.click()
    expect(onSelect).toHaveBeenCalledWith('calendario')
  })

  it('names the search entry with its shortcut and writes the full create action in the sidebar', () => {
    const onPalette = vi.fn()
    render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
        items={items}
        activeId="hoje"
        navLabel="Navegação principal"
        onPalette={onPalette}
        paletteLabel="Buscar"
        paletteHint="Ctrl K"
        onCreate={() => {}}
        createLabel="Criar hábito"
      />,
    )

    const search = screen.getByRole('button', { name: 'Buscar, Ctrl K' })
    expect(search).toHaveAttribute('title', 'Buscar, Ctrl K')
    fireEvent.click(search)
    expect(onPalette).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Criar hábito' })).toHaveTextContent('Criar hábito')
  })

  it('draws only the current destination as current, and none while the conversation covers it', () => {
    media.width = 1352
    const props = { conversationEntryRow: { label: 'Orbit', onOpen: () => {} }, items, activeId: 'calendario', navLabel: 'Main navigation', conversation: <button type="button">Close</button>, conversationLabel: 'Orbit conversation' }
    const view = render(<ShellWide {...props} conversationOpen={false} />)
    const marked = () => screen.getAllByRole('link').filter(link => link.classList.contains('k-on')).map(link => link.textContent)
    expect(marked()).toEqual(['Calendário'])
    for (const link of screen.getAllByRole('link')) expect(link.querySelector('svg')).toHaveAttribute('stroke', 'currentColor')
    view.rerender(<ShellWide {...props} conversationOpen />)
    expect(marked()).toEqual([])
    expect(screen.getByRole('link', { name: 'Calendário' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the full account name and email in one menu button', () => {
    render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
        items={items}
        activeId="hoje"
        navLabel="Main navigation"
        account="Ada Lovelace"
        accountEmail="ada@example.com"
      />,
    )

    const account = screen.getByRole('button', { name: 'Ada Lovelace, ada@example.com' })
    expect(account).not.toHaveAttribute('href')
    expect(account).toHaveAttribute('aria-haspopup', 'menu')
    expect(within(account).getByText('ada@example.com')).toBeInTheDocument()
    expect(account.querySelector('[data-shell-account-name]')).toHaveTextContent('Ada Lovelace')
    expect(within(account).queryByRole('button')).not.toBeInTheDocument()
    expect(account.nextElementSibling).toBeNull()
  })

  it.each([false, true])('keeps the moon the only accent of the conversation row with the conversation open=%s', (open) => {
    media.width = 1352
    render(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} items={items} activeId="hoje" navLabel="Main navigation" conversation={<div />} conversationLabel="Orbit conversation" conversationOpen={open} />)
    const row = screen.getAllByRole('button', { name: 'Orbit', hidden: true }).find((button) => button.hasAttribute('data-shell-conversation-entry'))!
    expect(row).toHaveAttribute('aria-expanded', String(open))
    const face = row.querySelector('svg')!
    expect([...face.querySelectorAll('[fill="var(--primary)"]')].map((part) => part.getAttribute('data-part'))).toEqual(['moon'])
  })

  it('reserves the account row while its profile loads', () => {
    const props = { items, activeId: 'hoje', navLabel: 'Main navigation', onCreate: vi.fn(), createLabel: 'Create' }
    const { container, rerender } = render(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} />)
    const create = screen.getByRole('button', { name: 'Create' })
    const placeholder = container.querySelector('[data-shell-account]')
    expect(placeholder).toHaveAttribute('data-loading', 'true')
    expect(placeholder).toHaveClass('min-h-[var(--touch-min)]')
    expect(create.compareDocumentPosition(placeholder!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    rerender(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} account="Ada Lovelace" />)
    const account = screen.getByRole('button', { name: 'Ada Lovelace' })
    expect(account).toHaveClass('min-h-[var(--touch-min)]')
    expect(create.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('uses a modal conversation overlay below the side-panel breakpoint', () => {
    const { container } = render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
        items={items}
        activeId="hoje"
        navLabel="Main navigation"
        conversation={<div>Conversation</div>}
        conversationLabel="Orbit conversation"
      >
        <h1>Today</h1>
      </ShellWide>,
    )

    expect(screen.getByRole('dialog', { name: 'Orbit conversation' })).toHaveAttribute(
      'data-shell-conversation',
      'overlay',
    )
    expect(container.querySelector('[data-shell-background]')).toHaveAttribute('inert')
    expect(container.querySelector('[data-shell-background]')).toHaveAttribute('aria-hidden', 'true')
  })

  it('keeps a queued action in the compact conversation dialog', async () => {
    const reload = vi.fn()
    const { container } = render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
        items={items}
        activeId="hoje"
        navLabel="Main navigation"
        notice={<span>Background notice</span>}
        conversation={<div data-shell-notice=""><AppToastHost /></div>}
        conversationLabel="Orbit conversation"
        conversationOpen
      >
        <h1>Today</h1>
      </ShellWide>,
    )

    act(() => { useAppToastStore.getState().showQueued('App updated', 'Reload', reload) })
    await screen.findByText('App updated')
    const dialog = screen.getByRole('dialog', { name: 'Orbit conversation' })
    expect(within(dialog).getByRole('group', { name: 'App updated' })).toHaveTextContent('App updated')
    expect(container.querySelector('[data-shell-background]')).toHaveAttribute('inert')
    expect(container.querySelector('[data-shell-background]')).not.toHaveTextContent('App updated')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('keeps the sidebar while replacing the destination with the full column conversation', () => {
    media.width = 1024
    const { container } = render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
        items={items}
        activeId="hoje"
        navLabel="Main navigation"
        conversation={<div>Conversation</div>}
        conversationLabel="Orbit conversation"
      >
        <h1>Today</h1>
      </ShellWide>,
    )

    expect(container.querySelector('[data-shell-conversation="panel"]')).toBeNull()
    const conversation = screen.getByRole('dialog', { name: 'Orbit conversation' })
    expect(within(conversation).getByRole('main')).toBeVisible()
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(conversation.closest('[data-shell-column]')).toBeInTheDocument()
    expect(container.querySelector('[data-shell-background]')).toHaveAttribute('inert')
    expect(container.querySelector('[data-shell-sidebar]')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Today' })).toBeNull()
    expect(container.querySelector('[data-shell-destination]')).toHaveAttribute('inert')
    expect(container.querySelector('[data-shell-scroller]')).not.toBeVisible()
  })

  it('moves focus into the Support conversation panel and returns it on close', () => {
    media.width = 1024
    const props = {
      items,
      activeId: 'perfil',
      navLabel: 'Main navigation',
      conversation: <><BlurFocusedElement /><button type="button">Close conversation</button></>,
      conversationLabel: 'Orbit conversation',
    }
    const { rerender } = render(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} conversationOpen={false}>
        <button type="button">Support</button>
      </ShellWide>,
    )
    const support = screen.getByRole('button', { name: 'Support' })
    fireEvent.click(support)

    rerender(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} conversationOpen>
        <button type="button">Support</button>
      </ShellWide>,
    )
    expect(screen.getByRole('button', { name: 'Close conversation' })).toHaveFocus()

    rerender(
      <ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} conversationOpen={false}>
        <button type="button">Support</button>
      </ShellWide>,
    )
    expect(support).toHaveFocus()
  })

  it.each([true, false])('returns conversation focus to the composer trigger with side panel=%s', (sidePanel) => {
    media.width = sidePanel ? 1024 : 1023
    const props = {
      items,
      activeId: 'hoje',
      navLabel: 'Main navigation',
      composer: <button type="button">Open conversation</button>,
      conversation: <><BlurFocusedElement /><button type="button">Close conversation</button></>,
      conversationLabel: 'Orbit conversation',
    }
    const { rerender } = render(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} conversationOpen={false} />)
    screen.getByRole('button', { name: 'Open conversation' }).focus()

    rerender(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} conversationOpen />)
    expect(screen.getByRole('button', { name: 'Close conversation' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Open conversation' })).not.toBeInTheDocument()

    rerender(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} conversationOpen={false} />)
    expect(screen.getByRole('button', { name: 'Open conversation' })).toHaveFocus()
  })

  it.each([true, false])('returns focus to the current destination after its composer disappears with side panel=%s', (sidePanel) => {
    media.width = sidePanel ? 1024 : 1023
    const props = {
      items,
      navLabel: 'Main navigation',
      conversation: <button type="button">Close conversation</button>,
      conversationLabel: 'Orbit conversation',
    }
    const { rerender } = render(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} activeId="hoje" conversationOpen={false}
      composer={<button type="button">Open conversation</button>}><h1>Today</h1></ShellWide>)
    screen.getByRole('button', { name: 'Open conversation' }).focus()
    rerender(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} activeId="hoje" conversationOpen
      composer={<button type="button">Open conversation</button>}><h1>Today</h1></ShellWide>)
    expect(screen.getByRole('button', { name: 'Close conversation' })).toHaveFocus()
    rerender(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} activeId="calendario" conversationOpen><h1>Calendar</h1></ShellWide>)
    expect(screen.getByRole('button', { name: 'Close conversation' })).toHaveFocus()
    rerender(<ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} {...props} activeId="calendario" conversationOpen={false}><h1>Calendar</h1></ShellWide>)
    expect(screen.getByRole('heading', { name: 'Calendar' })).toHaveFocus()
  })

  it.each([true, false])('skips a retained hidden heading when conversation focus returns with side panel=%s', (sidePanel) => {
    media.width = sidePanel ? 1024 : 1023
    const props = {
      items,
      navLabel: 'Main navigation',
      conversation: <button type="button">Close conversation</button>,
      conversationLabel: 'Orbit conversation',
      conversationEntryRow: { label: 'Orbit', onOpen: () => {} },
      activeId: 'calendario',
    }
    const { rerender } = render(<ShellWide {...props} conversationOpen={false}
      composer={<button type="button">Open conversation</button>}><><div hidden><h1>Previous</h1></div><div><h1>Calendar</h1></div></></ShellWide>)
    screen.getByRole('button', { name: 'Open conversation' }).focus()
    rerender(<ShellWide {...props} conversationOpen><><div hidden><h1>Previous</h1></div><div><h1>Calendar</h1></div></></ShellWide>)
    expect(screen.getByRole('button', { name: 'Close conversation' })).toHaveFocus()
    rerender(<ShellWide {...props} conversationOpen={false}><><div hidden><h1>Previous</h1></div><div><h1>Calendar</h1></div></></ShellWide>)
    expect(screen.getByRole('heading', { name: 'Calendar' })).toHaveFocus()
  })

  it('omits navigation and uses the action slot in flow mode', () => {
    const { container } = render(
      <ShellWide nav={false} action={<button type="button">Continue</button>}>
        <h1>Upgrade</h1>
      </ShellWide>,
    )

    expect(container.querySelector('[data-shell-sidebar]')).not.toBeInTheDocument()
    expect(container.querySelector('[data-shell-pinned-slot]')).toHaveTextContent('Continue')
  })

})

it.each([1100, 1352, 1440])('opens from the first sidebar row at %ipx and restores its focus', (width) => {
  media.width = width
  function App() {
    const [open, setOpen] = useState(false)
    return <ShellWide items={items} activeId="hoje" navLabel="Navigation" onSelect={() => setOpen(false)}
      conversationEntryRow={{ label: 'Orbit', onOpen: () => setOpen(true) }} conversationOpen={open} conversationLabel="Orbit"
      conversation={<><textarea data-composer-input="" aria-label="Message" /><button onClick={() => setOpen(false)}>Close</button></>}>
      <h1>Today</h1>
    </ShellWide>
  }
  const { container } = render(<App />)
  const row = screen.getByRole('button', { name: 'Orbit' })
  expect(row.parentElement?.firstElementChild).toBe(row)
  expect(row).toHaveAttribute('aria-expanded', 'false')
  expect(row).toHaveTextContent(/^Orbit$/)
  expect(row.querySelector('[data-asset="orbit-mascot"]')).toHaveAttribute('aria-hidden', 'true')
  fireEvent.click(row)
  expect(row).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus()
  expect(screen.getByRole('link', { name: 'Hoje' })).toHaveAttribute('aria-current', 'page')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(row).toHaveFocus()
  expect(container.querySelector('[data-shell-scroller]')).toBeVisible()
  fireEvent.click(row)
  fireEvent.click(screen.getByRole('link', { name: 'Calendário' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('retains the conversation node, draft and destination scroll across the wide boundary', () => {
  media.width = 1352
  const props = { items, activeId: 'hoje', navLabel: 'Navigation', conversationEntryRow: { label: 'Orbit', onOpen: vi.fn() },
    conversation: <textarea data-composer-input="" aria-label="Message" defaultValue="Retained draft" />, conversationLabel: 'Orbit' }
  const view = render(<ShellWide {...props} conversationOpen={false}><h1>Today</h1></ShellWide>)
  const scroller = view.container.querySelector<HTMLElement>('[data-shell-scroller]')!
  scroller.scrollTop = 240
  view.rerender(<ShellWide {...props} conversationOpen><h1>Today</h1></ShellWide>)
  const input = screen.getByRole('textbox', { name: 'Message' })
  media.width = 840
  view.rerender(<ShellWide {...props} conversationOpen><h1>Today</h1></ShellWide>)
  expect(screen.getByRole('textbox', { name: 'Message' })).toBe(input)
  expect(input).toHaveValue('Retained draft')
  media.width = 1352
  view.rerender(<ShellWide {...props} conversationOpen><h1>Today</h1></ShellWide>)
  expect(screen.getByRole('textbox', { name: 'Message' })).toBe(input)
  view.rerender(<ShellWide {...props} conversationOpen={false}><h1>Today</h1></ShellWide>)
  expect(view.container.querySelector('[data-shell-scroller]')).toBe(scroller)
  expect(scroller.scrollTop).toBe(240)
  expect(screen.getByRole('heading', { name: 'Today' })).toHaveFocus()
})

it('keeps the Orbit layer open when a destination opens in another browsing context', () => {
  media.width = 1352
  const onSelect = vi.fn()
  const onSidebarNavigate = vi.fn()
  const onCreate = vi.fn()
  render(<ShellWide items={items} activeId="hoje" navLabel="Navigation" onSelect={onSelect}
    onCreate={onCreate} createLabel="Create"
    conversationEntryRow={{ label: 'Orbit', onOpen: vi.fn() }} onSidebarNavigate={onSidebarNavigate}
    conversationOpen conversationLabel="Orbit" conversation={<button type="button">Close</button>} />)
  const calendar = screen.getByRole('link', { name: 'Calendário' })
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
    expect(fireEvent.click(calendar, modifiers)).toBe(true)
  }
  expect(onSelect).not.toHaveBeenCalled()
  expect(onSidebarNavigate).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog', { name: 'Orbit' })).toBeInTheDocument()
  expect(fireEvent.click(calendar)).toBe(false)
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('calendario')
  expect(onSidebarNavigate).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Create' }), { ctrlKey: true })
  expect(onCreate).toHaveBeenCalledOnce()
  expect(onSidebarNavigate).toHaveBeenCalledTimes(2)
})
