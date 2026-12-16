import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import GlobalError from '@/app/global-error'
import { act, render } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { toComposerSuggestions } from '@orbit/shared/contracts/composer'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { useAppToastStore } from '@/stores/app-toast-store'
import { Composer } from '@/components/shell/composer'
import { AppBar } from '@/components/ui/app-bar'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { DestinationHeaderRow } from '@/components/navigation/root-notification-header'
import { NotificationBellDisplay } from '@/components/navigation/notification-bell'
import { DestinationIcon } from '@/components/navigation/destination-icon'
import { DESTINATION_ICONS, SHELL_DESTINATION_IDS } from '@orbit/shared/utils'
import { ShellWide } from '@/components/shell/shell-wide'
import { ProfileSettingsFrame } from '@/components/profile/profile-settings-frame'
import { FlowShell } from '@/components/shell/flow-shell'
import { HabitCreateActions } from '@/components/habits/habit-create-actions'
import { NotFoundContent } from '@/components/ui/not-found-content'
import { Toast } from '@/components/ui/toast'
import { CelebrationPanel } from '@/components/gamification/celebration-panel'
import { useUIStore } from '@/stores/ui-store'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const windows = ([[360, 740], [412, 915], [480, 800], [600, 900], [840, 900], [1100, 900], [1200, 900], [1600, 900]] as const)
  .flatMap(([width, height]) => [{ width, height }, { width: height, height: width }])

vi.mock('@/app/fonts', () => ({ geist: { variable: '' }, geistMono: { variable: '' }, spaceGrotesk: { variable: '' } }))
vi.mock('next-intl', async (original) => ({ ...await original<typeof import('next-intl')>(), useTranslations: () => (key: string) => key }))

describe('Foldable shell geometry', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([800, 840, 915, 1023, 1024, 1100])('caps the destination column and preserves its 16px gutters at %ipx', async (width) => {
    const { container } = render(<ShellWide items={[]} activeId="hoje" navLabel="Navigation" astraRow={{ label: 'Astra', onOpen: vi.fn() }}
      header={<DestinationHeaderRow><NotificationBellDisplay count={12} onClick={vi.fn()} /></DestinationHeaderRow>}
      composer={<Composer state="idle" value="" words={en.shell.composer} suggestions={[]} onChangeValue={vi.fn()} onSend={vi.fn()} />}
      tabBar={<BottomTabBar label="Navigation" activeId="hoje" onSelect={vi.fn()} items={[]} />}>
      <div data-content-probe="" className="px-4"><p>Habits</p></div>
    </ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const column = document.querySelector('[data-shell-column]')!.getBoundingClientRect()
        const content = document.querySelector('[data-content-probe] p')!.getBoundingClientRect()
        const bell = document.querySelector('[data-shell-header] button')!.getBoundingClientRect()
        const composer = document.querySelector('[data-composer-content]')!.getBoundingClientRect()
        const pinned = document.querySelector<HTMLElement>('[data-shell-pinned-slot]')!
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        return { width: column.width, left: column.left, right: column.right, contentLeft: content.left,
          bellRight: bell.right, composerLeft: composer.left, composerWidth: composer.width,
          pinnedLeft: pinned.getBoundingClientRect().left, pinnedWidth: pinned.clientWidth,
          gutter: scroller.offsetWidth - scroller.clientWidth }
      })
      expect(geometry.width).toBeLessThanOrEqual(740)
      expect(geometry.contentLeft - geometry.left).toBe(16)
      expect(geometry.right - geometry.bellRight - geometry.gutter).toBe(16)
      expect(geometry.composerWidth).toBe(Math.min(geometry.pinnedWidth, width < 1024 ? 740 - geometry.gutter : 740))
      expect(geometry.composerLeft).toBe(geometry.pinnedLeft + (geometry.pinnedWidth - geometry.composerWidth) / 2)
      if (width < 1024) expect(geometry.left).toBe((width - 740) / 2)
    } finally { await page.close() }
  })

  it.each([412, 844])('keeps the page toast gutter inside asymmetric side insets at %ipx', async (width) => {
    useAppToastStore.getState().showInfo('Saved')
    const { container } = render(<AppToastHost placement="page" />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
    try {
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 24, bottom: 16, left: 28, right: 64 } })
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const host = document.querySelector('[data-toast-page-host]')!
        const box = host.getBoundingClientRect()
        const style = getComputedStyle(host)
        return { left: box.left, width: box.width, paddingLeft: parseFloat(style.paddingLeft), paddingRight: parseFloat(style.paddingRight) }
      })
      const available = width - 28 - 64
      expect(geometry.left).toBe(28 + (available - Math.min(available, 440)) / 2)
      expect(geometry.width).toBe(Math.min(available, 440))
      expect(geometry.paddingLeft).toBe(16)
      expect(geometry.paddingRight).toBe(16)
    } finally { await page.close(); useAppToastStore.setState({ currentToast: null, queue: [] }) }
  })

  it.each([412, 1200, 1600])('centres the global failure block at %ipx', async (width) => {
    const markup = renderToStaticMarkup(<GlobalError error={new Error('failed')} reset={vi.fn()} />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 900 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${markup}`)
      const geometry = await page.evaluate(() => {
        const section = document.querySelector('section')!.getBoundingClientRect()
        const first = document.querySelector('section')!.firstElementChild!.getBoundingClientRect()
        const last = document.querySelector('section')!.lastElementChild!.getBoundingClientRect()
        return { width: section.width, centre: section.left + section.width / 2,
          before: first.top - section.top, after: section.bottom - last.bottom }
      })
      expect(geometry.width).toBe(Math.min(width, 740))
      expect(geometry.centre).toBe(width / 2)
      expect(geometry.before).toBeGreaterThan(200)
      expect(geometry.before).toBeCloseTo(geometry.after, 0)
    } finally { await page.close() }
  })

  it.each([412, 480, 840, 1100, 1200, 1352, 1600])('centres the shared destination frame with its drawn cap at %ipx', async (width) => {
    const { container } = render(<ShellWide nav={false}><ProfileSettingsFrame isLoading={false} loadingLabel="Loading" labels={{}} rows={{}} /></ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 900 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        const frame = document.querySelector('[data-testid="profile-settings-groups"]')!.getBoundingClientRect()
        const section = document.querySelector('[data-testid^="profile-settings-group-"]')!.getBoundingClientRect()
        return { available: scroller.clientWidth, left: scroller.getBoundingClientRect().left,
          frameLeft: frame.left, frameWidth: frame.width, sectionWidth: section.width }
      })
      expect(geometry.frameWidth).toBe(width < 1024 ? Math.min(geometry.available, 740) : 592)
      expect(geometry.frameLeft).toBe(geometry.left + (geometry.available - geometry.frameWidth) / 2)
      expect(geometry.sectionWidth).toBe(geometry.frameWidth - 32)
    } finally { await page.close() }
  })

  it.each([
    ...[320, 412, 600].flatMap((width) => [0, 24].map((top) => ({ width, top, bottom: top ? 34 : 0, left: 0, right: 0 }))),
    { width: 412, top: 0, bottom: 21, left: 44, right: 44 },
    { width: 844, top: 0, bottom: 21, left: 44, right: 44 },
    { width: 844, top: 24, bottom: 21, left: 28, right: 64 },
    { width: 844, top: 0, bottom: 0, left: 0, right: 0 },
  ])(
    'keeps compact shell chrome inside insets at $width with top $top', async ({ width, top, bottom, left, right }) => {
      const { container } = render(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={[]} activeId="hoje" navLabel="Navigation"
        header={<button type="button" style={{ minHeight: 48 }}>Header</button>}
        composer={<button type="button" style={{ minHeight: 56 }}>Composer</button>}
        tabBar={<nav style={{ minHeight: 80 }}><button type="button" style={{ minHeight: 48 }}>Today</button></nav>}
        notice={<Toast kind="neutral" message="Habit saved" />}
        fab={<button type="button" style={{ width: 48, height: 48 }}>Create</button>}
        scrollToTop={<button type="button" style={{ minHeight: 48 }}>Top</button>}>
        <div style={{ height: 1600 }}>Habits</div>
      </ShellWide>)
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
      try {
        const session = await page.context().newCDPSession(page)
        await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left, right } })
        await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
        const geometry = await page.evaluate(() => {
          const shell = document.querySelector('[data-shell="wide"]')!.getBoundingClientRect()
          const controls = [...document.querySelectorAll('[data-shell-header] button, [data-shell-pinned-slot] button, [data-shell-tab-bar] button, [data-shell-fab] button, [data-shell-scroll-to-top] button, [data-shell-notice] [data-kind]')]
            .map((element) => ({ label: element.textContent, top: element.getBoundingClientRect().top, bottom: element.getBoundingClientRect().bottom, left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right }))
          return { top: shell.top, bottom: shell.bottom, controls }
        })
        expect(geometry.top).toBe(0)
        expect(geometry.bottom).toBe(915)
        const surfaces = await page.evaluate(() => ['[data-shell="wide"]', '[data-shell-background]', '[data-shell-bottom]', '[data-shell-tab-bar]'].map(selector => {
          const element = document.querySelector(selector)!
          const box = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return { selector, left: box.left, width: box.width, paddingLeft: style.paddingLeft, paddingRight: style.paddingRight }
        }))
        for (const surface of surfaces) {
          expect(surface.left, surface.selector).toBe(0)
          expect(surface.width, surface.selector).toBe(width)
          expect(surface.paddingLeft, surface.selector).toBe('0px')
          expect(surface.paddingRight, surface.selector).toBe('0px')
        }
        expect(geometry.controls).toHaveLength(6)
        expect(geometry.controls[0]!.top).toBe(top)
        for (const control of geometry.controls) {
          expect(control.left, control.label).toBeGreaterThanOrEqual(left)
          expect(control.right, control.label).toBeLessThanOrEqual(width - right)
          expect(control.top, control.label).toBeGreaterThanOrEqual(top)
          expect(control.bottom, control.label).toBeLessThanOrEqual(915 - bottom)
        }
      } finally { await page.close() }
    },
  )

  it.each([320, 412, 600, 844, 1024, 1100].flatMap((width) => [24, 48].map((top) => ({ width, top, left: 28, right: 64 }))))(
    'applies one safe top inset to the full-screen conversation at $width with top $top', async ({ width, top, left, right }) => {
      const { container } = render(<ShellWide items={[]} activeId="hoje" navLabel="Navigation"
        astraRow={{ label: en.chat.title, onOpen: vi.fn() }} conversationOpen
        conversation={<div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <div data-conversation-header=""><AppBar title="Astra" action={<button type="button">Close</button>} /></div>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>Thread</div>
          <Composer state="idle" value="" words={en.shell.composer} suggestions={[]} onChangeValue={vi.fn()} onSend={vi.fn()} />
        </div>} conversationLabel="Astra" tabBar={<nav style={{ height: 80 }}>Tabs</nav>}>
        <h1>Today</h1>
      </ShellWide>)
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
      try {
        const session = await page.context().newCDPSession(page)
        await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom: 34, left, right } })
        await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
        const geometry = await page.evaluate(() => {
          const layer = document.querySelector('[data-shell-conversation]')!.getBoundingClientRect()
          const header = document.querySelector('[data-shell-conversation] header')!.getBoundingClientRect()
          const composer = document.querySelector('[data-shell-conversation] [data-composer-root]')!.getBoundingClientRect()
          const title = document.querySelector('[data-shell-conversation] h1')!.getBoundingClientRect()
          const field = document.querySelector('[data-shell-conversation] textarea')!.getBoundingClientRect()
          const controls = [...document.querySelectorAll('[data-shell-conversation] button, [data-shell-conversation] textarea')]
            .map(element => ({ left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right }))
          return { titleLeft: title.left, fieldLeft: field.left, fieldRight: field.right, layerTop: layer.top, headerTop: header.top, bottom: layer.bottom, composerBottom: composer.bottom,
            layerLeft: layer.left, layerRight: layer.right, headerLeft: header.left, headerRight: header.right, composerLeft: composer.left, composerRight: composer.right, controls }
        })
        for (const edge of [geometry.titleLeft, geometry.fieldLeft]) expect(edge).toBeGreaterThanOrEqual(left + 16)
        expect(geometry.headerLeft).toBeGreaterThanOrEqual(left)
        expect(geometry.headerRight).toBeLessThanOrEqual(width - right)
        expect(geometry.fieldRight).toBeLessThanOrEqual(width - right - 16)
        for (const control of geometry.controls) {
          expect(control.left).toBeGreaterThanOrEqual(left)
          expect(control.right).toBeLessThanOrEqual(width - right)
        }
        if (width < 1024) {
          expect(geometry.layerLeft).toBe(0)
          expect(geometry.layerRight).toBe(width)
          expect(geometry.composerLeft).toBe(0)
          expect(geometry.composerRight).toBe(width)
        }
        expect(geometry.layerTop).toBe(width < 1024 ? 0 : Math.max(32, top))
        expect(geometry.headerTop).toBe(width < 1024 ? top : Math.max(32, top))
        expect(geometry.bottom).toBe(915)
        expect(geometry.composerBottom).toBe(width < 1024 ? 915 - 34 : 915)
      } finally { await page.close() }
    },
  )

  it.each(['profile', 'progress', 'calendar'])(
    'preserves the wide column top inset for %s', async (destination) => {
      const { container } = render(<ShellWide items={[]} activeId="perfil" navLabel="Navigation"
        astraRow={{ label: en.chat.title, onOpen: vi.fn() }}
        header={destination === 'calendar' ? <div style={{ height: 48 }}>Calendar header</div> : undefined}>
        <div data-first-content="" style={{ paddingTop: destination === 'progress' ? 16 : 0 }}>Content</div>
      </ShellWide>)
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1352, height: 915 } })
      try {
        await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
        const geometry = await page.evaluate(() => {
          const column = document.querySelector('[data-shell-column]')!.getBoundingClientRect()
          const scroller = document.querySelector('[data-shell-scroller]')!.getBoundingClientRect()
          const content = document.querySelector('[data-first-content]')!.getBoundingClientRect()
          const padding = parseFloat(getComputedStyle(document.querySelector('[data-first-content]')!).paddingTop)
          return { column: content.top + padding - column.top, scroller: content.top + padding - scroller.top,
            scrollerTop: scroller.top }
        })
        expect(geometry.column).toBe(destination === 'profile' ? 32 : destination === 'progress' ? 48 : 80)
        expect(geometry.scroller).toBe(destination === 'progress' ? 16 : 0)
        expect(geometry.scrollerTop).toBe(destination === 'calendar' ? 80 : 32)
      } finally { await page.close() }
    },
  )

  it.each([1100, 1440].flatMap((width) => [en, ptBR].flatMap((words) => [1, 2].map((textScale) => ({ width, words, textScale })))))
    ('keeps the sidebar account tokens on one line at $width and text scale $textScale', async ({ width, words, textScale }) => {
      const name = 'W'.repeat(60)
      const email = `${'W'.repeat(48)}@example.com`
      const { container } = render(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={[{ id: 'perfil', href: '/profile', icon: 'perfil', label: words.nav.profile }]} activeId="hoje" navLabel={words.nav.mainNavigation} account={name} accountEmail={email} />)
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 900 } })
      try {
        const largeText = textScale === 2 ? '[data-shell-account-name] { font-size: 28px; } [data-shell-account-email] { font-size: 24px !important; }' : ''
        await page.setContent(`<!DOCTYPE html><style>${stylesheet}\n${largeText}</style>${container.innerHTML}`)
        const account = page.getByRole('button', { name: `${name}, ${email}`, exact: true })
        expect(await account.getAttribute('href')).toBeNull()
        expect(await account.getAttribute('aria-haspopup')).toBe('menu')
        expect(await page.getByRole('link', { name: words.nav.profile, exact: true }).getAttribute('href')).toBe('/profile')
        const geometry = await account.evaluate((element) => {
          const control = element.getBoundingClientRect()
          const fields = [...element.querySelectorAll<HTMLElement>('[data-shell-account-name], [data-shell-account-email]')].map((text) => {
            const style = getComputedStyle(text)
            const bounds = text.getBoundingClientRect()
            return { lines: bounds.height / Number.parseFloat(style.lineHeight), clamp: style.webkitLineClamp, fontSize: Number.parseFloat(style.fontSize),
              clipped: text.scrollWidth > text.clientWidth, width: bounds.width,
              availableWidth: text.parentElement!.clientWidth, top: bounds.top, bottom: bounds.bottom }
          })
          return { fields, height: control.height,
            topPadding: fields[0]!.top - control.top, bottomPadding: control.bottom - fields[1]!.bottom,
            overflow: document.documentElement.scrollWidth > innerWidth }
        })
        expect(geometry.fields).toHaveLength(2)
        expect(geometry.fields.map((field) => field.fontSize)).toEqual([14 * textScale, 12 * textScale])
        for (const field of geometry.fields) {
          expect(field.lines).toBeCloseTo(1, 0)
          expect(field.clamp).toBe('none')
          expect(field.clipped).toBe(true)
          expect(field.width).toBeCloseTo(field.availableWidth, 0)
        }
        expect(geometry.fields[1]!.top - geometry.fields[0]!.bottom).toBeGreaterThanOrEqual(0)
        expect(geometry.fields[1]!.top - geometry.fields[0]!.bottom).toBeLessThanOrEqual(2)
        expect(geometry.height).toBeGreaterThanOrEqual(48)
        expect(geometry.topPadding).toBeGreaterThanOrEqual(4)
        expect(geometry.bottomPadding).toBeGreaterThanOrEqual(4)
        expect(geometry.overflow).toBe(false)
      } finally { await page.close() }
    })

  it.each([360, 740, 1100].flatMap((width) => [false, true].map((navigationEnabled) => ({ width, navigationEnabled }))))(
    'keeps the full Create target revealable at $width with a 120px height budget and nav=$navigationEnabled', async ({ width, navigationEnabled }) => {
    const action = <div className="p-4"><HabitCreateActions presentation="screen" pending={false} empty={false}
      subHabit={false} online formId="create-habit" onCancel={vi.fn()} /></div>
    const flow = navigationEnabled ? { astraRow: { label: en.chat.title, onOpen: vi.fn() }, items: [], activeId: '', navLabel: en.nav.mainNavigation, composer: action } : { nav: false as const, action }
    const { container } = render(<ShellWide {...flow}
      header={<AppBar title={en.habits.createHabit} onBack={vi.fn()} backLabel={en.common.back} />}
    >
      <div style={{ height: 1600 }}>Habit form</div>
    </ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 120 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}\n[data-shell-column] { padding-top: 24px; } :root { --safe-bottom: 0px; }</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const pinned = document.querySelector<HTMLElement>('[data-shell-pinned-slot]')!
        const button = pinned.querySelector<HTMLButtonElement>('button')!
        button.scrollIntoView({ block: 'center', behavior: 'instant' })
        const target = button.getBoundingClientRect()
        const viewport = pinned.getBoundingClientRect()
        return { targetHeight: target.height, viewportHeight: viewport.height, top: target.top,
          bottom: target.bottom, viewportTop: viewport.top, viewportBottom: viewport.bottom,
          enabled: !button.disabled, hit: document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2)?.closest('button') === button }
      })
      expect(geometry.targetHeight).toBeGreaterThanOrEqual(50)
      expect(geometry.viewportHeight).toBeGreaterThanOrEqual(geometry.targetHeight)
      expect(geometry.viewportBottom).toBeLessThanOrEqual(120)
      expect(geometry.top).toBeGreaterThanOrEqual(geometry.viewportTop)
      expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportBottom)
      expect(geometry.enabled).toBe(true)
      expect(geometry.hit).toBe(true)
    } finally { await page.close() }
  })

  it.each([412, 840, 1200, 1600].flatMap((width) => (['card', 'onboarding'] as const).map((mode) => ({ width, mode }))))(
    'preserves full-height flow centering at $width in $mode mode', async ({ width, mode }) => {
    const { container } = render(<FlowShell mode={mode} action={<button type="button" className="h-[50px]">Continue</button>}>
      <div style={{ height: 100 }}>Flow content</div>
    </FlowShell>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 900 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const scrollerElement = document.querySelector('[data-shell-scroller]')!
        const scroller = scrollerElement.getBoundingClientRect()
        const flow = document.querySelector<HTMLElement>('[data-flow-mode]')!
        const content = flow.firstElementChild!.getBoundingClientRect()
        const box = flow.getBoundingClientRect()
        const style = getComputedStyle(flow)
        return { height: box.height, scrollerHeight: scroller.height,
          padding: parseFloat(getComputedStyle(scrollerElement).paddingBottom),
          leading: content.top - box.top - parseFloat(style.paddingTop),
          trailing: box.bottom - content.bottom - parseFloat(style.paddingBottom) }
      })
      expect(geometry.padding).toBe(width < 1024 ? 96 : 32)
      expect(geometry.height).toBeCloseTo(geometry.scrollerHeight - (width < 1024 ? 96 : 32), 0)
      expect(geometry.leading).toBeGreaterThan(0)
      expect(geometry.leading).toBeCloseTo(geometry.trailing, 0)
    } finally { await page.close() }
  })

  it.each([412, 1280].flatMap((width) => [100, 1600].map((contentHeight) => ({ width, contentHeight }))))(
    'owns onboarding clearance at $width with $contentHeight px of content', async ({ width, contentHeight }) => {
    const { container } = render(<FlowShell mode="onboarding"
      action={<button type="button" className="h-[50px]">Continue</button>}>
      <div data-onboarding-content="" style={{ height: contentHeight }}>Onboarding content</div>
    </FlowShell>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 900 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        scroller.scrollTop = scroller.scrollHeight
        const content = document.querySelector('[data-onboarding-content]')!.getBoundingClientRect()
        const bottom = document.querySelector('[data-shell-bottom]')!.getBoundingClientRect()
        return { padding: parseFloat(getComputedStyle(scroller).paddingBottom),
          clearance: bottom.top - content.bottom, bottom: bottom.bottom,
          documentWidth: document.documentElement.scrollWidth }
      })
      const clearance = width < 1024 ? 96 : 32
      expect(geometry.padding).toBe(clearance)
      expect(geometry.clearance).toBeGreaterThanOrEqual(clearance)
      expect(geometry.bottom).toBeLessThanOrEqual(900)
      expect(geometry.documentWidth).toBe(width)
    } finally { await page.close() }
  })

  it.each([320, 412, 500, 740, 1024, 1352])('aligns feedback and not-found content without reserving composer space at %ipx', async (width) => {
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [] })
    useUIStore.getState().enqueueCelebration('all-done', { count: 1 })
    const { container } = render(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={[]} activeId="" navLabel="Navigation"
      notice={<><CelebrationPanel /><Toast kind="neutral" message="Notification removed" /></>}
      tabBar={<nav style={{ height: 64 }}>Tabs</nav>}>
      <NotFoundContent inShell />
    </ShellWide>)
    await waitForLazyContent()
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const bounds = await page.evaluate(() => {
        const column = document.querySelector('[data-shell-column]')!
        const rectangle = column.getBoundingClientRect()
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        scroller.scrollTop = scroller.scrollHeight
        const bottom = document.querySelector('[data-shell-bottom]')!.getBoundingClientRect()
        const last = scroller.lastElementChild!.getBoundingClientRect()
        const edges = (element: Element) => {
          const box = element.getBoundingClientRect()
          return { left: box.left, right: box.right }
        }
        return {
          scrollContent: { left: rectangle.left + 16, right: rectangle.left + scroller.clientWidth - 16 },
          composerCount: document.querySelectorAll('[data-composer-root]').length,
          pinnedCount: document.querySelectorAll('[data-shell-pinned-slot]').length,
          padding: parseFloat(getComputedStyle(scroller).paddingBottom),
          clearance: bottom.top - last.bottom,
          toast: edges(document.querySelector('[data-shell-notice] [data-kind]')!),
          celebration: edges(document.querySelector('[data-celebration-panel]')!),
          title: edges(document.querySelector('[data-state="not-found"] h1')!),
          documentWidth: document.documentElement.scrollWidth,
        }
      })
      expect(bounds.composerCount).toBe(0)
      expect(bounds.pinnedCount).toBe(0)
      expect(bounds.padding).toBe(32)
      expect(bounds.clearance).toBeGreaterThanOrEqual(31)
      expect.soft(bounds.toast).toEqual(bounds.scrollContent)
      expect.soft(bounds.celebration).toEqual(bounds.scrollContent)
      expect.soft(bounds.title).toEqual(bounds.scrollContent)
      expect(bounds.documentWidth).toBe(width)
    } finally { await page.close() }
  })

  it.each([360, 320])('budgets the real header, composer and tab bar inside a %ipx tall window', async (height) => {
    const { container } = render(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={[]} activeId="hoje" navLabel={en.nav.mainNavigation}
      header={<AppBar title={en.nav.today} onBack={vi.fn()} backLabel={en.common.back} />}
      composer={<Composer state="idle" value="" words={en.shell.composer}
        suggestions={toComposerSuggestions(['today', 'calendar', 'progress'].map((id) => ({ id, label: en.nav[id as 'today' | 'calendar' | 'progress'], onSelect: vi.fn() })))}
        onChangeValue={vi.fn()} onSend={vi.fn()} onVoice={vi.fn()} voiceWords={en.shell.composer.voice}
        onAttachFile={vi.fn()} onAttachImage={vi.fn()}
        attachWords={{ file: en.chat.attachFile, image: en.chat.attachImage, trayLabel: en.chat.attachFile, remove: (name) => name }}
        onOpenConversation={vi.fn()} conversationLabel={en.todayAstra.openConversation} />}
      tabBar={<BottomTabBar label={en.nav.mainNavigation} activeId="hoje" onSelect={vi.fn()}
        items={SHELL_DESTINATION_IDS.map((id) => ({ id, href: { hoje: '/', calendario: '/calendar', progresso: '/progress', perfil: '/profile' }[id], label: en.nav[DESTINATION_ICONS[id].commandId], icon: ({ active }) => <DestinationIcon destination={id} active={active} /> }))} />}>
      <div style={{ height: 1600 }}>Long habit detail</div>
    </ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 740, height } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        scroller.scrollTop = scroller.scrollHeight
        return { bottom: box('[data-shell-bottom]').bottom, headerTop: box('[data-shell-header]').top,
          tabsHeight: box('[data-shell-tab-bar]').height, scrollerHeight: scroller.clientHeight,
          clearance: box('[data-shell-bottom]').top - scroller.lastElementChild!.getBoundingClientRect().bottom }
      })
      expect(geometry.bottom).toBeLessThanOrEqual(height)
      expect(geometry.headerTop).toBe(0)
      expect(geometry.tabsHeight).toBe(80)
      expect(geometry.scrollerHeight).toBeGreaterThanOrEqual(48)
      expect(geometry.clearance).toBeGreaterThanOrEqual(95)
      for (const control of await page.locator('[data-shell-pinned-slot] button:not([disabled]), [data-shell-pinned-slot] textarea').all()) {
        await control.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
        const box = (await control.boundingBox())!
        const pinned = (await page.locator('[data-shell-pinned-slot]').boundingBox())!
        expect(box.y).toBeGreaterThanOrEqual(pinned.y)
        expect(box.y + box.height).toBeLessThanOrEqual(pinned.y + pinned.height)
      }
    } finally { await page.close() }
  })

  it.each(windows)('centres content and chrome at $width by $height', async ({ width, height }) => {
    const { container } = render(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={[]} activeId="hoje" navLabel="Navigation"
      header={<h1>Screen</h1>} composer={<button type="button">Composer</button>}
      tabBar={<nav>Tabs</nav>} fab={<button type="button">Create</button>}>
      <div style={{ height: 1600 }}>Long screen</div>
    </ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const bounds = await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        const column = scroller.parentElement!
        const available = column.parentElement!.getBoundingClientRect()
        const content = column.getBoundingClientRect()
        scroller.scrollTop = scroller.scrollHeight
        const bottom = document.querySelector('[data-shell-bottom]')!.getBoundingClientRect()
        const last = scroller.lastElementChild!.getBoundingClientRect()
        const viewport = document.querySelector('[data-shell-bottom-viewport]')!
        const pinned = (getComputedStyle(viewport).display === 'contents' ? document.querySelector('[data-shell-pinned-slot]')! : viewport).getBoundingClientRect()
        return {
          availableWidth: available.width, width: content.width,
          leftGap: content.left - available.left, rightGap: available.right - content.right,
          documentWidth: document.documentElement.scrollWidth,
          scrollerWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth,
          clearance: bottom.top - last.bottom, pinnedLeft: pinned.left, columnLeft: content.left,
          pinnedWidth: pinned.width, bottom: bottom.bottom,
        }
      })
      if (width < 1024) expect(bounds.width).toBe(Math.min(width, 740))
      else expect(bounds.width).toBeLessThanOrEqual(740)
      expect(Math.abs(bounds.leftGap - bounds.rightGap)).toBeLessThanOrEqual(1)
      expect(bounds.documentWidth).toBe(width)
      expect(bounds.scrollerWidth).toBe(bounds.clientWidth)
      if (width < 1024) {
        expect(bounds.pinnedLeft).toBe(0)
        expect(bounds.pinnedWidth).toBe(width)
      } else {
        expect(bounds.pinnedLeft).toBe(bounds.columnLeft)
        expect(bounds.pinnedWidth).toBe(bounds.width)
      }
      expect(bounds.clearance).toBeGreaterThanOrEqual(width < 1024 ? 95 : 31)
      expect(bounds.bottom).toBeLessThanOrEqual(height)
    } finally { await page.close() }
  })

  it.each([412, 1023, 1024, 1352])('clears navigation without reserving composer space at %ipx', async (width) => {
    const { container } = render(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={[]} activeId="calendario" navLabel="Navigation"
      tabBar={<nav style={{ height: 64 }}>Tabs</nav>}>
      <div style={{ height: 1600 }}>Long destination</div>
    </ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        scroller.scrollTop = scroller.scrollHeight
        const bottom = document.querySelector('[data-shell-bottom]')!.getBoundingClientRect()
        const last = scroller.lastElementChild!.getBoundingClientRect()
        return {
          padding: parseFloat(getComputedStyle(scroller).paddingBottom),
          clearance: bottom.top - last.bottom,
          bottomHeight: bottom.height,
          bottom: bottom.bottom,
          pinnedCount: document.querySelectorAll('[data-shell-pinned-slot]').length,
        }
      })
      expect(geometry.pinnedCount).toBe(0)
      expect(geometry.padding).toBe(32)
      expect(geometry.clearance).toBeCloseTo(32, 0)
      expect(geometry.bottomHeight).toBe(width < 1024 ? 64 : 0)
      expect(geometry.bottom).toBe(915)
    } finally { await page.close() }
  })

  it.each([
    { width: 1352, height: 706, left: 422 }, { width: 1440, height: 900, left: 466 },
    { width: 1100, height: 706, left: 296 }, { width: 840, height: 915, left: 0 },
    { width: 412, height: 915, left: 0 },
  ])('fills the conversation column at $width by $height', async ({ width, height, left }) => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: width >= 1024, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
    const { container } = render(<ShellWide items={[]} activeId="hoje" navLabel="Navigation"
      astraRow={{ label: en.chat.title, onOpen: vi.fn() }} conversationOpen
      conversation={<div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ minHeight: 56 }}>Header</div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}><div style={{ height: 1600 }}>Thread</div></div>
        <Composer state="idle" value="" words={en.shell.composer} suggestions={[]} onChangeValue={vi.fn()} onSend={vi.fn()} />
      </div>} conversationLabel="Conversation" tabBar={<nav style={{ height: 80 }}>Tabs</nav>}>
      <h1>Today</h1>
    </ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const column = document.querySelector('[data-shell-column]')!.getBoundingClientRect()
        const layer = document.querySelector('[data-shell-conversation]')!.getBoundingClientRect()
        const composer = document.querySelector('[data-shell-conversation] [data-composer-root]')!.getBoundingClientRect()
        const scroller = document.querySelector('[data-shell-scroller]')!
        return { left: layer.left, right: layer.right, top: layer.top, bottom: layer.bottom,
          columnLeft: column.left, columnRight: column.right, columnTop: column.top + parseFloat(getComputedStyle(document.querySelector('[data-shell-column]')!).paddingTop),
          composerBottom: composer.bottom, visible: getComputedStyle(scroller).visibility,
          panelCount: document.querySelectorAll('[data-shell-conversation="panel"]').length,
          inert: scroller.closest('[inert]') !== null,
          bottomHit: !!document.elementFromPoint(layer.left + layer.width / 2, innerHeight - 40)?.closest('[data-shell-conversation]') }
      })
      expect(geometry.panelCount).toBe(0)
      expect(geometry.left).toBeCloseTo(left, 1)
      expect(geometry.left).toBeCloseTo(width < 1024 ? 0 : geometry.columnLeft, 1)
      expect(geometry.right).toBeCloseTo(width < 1024 ? width : geometry.columnRight, 1)
      expect(geometry.top).toBe(width >= 1024 ? geometry.columnTop : 0)
      expect(geometry.bottom).toBe(height)
      expect(geometry.composerBottom).toBe(height)
      expect(geometry.visible).toBe('hidden')
      expect(geometry.inert).toBe(true)
      expect(geometry.bottomHit).toBe(true)
    } finally { await page.close(); vi.unstubAllGlobals() }
  })

})
