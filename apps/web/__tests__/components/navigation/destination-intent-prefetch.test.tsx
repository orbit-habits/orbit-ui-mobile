import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { SHELL_DESTINATION_PATHS } from '@orbit/shared/utils'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { ShellWide } from '@/components/shell/shell-wide'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const prefetch = vi.fn()
const router = { back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch } as unknown as AppRouterInstance
const labels = { hoje: 'Hoje', calendario: 'Calendário', progresso: 'Progresso', perfil: 'Perfil' } as const
const destinations = Object.entries(SHELL_DESTINATION_PATHS) as [keyof typeof labels, string][]
const tabs = destinations.map(([id, href]) => ({ id, href, label: labels[id] }))
const rows = tabs.map((tab) => ({ ...tab, icon: tab.id }))

const withRouter = (children: ReactNode) => <AppRouterContext.Provider value={router}>{children}</AppRouterContext.Provider>

const intents = [
  ['points at', (element: Element) => fireEvent.pointerEnter(element)],
  ['touches', (element: Element) => fireEvent.touchStart(element)],
  ['focuses', (element: Element) => fireEvent.focus(element)],
] as const

describe('destination intent prefetch', () => {
  beforeEach(() => {
    prefetch.mockClear()
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it.each(intents)('loads the full route when the user %s a tab', (_name, act) => {
    render(withRouter(<BottomTabBar activeId="hoje" label="Navegação principal" onSelect={() => {}} items={tabs} />))
    expect(prefetch).not.toHaveBeenCalled()
    for (const [id, href] of destinations) {
      prefetch.mockClear()
      act(screen.getByRole('link', { name: labels[id] }))
      expect(prefetch).toHaveBeenCalledWith(href, { kind: 'full' })
    }
  })

  it.each(intents)('loads the full route when the user %s a sidebar row', (_name, act) => {
    const { container } = render(withRouter(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={rows} activeId="hoje" navLabel="Navegação principal" onSelect={() => {}} />))
    for (const [, href] of destinations) {
      prefetch.mockClear()
      act(container.querySelector(`nav a[href="${href}"]`)!)
      expect(prefetch).toHaveBeenCalledWith(href, { kind: 'full' })
    }
  })

  it('keeps the query string and skips a link that is not a destination', () => {
    const tab = (href: string) => [{ id: 'perfil', href, label: 'Perfil' }]
    const { rerender } = render(withRouter(<BottomTabBar activeId="hoje" label="Tabs" onSelect={() => {}} items={tab('/profile?tab=general')} />))
    fireEvent.pointerEnter(screen.getByRole('link', { name: 'Perfil' }))
    expect(prefetch).toHaveBeenCalledWith('/profile?tab=general', { kind: 'full' })
    for (const href of ['/habits/new', 'https://example.com/calendar']) {
      prefetch.mockClear()
      rerender(withRouter(<BottomTabBar activeId="hoje" label="Tabs" onSelect={() => {}} items={tab(href)} />))
      fireEvent.pointerEnter(screen.getByRole('link', { name: 'Perfil' }))
      expect(prefetch).not.toHaveBeenCalled()
    }
  })

  it('renders a tab with no app router and runs no prefetch', () => {
    render(<BottomTabBar activeId="hoje" label="Tabs" onSelect={() => {}} items={tabs} />)
    expect(() => fireEvent.pointerEnter(screen.getByRole('link', { name: 'Hoje' }))).not.toThrow()
    expect(prefetch).not.toHaveBeenCalled()
  })
})
