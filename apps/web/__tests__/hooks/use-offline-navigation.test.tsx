import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Link from 'next/link'
import { useOfflineNavigation } from '@/hooks/use-offline-navigation'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => location.pathname }))
vi.mock('next/offline', () => ({ useOffline: () => false }))

function Shell({ skeleton = false }: { skeleton?: boolean }) {
  const { waiting, retry } = useOfflineNavigation()
  return <>
    <Link href="/progress?tab=goals" onClick={(event) => event.preventDefault()}>Progress</Link>
    <a href="https://orbit.test/help" onClick={(event) => event.preventDefault()}>Help</a>
    {skeleton ? <div data-page-skeleton="" /> : null}
    {waiting ? <button type="button" onClick={retry}>Offline</button> : null}
  </>
}

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true })
  act(() => { window.dispatchEvent(new Event(value ? 'online' : 'offline')) })
}
const tap = (name: string) => {
  fireEvent.click(screen.getByRole('link', { name }))
  act(() => { vi.advanceTimersByTime(700) })
}

beforeEach(() => { vi.useFakeTimers(); push.mockClear() })
afterEach(() => { setOnline(true); vi.useRealTimers() })

it('shows the offline state after a tap on a page that needs the network, tries that page again, and leaves when online', () => {
  render(<Shell />)
  setOnline(false)
  expect(screen.queryByRole('button', { name: 'Offline' })).not.toBeInTheDocument()
  tap('Progress')
  fireEvent.click(screen.getByRole('button', { name: 'Offline' }))
  expect(push).toHaveBeenCalledWith('/progress?tab=goals')
  setOnline(true)
  expect(screen.queryByRole('button', { name: 'Offline' })).not.toBeInTheDocument()
})

it('stays out of the way online and for links out of the app', () => {
  render(<Shell />)
  tap('Progress')
  expect(screen.queryByRole('button', { name: 'Offline' })).not.toBeInTheDocument()
  setOnline(false)
  tap('Help')
  expect(screen.queryByRole('button', { name: 'Offline' })).not.toBeInTheDocument()
})
