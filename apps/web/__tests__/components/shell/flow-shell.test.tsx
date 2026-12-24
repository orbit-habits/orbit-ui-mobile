import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { act } from '@testing-library/react'
import { useAppToastStore } from '@/stores/app-toast-store'
import {
  useShellScroller,
  useShellScrollerRegistration,
} from '@/components/shell/shell-scroller-context'

const mocks = vi.hoisted(() => ({ wide: false }))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => mocks.wide }))
vi.mock('@/components/shell/shell-wide', () => ({
  ShellWide: ({ children, nav }: { children: ReactNode; nav: false }) => <div data-testid="wide-flow" data-nav={String(nav)}>{children}</div>,
}))

import { FlowShell } from '@/components/shell/flow-shell'

function ScrollerConsumer() {
  const scroller = useShellScroller()
  return <output>{scroller?.dataset.testid ?? 'none'}</output>
}

function RegisteredFullFlow() {
  const registerScroller = useShellScrollerRegistration()
  return (
    <>
      <div ref={registerScroller} data-testid="full-flow-scroller" />
      <ScrollerConsumer />
    </>
  )
}

describe('FlowShell', () => {
  beforeEach(() => {
    mocks.wide = false
    useAppToastStore.setState({ currentToast: null, queue: [] })
  })

  it.each([false, true])('shows a document with no navigation and one heading at wide=%s', (wide) => {
    mocks.wide = wide
    render(<FlowShell mode="document"><h1>Terms</h1></FlowShell>)

    expect(screen.getByTestId('wide-flow')).toHaveAttribute('data-nav', 'false')
    expect(screen.getAllByRole('heading')).toHaveLength(1)
  })

  it('shows feedback over a document', async () => {
    const { container } = render(<FlowShell mode="document">Content</FlowShell>)
    act(() => { useAppToastStore.getState().showError('Try again') })
    await act(async () => { await vi.dynamicImportSettled() })
    expect(container.querySelector('[data-toast-page-host] [data-kind="neutral"]')).toBeInTheDocument()
  })

  it('gives a full-width definite-height flow instead of the card', () => {
    render(<FlowShell mode="full"><section>Conversation</section></FlowShell>)

    expect(screen.getByText('Conversation').closest('[data-shell="flow"]')).toHaveAttribute('data-flow-mode', 'full')
    expect(screen.queryByTestId('wide-flow')).not.toBeInTheDocument()
  })

  it('owns the one main landmark of the full flow, so a host that mounts a question flow in it needs none of its own', () => {
    render(<FlowShell mode="full"><section>Conversation</section></FlowShell>)

    const landmarks = screen.queryAllByRole('main')
    expect(landmarks).toHaveLength(1)
    expect(landmarks[0]).toContainElement(screen.getByText('Conversation'))
    expect(landmarks[0]?.parentElement).toHaveAttribute('data-flow-mode', 'full')
  })

  it('keeps feedback reachable in the shell-free full flow, outside the main landmark', async () => {
    const view = render(<FlowShell mode="full"><section>Conversation</section></FlowShell>)
    act(() => { useAppToastStore.getState().showError('Connection failed') })
    await act(async () => { await vi.dynamicImportSettled() })

    const toast = view.container.querySelector('[data-flow-mode="full"] [data-toast-page-host] [data-kind="neutral"]')
    expect(toast).toBeInTheDocument()
    expect(screen.getByRole('main')).not.toContainElement(toast as HTMLElement)
  })

  it('provides registration to the full flow without claiming scroll ownership', () => {
    render(
      <FlowShell mode="full">
        <RegisteredFullFlow />
      </FlowShell>,
    )

    expect(screen.getByText('full-flow-scroller')).toBeInTheDocument()
    expect(screen.getByText('full-flow-scroller').closest('[data-flow-mode="full"]'))
      .not.toHaveAttribute('data-shell-scroller')
  })
})
