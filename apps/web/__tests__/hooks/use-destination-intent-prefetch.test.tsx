import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SHELL_DESTINATION_PATHS } from '@orbit/shared/utils'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { useDestinationIntentPrefetch } from '@/hooks/use-destination-intent-prefetch'

const mocks = vi.hoisted(() => ({ prefetch: vi.fn() }))

vi.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: mocks.prefetch }) }))

const labels = { hoje: 'Hoje', calendario: 'Calendário', progresso: 'Progresso', perfil: 'Perfil' } as const

function Harness() {
  useDestinationIntentPrefetch()
  return (
    <>
      <BottomTabBar
        activeId="hoje"
        label="Navegação principal"
        onSelect={() => {}}
        items={Object.entries(SHELL_DESTINATION_PATHS).map(([id, href]) => ({ id, href, label: labels[id as keyof typeof labels] }))}
      />
      <p>Content</p>
    </>
  )
}

describe('useDestinationIntentPrefetch', () => {
  beforeEach(() => {
    mocks.prefetch.mockClear()
    render(<Harness />)
  })

  afterEach(cleanup)

  it('runs no prefetch at mount', () => {
    expect(mocks.prefetch).not.toHaveBeenCalled()
  })

  it.each([
    ['points at', (element: Element) => fireEvent.pointerOver(element)],
    ['touches', (element: Element) => fireEvent.touchStart(element)],
    ['focuses', (element: Element) => fireEvent.focusIn(element)],
  ])('loads the full route when the user %s a real tab', (_name, act) => {
    for (const [id, href] of Object.entries(SHELL_DESTINATION_PATHS)) {
      mocks.prefetch.mockClear()
      act(screen.getByText(labels[id as keyof typeof labels]))
      expect(mocks.prefetch).toHaveBeenCalledTimes(1)
      expect(mocks.prefetch).toHaveBeenCalledWith(href, { kind: 'full' })
    }
  })

  it('keeps the query string of a destination link', () => {
    const link = document.createElement('a')
    link.setAttribute('href', '/profile?tab=general')
    document.body.append(link)
    fireEvent.pointerOver(link)
    link.remove()
    expect(mocks.prefetch).toHaveBeenCalledWith('/profile?tab=general', { kind: 'full' })
  })

  it.each(['/habits/new', 'https://example.com/calendar'])('runs no full prefetch for the link %s', (href) => {
    const link = document.createElement('a')
    link.setAttribute('href', href)
    document.body.append(link)
    fireEvent.pointerOver(link)
    fireEvent.touchStart(link)
    fireEvent.focusIn(link)
    link.remove()
    fireEvent.pointerOver(screen.getByText('Content'))
    expect(mocks.prefetch).not.toHaveBeenCalled()
  })

  it('removes the listeners on unmount', () => {
    cleanup()
    const link = document.createElement('a')
    link.setAttribute('href', '/progress')
    document.body.append(link)
    fireEvent.pointerOver(link)
    link.remove()
    expect(mocks.prefetch).not.toHaveBeenCalled()
  })
})
