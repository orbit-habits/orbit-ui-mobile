import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { FlowScreen } from '@/components/ui/flow-screen'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { useUIStore } from '@/stores/ui-store'

function Page() {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" onClick={() => setOpen(true)}>Add</button>
    {open ? <FlowScreen label="New" onDismiss={() => setOpen(false)}><input aria-label="Title" autoFocus /></FlowScreen> : null}
  </>
}

const WINDOWS = {
  flow: (close: () => void) => <FlowScreen label="New" onDismiss={close}><button type="button">Pick</button></FlowScreen>,
  moment: (close: () => void) => <MomentOverlay label="New" onClose={close}><button type="button">Pick</button></MomentOverlay>,
}

function MenuPage({ kind }: Readonly<{ kind: keyof typeof WINDOWS }>) {
  const [stage, setStage] = useState<'menu' | 'flow' | 'closed'>('menu')
  return <>
    <button type="button" aria-controls={stage === 'menu' ? 'menu-1' : undefined}>More</button>
    {stage === 'menu' ? <div role="menu" id="menu-1"><button type="button" role="menuitem" onClick={() => setStage('flow')}>Move</button></div> : null}
    {stage === 'flow' ? WINDOWS[kind](() => setStage('closed')) : null}
  </>
}

describe('the window of a flow', () => {
  it('gives the focus back to the control that opened it, also when its field took the focus at once', async () => {
    const user = userEvent.setup()
    render(<Page />)
    screen.getByRole('button', { name: 'Add' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => { expect(screen.getByLabelText('Title')).toHaveFocus() })
    await user.keyboard('{Escape}')
    await waitFor(() => { expect(screen.queryByLabelText('Title')).toBeNull() })
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus() })
  })

  it.each(['flow', 'moment'] as const)('gives the focus back to the button of the menu whose entry opened the %s', async (kind) => {
    const user = userEvent.setup()
    render(<MenuPage kind={kind} />)
    screen.getByRole('menuitem', { name: 'Move' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => { expect(screen.getByRole('dialog', { name: 'New' })).toBeVisible() })
    await user.keyboard('{Escape}')
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    await waitFor(() => { expect(screen.getByRole('button', { name: 'More' })).toHaveFocus() })
  })

  it('takes the first control that a person can reach, and reads the style of none of the other controls for it', async () => {
    const read = new Set<Element>()
    const style = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => { read.add(element); return style(element, pseudo) })
    render(<FlowScreen label="New" onDismiss={() => undefined}>
      <button type="button" disabled>Off</button><div hidden><button type="button">Away</button></div><span tabIndex={-1}>Title</span>
      {Array.from({ length: 30 }, (_, index) => <button key={index} type="button">{`Pick ${index}`}</button>)}
    </FlowScreen>)
    await waitFor(() => { expect(document.activeElement).toHaveTextContent('Pick 0') })
    expect([...read].filter((element) => element.textContent.startsWith('Pick') && element !== document.activeElement)).toHaveLength(0)
    vi.restoreAllMocks()
  })

  it('takes the focus into a moment at once, and asks for no scroll that would lay the page out', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    render(<MomentOverlay label="New" onClose={() => undefined}><button type="button">Pick</button></MomentOverlay>)
    expect(screen.getByRole('button', { name: 'Pick' })).toHaveFocus()
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    focus.mockRestore()
  })

  it.each(['overlay', 'route'] as const)('keeps the automatic invitations away while the %s is open', (presentation) => {
    const { unmount } = render(<FlowScreen label="Help" presentation={presentation} onDismiss={() => undefined}><button type="button">Pick</button></FlowScreen>)
    expect(useUIStore.getState().tryReservePromptOverlay('invitation')).toBe(false)
    unmount()
    expect(useUIStore.getState().tryReservePromptOverlay('invitation')).toBe(true)
    useUIStore.getState().unregisterOpenOverlay('invitation')
  })
})
