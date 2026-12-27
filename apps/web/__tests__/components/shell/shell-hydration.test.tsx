vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
import { act, within } from '@testing-library/react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DestinationShell } from '@/components/shell/destination-shell'
import { useSpeechToText } from '@/hooks/use-speech-to-text'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/', useParams: () => ({}), useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))
vi.mock('@/hooks/use-keyboard-shortcuts', () => ({ useKeyboardShortcuts: () => {} }))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null }))

function ShellHydrationProbe() {
  const { isSupported: speechSupported } = useSpeechToText()

  return (
    <DestinationShell onCreate={() => {}}>
      <h1>Today</h1>
      {speechSupported ? <button type="button">Voice</button> : null}
    </DestinationShell>
  )
}

function setRecordingSupport(supported: boolean) {
  vi.stubGlobal('navigator', supported ? { mediaDevices: { getUserMedia: vi.fn() } } : {})
  vi.stubGlobal('MediaRecorder', supported ? class MediaRecorderStub {} : undefined)
}

describe('app shell hydration', () => {
  let root: Root | undefined

  afterEach(async () => {
    if (root) await act(async () => root?.unmount())
    root = undefined
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  it.each([412, 1023, 1024, 1100, 1352])('renders the correct chrome before hydration at %ipx', async (width) => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: width >= 1024 && query === '(min-width: 1024px)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      })),
    })
    setRecordingSupport(false)

    const serverHtml = renderToString(<ShellHydrationProbe />)
    const container = document.createElement('div')
    container.innerHTML = serverHtml
    document.body.append(container)
    const recoverableError = vi.fn()

    const firstEntry = container.querySelector<HTMLButtonElement>('[data-tab-items] button[aria-label="nav.createHabit"]')!
    expect(firstEntry, 'the create button of the bar exists in server HTML').not.toBeNull()
    firstEntry.focus()
    const firstSidebarBell = container.querySelector('[data-shell-sidebar] button[aria-label="notifications.bell"]')
    const firstConversationEntry = container.querySelector('[data-shell-conversation-entry]')
    expect(firstConversationEntry, 'sidebar Orbit row exists in server HTML').not.toBeNull()

    expect(firstSidebarBell, 'sidebar bell exists in server HTML').not.toBeNull()
    expect(container.querySelector('textarea')).toBeNull()
    expect(container.querySelector('[data-shell-pinned-slot]')).toBeNull()

    setRecordingSupport(true)
    await act(async () => {
      root = hydrateRoot(container, <ShellHydrationProbe />, { onRecoverableError: recoverableError })
    })

    expect(serverHtml).toContain('data-shell-sidebar=""')
    expect(serverHtml).toContain('data-shell-tab-bar=""')
    const sidebar = container.querySelector('[data-shell-sidebar]')
    const tabBar = container.querySelector('[data-shell-tab-bar]')
    expect(sidebar).toHaveClass('k-rail')
    expect(tabBar).toHaveClass('lg:hidden')
    expect(container.querySelectorAll('h1')).toHaveLength(1)
    expect(container.querySelectorAll('[data-shell-pinned-slot]')).toHaveLength(0)
    expect(serverHtml).not.toContain('Voice')
    expect(recoverableError).not.toHaveBeenCalled()
    expect(container.querySelectorAll('[data-shell-sidebar]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-shell-tab-bar]')).toHaveLength(1)
    expect(container.querySelector('[data-shell-conversation-entry]')).toBe(firstConversationEntry)
    expect(container.querySelector('[data-shell-sidebar] button[aria-label="notifications.bell"]')).toBe(firstSidebarBell)
    expect(container.querySelector('[data-tab-items] button[aria-label="nav.createHabit"]')).toBe(firstEntry)
    expect(firstEntry).toHaveFocus()
    expect(container.querySelector('textarea')).toBeNull()
    expect(within(container).getByRole('button', { name: 'Voice' })).toBeVisible()
  })
})
