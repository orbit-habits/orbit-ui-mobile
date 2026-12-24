import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TAB_BAR_LABEL_MAX_FONT_SCALE } from '@orbit/shared/contracts/navigation'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'

const routes: Record<string, string> = { hoje: '/', calendario: '/calendar', progresso: '/progress', perfil: '/profile' }

const labels: Record<string, string> = {
  hoje: 'Hoje',
  calendario: 'Calendário',
  progresso: 'Progresso',
  perfil: 'Perfil',
}

const icon = () => <svg data-testid="tab-icon" />
const items = Object.entries(labels).map(([id, label]) => ({ id, label, href: routes[id]!, icon }))
const bar = { items, activeId: 'hoje', label: 'Navegação principal', createLabel: 'Criar hábito', onSelect: vi.fn(), onCreate: vi.fn() }

describe('BottomTabBar', () => {
  it('renders exactly the four locked destinations as named icons with no written word', () => {
    render(<BottomTabBar {...bar} />)
    const tabs = screen.getAllByRole('link')
    expect(tabs.map((tab) => tab.getAttribute('aria-label'))).toEqual(Object.values(labels))
    expect(tabs.map((tab) => tab.getAttribute('href'))).toEqual(Object.values(routes))
    expect(tabs.every((tab) => tab.textContent === '' && within(tab).getByTestId('tab-icon'))).toBe(true)
  })

  it('puts the create button in the middle of the destinations and runs it once', () => {
    const onCreate = vi.fn()
    render(<BottomTabBar {...bar} onCreate={onCreate} />)
    const names = [...screen.getByRole('navigation', { name: 'Navegação principal' }).children].map((control) => control.getAttribute('aria-label'))
    expect(names).toEqual(['Hoje', 'Calendário', 'Criar hábito', 'Progresso', 'Perfil'])
    fireEvent.click(screen.getByRole('button', { name: 'Criar hábito' }))
    expect(onCreate).toHaveBeenCalledOnce()
  })

  it('announces a refused create above the bar in a region that is there before the message', () => {
    const view = render(<BottomTabBar {...bar} />)
    const announcement = view.container.querySelector('[aria-live="polite"]')
    expect(announcement).toBeEmptyDOMElement()
    view.rerender(<BottomTabBar {...bar} createRefusal={<p>Conecte para criar</p>} />)
    expect(view.container.querySelector('[aria-live="polite"]')).toBe(announcement)
    expect(announcement).toHaveTextContent('Conecte para criar')
  })

  it('marks the active tab and reports the Portuguese destination id', () => {
    const onTab = vi.fn()
    render(<BottomTabBar {...bar} activeId="perfil" onSelect={onTab} />)
    expect(screen.getByRole('link', { name: 'Perfil' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Perfil' })).toHaveAttribute('data-active', 'true')
    expect(screen.getByRole('link', { name: 'Hoje' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Hoje' })).not.toHaveAttribute('data-active')
    fireEvent.click(screen.getByRole('link', { name: 'Calendário' }))
    expect(onTab).toHaveBeenCalledWith('calendario')
  })

  it('leaves every tab inactive for an unknown destination', () => {
    render(<BottomTabBar {...bar} activeId="unknown" />)
    expect(screen.getAllByRole('link').every((tab) => !tab.hasAttribute('aria-current') && !tab.hasAttribute('data-active'))).toBe(true)
  })

  it('leaves a new tab and a new window to the browser', () => {
    const onSelect = vi.fn()
    render(<BottomTabBar {...bar} onSelect={onSelect} />)
    for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) fireEvent.click(screen.getByRole('link', { name: 'Progresso' }), { [key]: true })
    expect(onSelect).not.toHaveBeenCalled()
  })
})

it('keeps one current position when another or the current item is pressed', () => {
  const onSelect = vi.fn()
  render(<BottomTabBar {...bar} activeId="calendario" onSelect={onSelect} />)
  const buttons = screen.getAllByRole('link')
  expect(buttons.filter((button) => button.hasAttribute('aria-current'))).toEqual([buttons[1]])
  fireEvent.click(buttons[2]!)
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('progresso')
  onSelect.mockClear()
  fireEvent.click(buttons[1]!)
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('calendario')
  expect(buttons.filter((button) => button.hasAttribute('aria-current'))).toEqual([buttons[1]])
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.documentElement.style.removeProperty('font-size')
})

it.each([en, ptBR].flatMap((messages) => [320, 360, 384, 412].flatMap((width) => [1, 1.3, 1.6, 2].map((textScale) => ({ messages, width, textScale })))))(
  'reveals full-size destination content only above the cap at $width and $textScale in $messages.nav.calendar',
  ({ messages, width, textScale }) => {
    vi.useFakeTimers()
    document.documentElement.style.fontSize = `${16 * textScale}px`
    const onSelect = vi.fn()
    const destinations = ['today', 'calendar', 'progress', 'profile'] as const
    const view = render(<div style={{ width }}><BottomTabBar {...bar} activeId="today" label={messages.nav.mainNavigation} createLabel={messages.nav.createHabit} onSelect={onSelect}
      items={destinations.map((id) => ({ id, href: `/${id}`, label: messages.nav[id], icon: () => <svg data-testid={`viewer-icon-${id}`} /> }))} /></div>)
    for (const id of destinations) {
      const tab = screen.getByRole('link', { name: messages.nav[id] })
      fireEvent.pointerDown(tab, { button: 0, pointerId: 1 })
      act(() => { vi.advanceTimersByTime(499) })
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
      act(() => { vi.advanceTimersByTime(1) })
      const viewer = screen.queryByRole('tooltip', { name: messages.nav[id] })
      if (textScale > TAB_BAR_LABEL_MAX_FONT_SCALE) {
        expect(viewer).toBeInTheDocument()
        expect(viewer).toHaveTextContent(messages.nav[id])
        expect(viewer!.querySelector('svg')).toBeInTheDocument()
        expect(view.container.contains(viewer)).toBe(false)
      } else expect(viewer).not.toBeInTheDocument()
      expect(onSelect).not.toHaveBeenCalled()
      fireEvent.pointerUp(tab, { pointerId: 1 })
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
      fireEvent.click(tab, { detail: 1 })
      if (textScale > TAB_BAR_LABEL_MAX_FONT_SCALE) expect(onSelect).not.toHaveBeenCalled()
      else expect(onSelect).toHaveBeenCalledExactlyOnceWith(id)
      onSelect.mockClear()
      fireEvent.pointerDown(tab, { button: 0, pointerId: 1 })
      act(() => { vi.advanceTimersByTime(100) })
      fireEvent.pointerUp(tab, { pointerId: 1 })
      fireEvent.click(tab, { detail: 1 })
      expect(onSelect).toHaveBeenCalledExactlyOnceWith(id)
      onSelect.mockClear()
    }
  },
)

it.each(['pointerCancel', 'pointerLeave', 'blur'] as const)('cancels pending and visible previews on %s', (eventName) => {
  vi.useFakeTimers()
  document.documentElement.style.fontSize = '32px'
  render(<BottomTabBar {...bar} items={[{ id: 'today', href: '/', label: 'Today', icon }]} />)
  const tab = screen.getByRole('link', { name: 'Today' })
  for (const duration of [100, 500]) {
    fireEvent.pointerDown(tab, { button: 0, pointerId: 1 })
    act(() => { vi.advanceTimersByTime(duration) })
    fireEvent[eventName](tab)
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  }
})

it.each([en, ptBR].flatMap((messages) => [1, TAB_BAR_LABEL_MAX_FONT_SCALE, 1.3, 2].map((textScale) => ({ messages, textScale }))))(
  'shows the same viewer on keyboard focus only above the cap at $textScale in $messages.nav.calendar',
  async ({ messages, textScale }) => {
    document.documentElement.style.fontSize = `${16 * textScale}px`
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const destinations = ['today', 'calendar', 'progress', 'profile'] as const
    render(<><BottomTabBar {...bar} activeId="today" label={messages.nav.mainNavigation} createLabel={messages.nav.createHabit} onSelect={onSelect}
      items={destinations.map((id) => ({ id, href: `/${id}`, label: messages.nav[id], icon: () => <svg /> }))} /><button>Outside</button></>)
    for (const tab of screen.getAllByRole('link')) {
      const matches = tab.matches.bind(tab)
      vi.spyOn(tab, 'matches').mockImplementation((selector) => selector === ':focus-visible' ? tab === document.activeElement : matches(selector))
    }
    for (const id of destinations) {
      const tab = screen.getByRole('link', { name: messages.nav[id] })
      await user.tab()
      if (id === 'progress') {
        expect(screen.getByRole('button', { name: messages.nav.createHabit })).toHaveFocus()
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
        await user.tab()
      }
      expect(tab).toHaveFocus()
      expect(tab.matches(':focus-visible')).toBe(true)
      const viewers = screen.queryAllByRole('tooltip')
      expect(viewers).toHaveLength(textScale > TAB_BAR_LABEL_MAX_FONT_SCALE ? 1 : 0)
      if (viewers[0]) {
        expect(viewers[0]).toHaveAccessibleName(messages.nav[id])
        expect(viewers[0]).toHaveTextContent(messages.nav[id])
        expect(viewers[0].querySelector('svg')).toBeInTheDocument()
        expect(viewers[0].querySelector('a, button, [tabindex]')).toBeNull()
      }
      expect(onSelect).not.toHaveBeenCalled()
      await user.keyboard('{Enter}')
      expect(onSelect).toHaveBeenCalledExactlyOnceWith(id)
      onSelect.mockClear()
      await user.keyboard(' ')
      expect(onSelect).not.toHaveBeenCalled()
      expect(tab).toHaveFocus()
      expect(screen.queryAllByRole('tooltip')).toEqual(viewers)
      fireEvent.pointerLeave(tab)
      fireEvent.pointerUp(tab)
      expect(screen.queryAllByRole('tooltip')).toEqual(viewers)
    }
    await user.tab()
    expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await user.tab({ shift: true })
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: messages.nav.profile })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('profile')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  },
)

it('keeps pointer focus from opening the viewer before a long press', async () => {
  document.documentElement.style.fontSize = '32px'
  const onSelect = vi.fn()
  const user = userEvent.setup()
  render(<BottomTabBar {...bar} onSelect={onSelect} items={[{ id: 'today', href: '/', label: 'Today', icon }]} />)
  await user.click(screen.getByRole('link', { name: 'Today' }))
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('today')
})
