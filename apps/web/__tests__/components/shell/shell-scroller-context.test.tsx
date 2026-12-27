import { render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { describe, expect, it } from 'vitest'
import {
  ShellScrollerProvider,
  usePageScroller,
  useShellScroller,
  useShellScrollerRegistration,
} from '@/components/shell/shell-scroller-context'

function RegisteredScroller({ children }: Readonly<{ children?: React.ReactNode }>) {
  const registerScroller = useShellScrollerRegistration()
  return <main ref={registerScroller} data-shell-scroller="" data-testid="registered-scroller">{children}</main>
}

function PageRegion({ id, docked, portal = false }: Readonly<{ id: string; docked: boolean; portal?: boolean }>) {
  const pageScroller = usePageScroller()
  const content = (
    <div data-page-viewport={docked ? '' : undefined}>
      <div ref={pageScroller} data-testid={id} />
    </div>
  )
  return portal ? createPortal(content, document.body) : content
}

function ScrollerConsumer() {
  const scroller = useShellScroller()
  return <output>{scroller?.dataset.testid ?? 'none'}</output>
}

describe('ShellScrollerProvider', () => {
  it('shares the shell-owned scroller with integrations and clears it on unmount', () => {
    const { rerender } = render(
      <ShellScrollerProvider>
        <RegisteredScroller />
        <ScrollerConsumer />
      </ShellScrollerProvider>,
    )

    expect(screen.getByText('registered-scroller')).toBeInTheDocument()

    rerender(
      <ShellScrollerProvider>
        <ScrollerConsumer />
      </ShellScrollerProvider>,
    )
    expect(screen.getByText('none')).toBeInTheDocument()
  })

  it('keeps the shell scroller for non-docked pages and switches only for pages inside data-page-viewport', () => {
    const { rerender } = render(
      <ShellScrollerProvider>
        <RegisteredScroller>
          <PageRegion id="non-docked-page" docked={false} />
        </RegisteredScroller>
        <ScrollerConsumer />
      </ShellScrollerProvider>,
    )

    expect(screen.getByText('registered-scroller')).toBeInTheDocument()

    rerender(
      <ShellScrollerProvider>
        <RegisteredScroller>
          <PageRegion id="non-docked-page" docked />
        </RegisteredScroller>
        <ScrollerConsumer />
      </ShellScrollerProvider>,
    )
    expect(screen.getByText('non-docked-page')).toBeInTheDocument()

    rerender(
      <ShellScrollerProvider>
        <RegisteredScroller>
          <PageRegion id="non-docked-page" docked />
          <PageRegion id="overlay-page" docked portal />
        </RegisteredScroller>
        <ScrollerConsumer />
      </ShellScrollerProvider>,
    )
    expect(screen.getByText('non-docked-page')).toBeInTheDocument()

    rerender(
      <ShellScrollerProvider>
        <RegisteredScroller>
          <PageRegion id="non-docked-page" docked={false} />
        </RegisteredScroller>
        <ScrollerConsumer />
      </ShellScrollerProvider>,
    )
    expect(screen.getByText('registered-scroller')).toBeInTheDocument()
  })

  it('returns no scroller outside the provider', () => {
    render(<ScrollerConsumer />)
    expect(screen.getByText('none')).toBeInTheDocument()
  })
})
