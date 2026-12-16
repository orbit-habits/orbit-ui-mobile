vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import type { Locator, Page } from '@playwright/test'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit, createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { SMALL_PILL_VISIBLE_MIN, SPACING } from '@orbit/shared/theme'
import { readExpandedControlGeometry } from '@/e2e/layout/expanded-control-geometry'
import { formatAPIDate, formatLocaleDayMonth } from '@orbit/shared/utils'
import { HabitViewSwitch } from '@/components/today/habit-view-switch'
import { TodayAstra } from '@/components/today/today-astra'
import { HabitRow } from '@/components/habits/habit-row'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { TodayDateControl } from '@/app/(app)/today-shell'
import { CalendarOptions } from '@/app/(app)/calendar/_components/calendar-options'
import { RootNotificationHeader } from '@/components/navigation/root-notification-header'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ShellWide } from '@/components/shell/shell-wide'
import { DestinationShell } from '@/components/shell/destination-shell'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import * as Menu from '@/components/ui/dropdown-menu'
import { useUIStore } from '@/stores/ui-store'
import { useShellStore } from '@/stores/shell-store'
import { measureSplitSegmentWords, mountMeasuredSegmentedControls } from '@/__tests__/support/segmented-control-geometry'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useParams: () => ({}), useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 25 }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: null }) }))
vi.mock('@/hooks/use-proactive-item', () => ({
  useProactiveItem: () => ({ item: createMockProactiveItem({ text: 'Sua rotina mudou. Vamos conversar?' }), openItem: vi.fn() }),
}))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null }))
vi.mock('@/components/ui/update-available-banner', () => ({ UpdateAvailableBanner: () => null }))

const noop = () => {}
const props = {
  menuHeading: ptBr.common.options,
  dayName: 'Quarta-feira', shortDayName: 'Qua.', numericDate: '8 abr.', isTodaySelected: false, nextDisabled: false,
  previousLabel: ptBr.dates.previousDay, nextLabel: ptBr.dates.nextDay,
  goToTodayLabel: ptBr.dates.goToToday, moreLabel: ptBr.habits.listOptions, searchLabel: ptBr.habits.search.title,
  selectLabel: ptBr.common.select, collapseLabel: ptBr.habits.collapseAll, allCollapsed: false,
  refreshLabel: ptBr.habits.refresh, completedLabel: ptBr.habits.showCompleted, showCompleted: false, isFetching: false,
  onGoToPreviousDay: noop, onGoToToday: noop, onGoToNextDay: noop, onSearch: noop,
  onToggleSelect: noop, onToggleCollapse: noop, onRefresh: noop, onToggleCompleted: noop,
}

type TypeLabelRect = { left: number; right: number; top: number; bottom: number }

function assertTypeLabelBounds(type: {
  row: TypeLabelRect
  body: TypeLabelRect
  typeLines: TypeLabelRect[]
  wordLineCounts: number[]
  paintedControls: TypeLabelRect[]
}) {
  expect(type.wordLineCounts.every((count) => count === 1), 'type words stay intact').toBe(true)
  for (const line of type.typeLines) {
    for (const clip of [type.row, type.body]) {
      expect(line.left - clip.left, 'type leading breathing room').toBeGreaterThanOrEqual(4)
      expect(clip.right - line.right, 'type trailing breathing room').toBeGreaterThanOrEqual(4)
      expect(line.top - clip.top, 'type top breathing room').toBeGreaterThanOrEqual(4)
      expect(clip.bottom - line.bottom, 'type bottom breathing room').toBeGreaterThanOrEqual(4)
    }
    for (const paint of type.paintedControls) expect(Math.max(paint.left - line.right, line.left - paint.right,
      paint.top - line.bottom, line.top - paint.bottom), 'type clears visible control paint').toBeGreaterThanOrEqual(4)
  }
}

function assertSupportingTypeStack(type: {
  row: TypeLabelRect
  body: TypeLabelRect
  bounds: TypeLabelRect
  title: TypeLabelRect
  heading: TypeLabelRect | null
  metadata: TypeLabelRect | null
  count: number
  inHeading: boolean
}, textScale: number) {
  expect(type.count).toBe(1)
  expect(type.inHeading).toBe(false)
  expect(type.bounds.left).toBeCloseTo(type.title.left, 1)
  if (textScale !== 2) return
  expect(type.body).toEqual(type.row)
  expect(type.bounds.top - type.heading!.bottom).toBeCloseTo(4, 1)
  expect(type.row.bottom - (type.metadata ?? type.bounds).bottom).toBeCloseTo(8, 1)
  if (type.metadata) expect(type.bounds.top).toBeCloseTo(type.metadata.top, 1)
}

function assertHeaderControls(controls: { left: number; right: number; top: number; bottom: number; width: number; height: number; targetWidth?: number; targetHeight?: number }[], width: number, scale: number) {
  for (const [index, control] of controls.entries()) {
    expect(control.left).toBeGreaterThanOrEqual(16)
    expect(control.right).toBeLessThanOrEqual(width - 16)
    expect(control.targetWidth ?? control.width).toBeGreaterThanOrEqual(48)
    expect(control.targetHeight ?? control.height).toBeGreaterThanOrEqual(48)
    if (index > 0) {
      const previous = controls[index - 1]!
      if (control.top >= previous.bottom) expect(control.top - previous.bottom).toBeGreaterThanOrEqual(4)
      else expect(control.left - previous.right).toBeGreaterThanOrEqual(4)
    }
  }
  const centers = controls.map((control) => (control.top + control.bottom) / 2)
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1)
  if (scale === 1) expect(controls[0]!.top + controls[0]!.height / 2).toBeCloseTo(centers[0]!, 0)
}

function assertIndentedCardBounds(cards: { right: number; top: number; bottom: number; width: number }[], width: number) {
  for (const [index, card] of cards.entries()) {
    const inset = index === 2 ? SPACING.s16 : 0
    expect(card.width).toBe(width - 2 * SPACING.s16 - inset)
    expect(card.right).toBe(width - SPACING.s16)
    if (index > 0) expect(card.top - cards[index - 1]!.bottom).toBe(index === 1 ? SPACING.s12 : SPACING.s8)
  }
}

async function expectHeaderFillClearance(page: Page, control: Locator, content: Locator, mode: 'dark' | 'light') {
  const background = mode === 'dark' ? 'rgba(250, 250, 250, 0.13)' : 'rgba(9, 9, 11, 0.11)'
  for (const state of ['hover', 'press'] as const) {
    await control.hover()
    if (state === 'press') await page.mouse.down()
    try {
      await expect.poll(() => control.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(background)
      const fill = await control.boundingBox()
      const next = await content.boundingBox()
      expect(fill!.width).toBeGreaterThanOrEqual(SMALL_PILL_VISIBLE_MIN)
      expect(fill!.height).toBeGreaterThanOrEqual(SMALL_PILL_VISIBLE_MIN)
      const target = await control.evaluate(readExpandedControlGeometry)
      expect(target.width).toBeGreaterThanOrEqual(48)
      expect(target.height).toBeGreaterThanOrEqual(48)
      expect(target.edgeHits).toEqual([true, true, true, true])
      expect(next!.y - fill!.y - fill!.height).toBeGreaterThanOrEqual(24)
    } finally {
      await page.mouse.move(0, 914)
      await page.mouse.up()
    }
  }
}

describe('Hoje header geometry', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (next) => { launch = next; browser = await next }, {
    ignoreDefaultArgs: ['--hide-scrollbars'],
  })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    for (const [family, font] of [
      ['Space Grotesk', '@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf'],
      ['Geist', '@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf'],
      ['Geist Mono', '@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf'],
    ] as const) {
      stylesheet += `@font-face { font-family: '${family}'; src: url(data:font/ttf;base64,${readFileSync(require.resolve(font)).toString('base64')}); font-weight: 100 900; }`
    }
    stylesheet += ':root { --font-display: "Space Grotesk"; --font-sans: "Geist"; --font-mono: "Geist Mono"; }'
  })
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each([412, 1352].flatMap((width) => (['dark', 'light'] as const).map((mode) => ({ width, mode }))))(
    'separates destination interaction fills from following content at $width in $mode', async ({ width, mode }) => {
      const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
      const surfaces = [
        <TodayDateControl key="today" {...props} isTodaySelected beforeDate={<TodayAstra today={formatAPIDate(new Date())} isTodaySelected suppressed={false} />} />,
        <CalendarOptions key="calendar" />,
        <RootNotificationHeader key="progress" />,
        <RootNotificationHeader key="profile" />,
      ]
      try {
        for (const [index, surface] of surfaces.entries()) {
          const { container, unmount } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}>
            <DestinationShell onCreate={noop}>{surface}<div data-first-content="" style={{ height: 48 }} /></DestinationShell>
          </NextIntlClientProvider>)
          const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
          await page.setContent(`<style>${stylesheet}:root{${variables}}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
          unmount()
          await page.evaluate((theme) => { document.documentElement.className = theme }, mode)
          const content = page.locator(index === 0 ? '.today-astra-line' : '[data-first-content]')
          await expect.poll(() => content.count()).toBe(1)
          const controls = page.locator('[data-today-header-actions] button, [data-testid="calendar-shell-header"] button, [data-root-notification-header] button')
          let inspected = 0
          for (const control of (await controls.all()).reverse()) {
            if (!await control.isVisible()) continue
            inspected += 1
            await expectHeaderFillClearance(page, control, content, mode)
          }
          expect(inspected).toBe(width < 1024 ? [4, 3, 2, 2][index] : [2, 1, 0, 0][index])
          if (width >= 1024) {
            const bell = page.locator('[data-shell-sidebar] button[aria-label^="' + ptBr.notifications.bell + '"]')
            const next = page.locator('[data-shell-sidebar] [data-shell-search]')
            await expectHeaderFillClearance(page, bell, next, mode)
          }
        }
      } finally { await page.close() }
    },
  )

  it.each([412, 1024, 1280])('keeps scoped search in the destination header at %i pixels', async (width) => {
    const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}>
      <DestinationShell onCreate={noop}><TodayDateControl {...props} isTodaySelected beforeDate={<HabitViewSwitch value="today" onChange={noop} />} /></DestinationShell>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
      const scopedSearch = page.locator('[data-today-header-actions]').getByRole('button', { name: props.searchLabel })
      expect(await scopedSearch.count()).toBe(1)
      expect(await scopedSearch.isVisible()).toBe(true)
      const bounds = await scopedSearch.boundingBox()
      expect(bounds?.width).toBeGreaterThanOrEqual(48)
      expect(bounds?.height).toBeGreaterThanOrEqual(48)
      if (width >= 1024) expect(await page.locator('[data-shell-sidebar]').getByRole('button', { name: ptBr.nav.search }).isVisible()).toBe(true)
    } finally { await page.close() }
  })

  it.each([1024, 1280].flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale }))))(
    'retains the exact sidebar search name across habit views in $locale at $width', async ({ width, locale }) => {
      const words = locale === 'en' ? en : ptBr
      function HabitViewHeader() {
        const activeView = useUIStore((state) => state.activeView)
        const setActiveView = useUIStore((state) => state.setActiveView)
        return <TodayDateControl {...props} showDate={activeView === 'today'}
          beforeDate={<HabitViewSwitch value={activeView} onChange={setActiveView} />} />
      }
      useUIStore.setState({ activeView: 'today' })
      const rendered = render(<NextIntlClientProvider locale={locale} messages={words}>
        <DestinationShell onCreate={noop}><HabitViewHeader /></DestinationShell>
      </NextIntlClientProvider>)
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        for (const label of [words.habits.viewToday, words.habits.viewAll, words.habits.viewGeneral]) {
          fireEvent.click(within(rendered.container).getByRole('radio', { name: label }))
          expect(within(rendered.container).getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true')
          await page.setContent(`<style>${stylesheet}</style>${rendered.container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
          const search = page.locator('[data-shell-sidebar]').getByRole('button', { name: words.nav.search, exact: true })
          expect(await search.count()).toBe(1)
          expect(await search.isVisible()).toBe(true)
          const bounds = await search.boundingBox()
          expect(bounds?.width).toBeGreaterThanOrEqual(48)
          expect(bounds?.height).toBeGreaterThanOrEqual(48)
          useShellStore.setState({ paletteOpen: false })
          const sidebar = rendered.container.querySelector<HTMLElement>('[data-shell-sidebar]')!
          fireEvent.click(within(sidebar).getByRole('button', { name: words.nav.search }))
          expect(useShellStore.getState().paletteOpen).toBe(true)
        }
      } finally {
        rendered.unmount()
        useUIStore.setState({ activeView: 'today' })
        useShellStore.setState({ paletteOpen: false })
        await page.close()
      }
    },
  )

  it.each([320, 360, 384, 412, 600, 768, 840, 1024, 1352].flatMap((width) => ['en', 'pt-BR'].flatMap((locale) => [1, 2].map((scale) => ({ width, locale, scale })))))(
    'keeps all three habit view words whole in $locale at $width and scale $scale', async ({ width, locale, scale }) => {
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      const words = locale === 'en' ? en : ptBr
      try {
        await page.setContent(`<style>${stylesheet}</style>${renderToString(<NextIntlClientProvider locale={locale} messages={words}><div className="mx-auto w-full max-w-[740px]"><HabitViewSwitch value="today" onChange={noop} /></div></NextIntlClientProvider>)}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await loadAppFonts(page)
      await mountMeasuredSegmentedControls(page)
        await page.evaluate((scale) => { document.documentElement.style.fontSize = `${16 * scale}px` }, scale)
        await vi.waitFor(async () => {
          expect(await page.evaluate(measureSplitSegmentWords)).toEqual([])
          const geometry = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-habit-view-switch] [role="radio"], [data-habit-view-switch] [data-menu-trigger]')).map((radio) => {
            const span = radio.querySelector('span')!
            const range = document.createRange()
            range.selectNodeContents(span)
            const bounds = radio.getBoundingClientRect()
            const label = range.getBoundingClientRect()
            return { folded: radio.hasAttribute('data-menu-trigger'), top: bounds.top, width: bounds.width, height: bounds.height, left: bounds.left, right: bounds.right, labelLeft: label.left, labelRight: label.right, lines: new Set(Array.from(range.getClientRects()).map((rect) => rect.top)).size }
          }))
          expect(geometry).toHaveLength(geometry[0]?.folded ? 1 : 3)
          if (scale === 1) expect(geometry[0]?.folded).toBe(false)
          expect(new Set(geometry.map((radio) => radio.top)).size).toBe(1)
          for (const radio of geometry) {
            expect(radio.width).toBeGreaterThanOrEqual(48)
            expect(radio.height).toBeGreaterThanOrEqual(48)
            expect(radio.lines).toBe(1)
            expect(radio.labelLeft - radio.left).toBeGreaterThanOrEqual(8)
            expect(radio.right - radio.labelRight).toBeGreaterThanOrEqual(8)
            expect(radio.left).toBeGreaterThanOrEqual(16)
            expect(radio.right).toBeLessThanOrEqual(width - 16)
          }
        }, { timeout: 2000 })
      } finally { await page.close() }
    },
  )

  it.each([320, 412, 1352].flatMap((width) => ['today', 'calendar'].map((destination) => ({ width, destination }))))(
    'keeps the server-rendered $destination header and content in place through hydration at $width', async ({ width, destination }) => {
      const surface = destination === 'today'
        ? <div className="flex flex-col gap-6"><TodayDateControl {...props} isTodaySelected beforeDate={<p data-before-date="">Routine summary</p>} /></div>
        : <CalendarOptions />
      const shell = <NextIntlClientProvider locale="pt-BR" messages={ptBr}>
        <DestinationShell onCreate={noop}>{surface}<div data-first-content="" style={{ height: 1600 }} /></DestinationShell>
      </NextIntlClientProvider>
      const container = document.createElement('div')
      container.innerHTML = renderToString(shell)
      document.body.append(container)
      const optionsLabel = destination === 'today' ? props.moreLabel : ptBr.calendar.options
      const optionsSelector = `button[aria-label="${optionsLabel}"]`
      const contentSelector = destination === 'today' ? '[data-today-date-row]' : '[data-first-content]'
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      let root: ReturnType<typeof hydrateRoot> | undefined
      const recoverableError = vi.fn()
      try {
        const firstOptions = container.querySelector(optionsSelector)
        const firstBell = container.querySelector(`[data-shell-column] button[aria-label^="${ptBr.notifications.bell}"]`)
        expect(container.querySelectorAll(optionsSelector)).toHaveLength(1)
        expect(container.querySelectorAll(`[data-shell-column] button[aria-label^="${ptBr.notifications.bell}"]`)).toHaveLength(1)
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await page.evaluate(() => document.fonts.ready)
        const headerInset = () => page.locator(optionsSelector).evaluate((element) => {
          const row = element.closest('[data-today-header-actions], [data-testid="calendar-shell-header"]')!
          const column = row.closest('[data-shell-column]')!
          return row.getBoundingClientRect().top - column.getBoundingClientRect().top
        })
        expect(await headerInset()).toBe(width < 1024 ? 0 : 32)
        const firstTop = await page.locator(contentSelector).evaluate((element) => element.getBoundingClientRect().top)
        const noticeTop = destination === 'today' ? await page.locator('[data-before-date]').evaluate((element) => element.getBoundingClientRect().top) : null
        expect((await page.locator(optionsSelector).boundingBox())?.height).toBeGreaterThanOrEqual(48)
        if (firstOptions instanceof HTMLElement) firstOptions.focus()
        await act(async () => { root = hydrateRoot(container, shell, { onRecoverableError: recoverableError }) })
        expect(document.activeElement).toBe(firstOptions)
        expect(recoverableError).not.toHaveBeenCalled()
        expect.soft(container.querySelector(optionsSelector), 'options survive hydration without remounting').toBe(firstOptions)
        expect.soft(container.querySelector(`[data-shell-column] button[aria-label^="${ptBr.notifications.bell}"]`), 'bell survives hydration without remounting').toBe(firstBell)
        expect(container.querySelectorAll(optionsSelector)).toHaveLength(1)
        expect(container.querySelector(optionsSelector)?.closest('[data-shell-header]')).not.toBeNull()
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await page.evaluate(() => document.fonts.ready)
        expect(await headerInset()).toBe(width < 1024 ? 0 : 32)
        const hydratedTop = await page.locator(contentSelector).evaluate((element) => element.getBoundingClientRect().top)
        expect(hydratedTop).toBeCloseTo(firstTop, 1)
        if (noticeTop !== null) expect(await page.locator('[data-before-date]').evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(noticeTop, 1)
      } finally {
        await act(async () => root?.unmount())
        container.remove()
        await page.close()
      }
    },
  )

  it.each([320, 412, 600, 840].flatMap((width) => [1, 2].map((textScale) => ({ width, textScale }))))(
    'keeps all four bells aligned with short and overflowing content at $width px and $textScale text scale', async ({ width, textScale }) => {
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    const surfaces = [<TodayDateControl key="today" {...props} isTodaySelected />, <CalendarOptions key="calendar" />,
      <RootNotificationHeader key="progress" />, <RootNotificationHeader key="profile" />]
    const trailingEdges: number[] = []
    try {
      for (const [index, surface] of surfaces.entries()) {
        for (const contentHeight of [100, 1600, 100]) {
          const { container, unmount } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}>
            <DestinationShell onCreate={noop}>
              {surface}<div style={{ height: contentHeight }} />
            </DestinationShell>
          </NextIntlClientProvider>)
          await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
          unmount()
          await page.evaluate((scale) => { document.documentElement.style.fontSize = `${16 * scale}px` }, textScale)
          await page.keyboard.press('Tab')
          await page.getByRole('button', { name: new RegExp(`^${ptBr.notifications.bell}`) }).focus()
          const geometry = await page.evaluate((bellLabel) => {
            const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
            const bell = document.querySelector<HTMLButtonElement>(`[data-shell-column] button[aria-label^="${bellLabel}"]`)!
            const row = bell.parentElement!
            const host = row.closest<HTMLElement>('[data-shell-header], [data-shell-scroller]')!
            const bounds = bell.getBoundingClientRect()
            const focus = getComputedStyle(bell)
            const outlineWidth = Number.parseFloat(focus.outlineWidth)
            const outlineOutset = outlineWidth + Number.parseFloat(focus.outlineOffset)
            const viewport = host.getBoundingClientRect()
            return { right: bounds.right, width: bounds.width, height: bounds.height,
              gutter: scroller.offsetWidth - scroller.clientWidth,
              pinned: host.hasAttribute('data-shell-header'),
              overflow: scroller.scrollHeight > scroller.clientHeight,
              documentWidth: document.documentElement.scrollWidth,
              focused: bell.matches(':focus-visible'), outlineWidth,
              focusTop: bounds.top - outlineOutset, focusBottom: bounds.bottom + outlineOutset,
              viewportTop: viewport.top, viewportBottom: viewport.bottom }
          }, ptBr.notifications.bell)
          expect(geometry.overflow).toBe(contentHeight === 1600)
          expect(geometry.pinned).toBe(index < 2)
          if (geometry.pinned) {
            expect(geometry.focused).toBe(true)
            expect(geometry.outlineWidth).toBeGreaterThanOrEqual(2)
            expect(geometry.focusTop).toBeGreaterThanOrEqual(geometry.viewportTop)
            expect(geometry.focusBottom).toBeLessThanOrEqual(geometry.viewportBottom)
          }
          if (contentHeight === 1600) expect(geometry.gutter).toBeGreaterThan(0)
          expect(geometry.width).toBe(SMALL_PILL_VISIBLE_MIN)
          expect(geometry.height).toBe(SMALL_PILL_VISIBLE_MIN)
          const target = await page.getByRole('button', { name: new RegExp(`^${ptBr.notifications.bell}`) }).evaluate(readExpandedControlGeometry)
          expect(target.width).toBeGreaterThanOrEqual(48)
          expect(target.height).toBeGreaterThanOrEqual(48)
          expect(target.edgeHits).toEqual([true, true, true, true])
          expect(geometry.documentWidth).toBe(width)
          trailingEdges.push(geometry.right)
        }
      }
      expect(Math.max(...trailingEdges) - Math.min(...trailingEdges)).toBeLessThanOrEqual(0.5)
    } finally { await page.close() }
  })

  it.each([320, 360, 384, 412, 1352].flatMap((width) =>
    (['dark', 'light'] as const).flatMap((mode) => ['en', 'pt-BR'].map((locale) => ({ width, mode, locale }))),
  ))('keeps root header icons transparent until interaction at $width in $mode and $locale', async ({ width, mode, locale }) => {
    const messages = locale === 'en' ? en : ptBr
    const surfaces = width < 1024 ? [<TodayDateControl key="today" {...props} isTodaySelected />, <CalendarOptions key="calendar" />,
      <RootNotificationHeader key="progress" />, <RootNotificationHeader key="profile" />] : [
      <TodayDateControl key="today" {...props} isTodaySelected />, <CalendarOptions key="calendar" />,
      <ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} key="sidebar" items={[]} activeId="hoje" navLabel={messages.nav.today} notifications={<NotificationBell />}><div /></ShellWide>,
    ]
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      for (const surface of surfaces) {
        const { container, unmount } = render(<NextIntlClientProvider locale={locale} messages={messages}>{surface}</NextIntlClientProvider>)
        const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value};`).join('')
        await page.setContent(`<!doctype html><style>${stylesheet}:root{${variables}}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        unmount()
        await page.evaluate((theme) => { document.documentElement.className = theme }, mode)
        const controls = page.locator('[data-today-header-actions] button, [data-testid="calendar-shell-header"] button, [data-root-notification-header] button, [data-shell-sidebar] button[aria-label^="' + messages.notifications.bell + '"]')
        let inspected = 0
        const ordered = await controls.all()
        for (const control of ordered.reverse()) {
          if (!await control.isVisible()) continue
          inspected += 1
          const measure = () => control.evaluate((element) => {
            const style = getComputedStyle(element)
            const bounds = element.getBoundingClientRect()
            return { background: style.backgroundColor, radius: style.borderRadius, width: bounds.width, height: bounds.height }
          })
          expect(await measure()).toMatchObject({ background: 'rgba(0, 0, 0, 0)' })
          const fill = mode === 'dark' ? 'rgba(250, 250, 250, 0.13)' : 'rgba(9, 9, 11, 0.11)'
          await control.hover()
          await expect.poll(async () => (await measure()).background).toBe(fill)
          const hovered = await measure()
          expect(hovered.width).toBeGreaterThanOrEqual(SMALL_PILL_VISIBLE_MIN)
          expect(hovered.height).toBeGreaterThanOrEqual(SMALL_PILL_VISIBLE_MIN)
          expect(Number.parseFloat(hovered.radius)).toBeGreaterThanOrEqual(hovered.height / 2)
          const target = await control.evaluate(readExpandedControlGeometry)
          expect(target.width).toBeGreaterThanOrEqual(48)
          expect(target.height).toBeGreaterThanOrEqual(48)
          expect(target.edgeHits).toEqual([true, true, true, true])
          await page.mouse.down()
          await expect.poll(async () => (await measure()).background).toBe(fill)
          await page.mouse.move(width - 1, 914)
          await expect.poll(async () => (await measure()).background).toBe(fill)
          await page.mouse.up()
          await control.evaluate((element) => {
            const start = document.createElement('span')
            start.tabIndex = 0
            start.style.position = 'absolute'
            element.before(start)
            start.focus()
          })
          await page.keyboard.press('Tab')
          expect(await control.evaluate((element) => element === document.activeElement)).toBe(true)
          await control.evaluate((element) => element.previousElementSibling?.remove())
          if ((await control.getAttribute('aria-label'))?.startsWith(messages.notifications.bell)) {
            await expect.poll(async () => (await measure()).background).toBe('rgba(0, 0, 0, 0)')
            expect(await control.evaluate((element) => Number.parseFloat(getComputedStyle(element).outlineWidth))).toBeGreaterThanOrEqual(2)
          }
          await control.evaluate((element) => (element as HTMLElement).blur())
          await expect.poll(async () => (await measure()).background).toBe('rgba(0, 0, 0, 0)')
        }
        expect(inspected).toBeGreaterThan(0)
      }
    } finally { await page.close() }
  })

  it.each([320, 384, 600].flatMap((width) => [1, 2].flatMap((textScale) => [false, true].map((selectMode) => ({ width, textScale, selectMode })))))(
    'shares content edges within each indented card depth at $width with $textScale text scale, selecting=$selectMode', async ({ width, textScale, selectMode }) => {
      document.documentElement.style.fontSize = `${16 * textScale}px`
      const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}>
        <TodayAstra today={formatAPIDate(new Date())} isTodaySelected suppressed={false} />
        <TodayDateControl {...props} isTodaySelected />
        <div style={{ paddingInline: 16, display: 'flex', flexDirection: 'column', gap: SPACING.s12 }}>
          {[['Leaf'], ['Parent', 'Child']].map((titles) => <div className="habit-panel" key={titles[0]}>
            {titles.map((title) => <HabitRow key={title} habit={createMockHabit({ title: `${title} habit with a long name that needs more than one line` })} structuralColumn selectMode={selectMode}
              depth={title === 'Child' ? 1 : 0} hasChildren={title === 'Parent'}
              childProgress={title === 'Parent' ? { done: 0, total: 2 } : undefined}
              meta={title === 'Parent' ? ['0 de 2'] : []}
              actions={{ onEdit: noop, onToggleExpand: noop, onToggleSelection: noop }} />)}
          </div>)}
        </div>
      </NextIntlClientProvider>)
      expect(container.querySelectorAll('[data-habit-row-heading]')).toHaveLength(textScale === 2 ? 3 : 0)
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await page.evaluate(async (scale) => {
          document.documentElement.style.fontSize = `${16 * scale}px`
          const labels = document.querySelectorAll<HTMLElement>('[data-habit-row-body] > span > span, [data-personal-text-content] > span > span, .today-astra-sentence')
          for (const label of labels) {
            const size = Number.parseFloat(getComputedStyle(label).fontSize)
            label.style.fontSize = `${size * scale}px`
          }
          await document.fonts.ready
        }, textScale)
        const geometry = await page.evaluate(() => {
          const date = document.querySelector('[data-today-date-row] [aria-disabled]')!
          const sentence = document.querySelector('.today-astra-sentence')!
          const rows = Array.from(document.querySelectorAll('[data-testid="habit-row"]'))
          const parent = rows[1]!
          const progress = parent.querySelector('[data-habit-row-meta]')!
          const progressText = document.createRange()
          progressText.selectNodeContents(progress)
          const title = parent.querySelector('[data-personal-text]')!
          const titleText = document.createRange()
          titleText.selectNodeContents(title)
          const firstTitleLine = titleText.getClientRects()[0]!
          const body = parent.querySelector<HTMLButtonElement>('[data-habit-row-body]')!
          const rowBounds = parent.getBoundingClientRect()
          const bodyBounds = body.getBoundingClientRect()
          const progressBounds = progress.getBoundingClientRect()
          const progressTarget = document.elementFromPoint(progressBounds.left + progressBounds.width / 2, progressBounds.top + progressBounds.height / 2)?.closest('button')
          return {
            primaryTarget: { progress: progressTarget === body, width: bodyBounds.width, height: bodyBounds.height,
              rowWidth: rowBounds.width, rowHeight: rowBounds.height, radius: getComputedStyle(body).borderRadius },
            progress: { width: progressText.getBoundingClientRect().width, available: progress.getBoundingClientRect().width,
              top: progress.getBoundingClientRect().top, titleBottom: title.getBoundingClientRect().bottom },
            supporting: Boolean(parent.querySelector('[data-habit-row-heading]')),
            types: rows.map((row) => {
              const type = row.querySelector<HTMLElement>('[data-habit-row-type]')!
              const bounds = type.getBoundingClientRect()
              const text = document.createRange()
              text.selectNodeContents(type)
              const paint = getComputedStyle(type)
              const box = (node: Element) => { const rect = node.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } }
              const element = row
              const typeText = text
              const typeLines = Array.from(text.getClientRects(), (rect) => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }))
              const wordLineCounts = Array.from(type.textContent!.matchAll(/\S+/gu), (match) => {
                const word = typeText.cloneRange()
                word.setStart(type.firstChild!, match.index)
                word.setEnd(type.firstChild!, match.index + match[0].length)
                return Array.from(word.getClientRects()).filter((rect) => rect.width > 0).length
              })
              const paintedControls = Array.from(element.querySelectorAll('[data-habit-row-control]')).flatMap((control) => {
                const style = getComputedStyle(control)
                const painted = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent' || style.boxShadow !== 'none'
                return (painted ? [control] : Array.from(control.querySelectorAll('[data-habit-check], svg'))).filter((node) => {
                  for (let owner: Element | null = node; owner; owner = owner.parentElement) {
                    const paint = getComputedStyle(owner)
                    if (paint.display === 'none' || paint.visibility === 'hidden' || Number(paint.opacity) === 0) return false
                  }
                  return node.getBoundingClientRect().width > 0
                }).map(box)
              })
              const heading = row.querySelector('[data-habit-row-heading]')
              const title = row.querySelector('[data-personal-text]')!
              const metadata = row.querySelector('[data-habit-row-meta]')
              return { row: box(row), body: box(row.querySelector('[data-habit-row-body]')!), bounds: box(type), title: box(title), heading: heading && box(heading), metadata: metadata && box(metadata),
                count: row.querySelectorAll('[data-habit-row-type]').length, inHeading: Boolean(heading?.contains(type)),
                typeLines, wordLineCounts, paintedControls, text: type.textContent, width: text.getBoundingClientRect().width, available: bounds.width, height: bounds.height, ellipsis: paint.textOverflow, clamp: paint.webkitLineClamp, whiteSpace: paint.whiteSpace, scrollWidth: type.scrollWidth, clientWidth: type.clientWidth, scrollHeight: type.scrollHeight, clientHeight: type.clientHeight }
            }),
            parentControls: Array.from(parent.querySelectorAll('[data-habit-row-control]')).map((control) => {
              const bounds = control.getBoundingClientRect()
              const action = body.closest('[data-personal-text-action]') ?? body
              const wrapper = action.nextElementSibling!.getBoundingClientRect()
              const centerX = bounds.left + bounds.width / 2
              return { top: bounds.top, bottom: bounds.bottom, firstLineCenter: (firstTitleLine.top + firstTitleLine.bottom) / 2,
                controlHit: document.elementFromPoint(centerX, bounds.top + bounds.height / 2)?.closest('[data-habit-row-control]') === control,
                emptyBandHeight: wrapper.bottom - bounds.bottom,
                emptyBandHitsBody: document.elementFromPoint(centerX, (bounds.bottom + wrapper.bottom) / 2)?.closest('button') === body }
            }),
            dateCenter: date.getBoundingClientRect().left + date.getBoundingClientRect().width / 2,
            contentEdges: [sentence, ...rows.map((row) => (row.querySelector('[data-habit-row-heading] > div') ?? row.querySelector('[data-habit-row-body] > div, [data-personal-text-content] > div'))!)].map((element) => element.getBoundingClientRect().left),
            insetEdges: rows.map((row) => row.getBoundingClientRect().left),
            cardBounds: rows.map((row) => {
              const { left, right, top, bottom, width } = row.getBoundingClientRect()
              return { left, right, top, bottom, width }
            }),
            wellInsets: rows.map((row) => {
              const body = row.querySelector('[data-habit-row-body]')!
              const content = row.querySelector('[data-personal-text-content]') ?? body
              const well = content.querySelector('[data-habit-row-heading] > span > span, :scope > span > span')!
              return well.getBoundingClientRect().left - body.getBoundingClientRect().left
            }),
            leafBody: rows[0]!.querySelector('[data-habit-row-body]')!.getBoundingClientRect().left,
            leafDisclosure: rows[0]!.querySelector('[data-habit-row-control="disclosure"]') !== null,
            overflow: document.documentElement.scrollWidth,
            rowHeights: rows.map((row) => row.getBoundingClientRect().height),
            controls: rows.flatMap((row) => Array.from(row.querySelectorAll('button:not([aria-disabled])')).map((button) => {
              const bounds = button.getBoundingClientRect()
              return { left: bounds.left, right: bounds.right, width: bounds.width, height: bounds.height }
            })),
          }
        })
        expect(geometry.primaryTarget.progress).toBe(true)
        if (textScale === 2) {
          expect(geometry.primaryTarget.width).toBe(geometry.primaryTarget.rowWidth)
          expect(geometry.primaryTarget.height).toBe(geometry.primaryTarget.rowHeight)
          expect(geometry.primaryTarget.radius).toBe('20px')
        }
        expect(geometry.progress.width).toBeLessThanOrEqual(geometry.progress.available)
        expect(geometry.progress.top).toBeGreaterThanOrEqual(geometry.progress.titleBottom)
        expect(geometry.supporting).toBe(textScale === 2)
        for (const type of geometry.types) {
          assertSupportingTypeStack(type, textScale)
          expect(type.text).toBe(ptBr.habits.form.typeHabit)
          expect(type.height).toBeGreaterThan(0)
          expect(type.width).toBeLessThanOrEqual(type.available)
          expect(type.ellipsis).not.toBe('ellipsis')
          expect(type.clamp).toBe('none')
          expect(type.whiteSpace).toBe('nowrap')
          expect(type.scrollWidth).toBeLessThanOrEqual(type.clientWidth)
          expect(type.scrollHeight).toBeLessThanOrEqual(type.clientHeight)
          assertTypeLabelBounds(type)
        }
        if (textScale === 2) for (const control of geometry.parentControls) {
          expect(control.top).toBeLessThanOrEqual(control.firstLineCenter)
          expect(control.bottom).toBeGreaterThan(control.firstLineCenter)
          expect(control.controlHit).toBe(true)
          expect(control.emptyBandHeight).toBeGreaterThan(0)
          expect(control.emptyBandHitsBody).toBe(true)
        }
        for (const inset of geometry.wellInsets) expect(inset).toBe(SPACING.s8)
        expect(geometry.leafDisclosure).toBe(false)
        expect(geometry.leafBody).toBe(16)
        expect(geometry.insetEdges).toEqual([16, 16, 16 + SPACING.s16])
        assertIndentedCardBounds(geometry.cardBounds, width)
        expect(geometry.dateCenter).toBeCloseTo(width / 2, 0)
        expect(geometry.contentEdges.slice(0, 3)).toEqual([84, 84, 84])
        expect(geometry.contentEdges.slice(3)).toEqual([100])
        expect(geometry.overflow).toBeLessThanOrEqual(width)
        expect(geometry.rowHeights.every((height) => height >= 52)).toBe(true)
        if (textScale === 2) expect(geometry.rowHeights.every((height) => height > 68)).toBe(true)
        for (const control of geometry.controls) {
          expect(control.left).toBeGreaterThanOrEqual(16)
          expect(control.right).toBeLessThanOrEqual(width - 16)
          expect(control.width).toBeGreaterThanOrEqual(48)
          expect(control.height).toBeGreaterThanOrEqual(48)
        }
      } finally { document.documentElement.style.removeProperty('font-size'); await page.close() }
    },
  )

  it.each([320, 600].flatMap((width) => [1, 2].map((textScale) => ({ width, textScale }))))(
    'keeps the hidden skip link clear of Hoje actions at $width with $textScale text scale', async ({ width, textScale }) => {
      const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}>
        <DestinationShell onCreate={noop}><TodayDateControl {...props} isTodaySelected /></DestinationShell>
      </NextIntlClientProvider>)
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await page.evaluate(async (scale) => { document.documentElement.style.fontSize = `${16 * scale}px`; await document.fonts.ready }, textScale)
        const skip = page.getByRole('link', { name: ptBr.common.skipToContent })
        const options = page.getByRole('button', { name: props.moreLabel })
        expect(await skip.getAttribute('href')).toBe('#orbit-main')
        expect(await options.evaluate((element) => {
          const bounds = element.getBoundingClientRect()
          return element.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2))
        })).toBe(true)
        expect(await skip.evaluate((element) => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0)
        await page.keyboard.press('Tab')
        expect(await skip.evaluate((element) => document.activeElement === element)).toBe(true)
        const focused = await skip.evaluate((element) => {
          const bounds = element.getBoundingClientRect()
          return { top: bounds.top, bottom: bounds.bottom,
            hit: element.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)) }
        })
        expect(focused.top).toBe(16 * textScale)
        expect(focused.bottom).toBeLessThanOrEqual(915)
        expect(focused.hit).toBe(true)
        await page.keyboard.press('Tab')
        expect(await skip.evaluate((element) => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0)
      } finally { await page.close() }
    },
  )

  it.each([412, 1352].flatMap((width) => ['dark', 'light'].map((mode) => ({ width, mode }))))(
    'keeps the first Hoje scroller control ring complete at $width in $mode', async ({ width, mode }) => {
      const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}>
        <DestinationShell onCreate={noop}><TodayDateControl {...props} isTodaySelected /></DestinationShell>
      </NextIntlClientProvider>)
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await page.evaluate((theme) => { document.documentElement.className = theme }, mode)
        const previous = page.locator('main[data-shell-scroller] button').first()
        expect(await previous.getAttribute('aria-label')).toBe(props.previousLabel)
        await previous.focus()
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Tab')
        const ring = await previous.evaluate((element) => {
          const style = getComputedStyle(element)
          const extent = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset)
          const bounds = element.getBoundingClientRect()
          const clippedBy: string[] = []
          for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
            const ancestorStyle = getComputedStyle(ancestor)
            const clip = ancestor.getBoundingClientRect()
            if ((ancestorStyle.overflowY !== 'visible' && (bounds.top - extent < clip.top || bounds.bottom + extent > clip.bottom))
              || (ancestorStyle.overflowX !== 'visible' && (bounds.left - extent < clip.left || bounds.right + extent > clip.right))) {
              clippedBy.push(ancestor.outerHTML.split('>')[0]!)
            }
          }
          return { focused: document.activeElement === element, width: Number.parseFloat(style.outlineWidth), clippedBy }
        })
        expect(ring.focused).toBe(true)
        expect(ring.width).toBeGreaterThanOrEqual(2)
        expect(ring.clippedBy).toEqual([])
      } finally { await page.close() }
    },
  )

  it.each(['anchored', 'sheet'] as const)('keeps %s menu rows at their presentation minimum', async (presentation) => {
    const menuPresentation = presentation === 'sheet' ? { presentation } : { presentation, anchorRef: createRef<HTMLButtonElement>() }
    render(<NextIntlClientProvider locale="en" messages={en}><Menu.Root open={true}><Menu.Trigger asChild><button type="button" aria-label="Menu trigger" /></Menu.Trigger><Menu.Content {...menuPresentation} title="Actions" items={[
      { id: 'edit', label: 'Edit', icon: 'edit' }, { id: 'delete', label: 'Delete', icon: 'trash', destructive: true },
    ]}  /></Menu.Root></NextIntlClientProvider>)
    await waitForLazyContent()
    await screen.findByRole('menu', { name: 'Actions' })
    const page = await browser.newPage({ viewport: { width: presentation === 'sheet' ? 412 : 1280, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${document.body.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
      await page.evaluate(async () => { await document.fonts.ready })
      const heights = await page.locator('[role="menuitem"]').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))
      expect(heights).toEqual(presentation === 'sheet' ? [56, 56] : [48, 48])
      const fontSizes = await page.locator('[role="menuitem"]').evaluateAll((items) => items.map((item) => Number.parseFloat(getComputedStyle(item).fontSize)))
      expect(fontSizes).toEqual([14, 14])
      await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
      const enlargedFontSizes = await page.locator('[role="menuitem"]').evaluateAll((items) => items.map((item) => Number.parseFloat(getComputedStyle(item).fontSize)))
      expect(enlargedFontSizes).toEqual([28, 28])
      const enlarged = await page.locator('[role="menuitem"]').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))
      if (presentation === 'sheet') expect(enlarged).toEqual([56, 56])
      else expect(enlarged.every((height) => height > 48)).toBe(true)
      await page.evaluate(() => { document.documentElement.style.fontSize = '48px' })
      const grown = await page.locator('[role="menuitem"]').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))
      expect(grown.every((height) => height > (presentation === 'sheet' ? 56 : 48))).toBe(true)
    } finally { await page.close() }
  })

  it.each([320, 393, 1352].flatMap((width) => (['light', 'dark'] as const).flatMap((mode) => [false, true].map((isTodaySelected) => ({ width, mode, isTodaySelected })))))(
    'keeps one padded date target and one focus indicator at $width in $mode, today=$isTodaySelected', async ({ width, mode, isTodaySelected }) => {
      const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr}>
        <TodayDateControl {...props} isTodaySelected={isTodaySelected} />
      </NextIntlClientProvider>)
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await page.evaluate(({ mode, variables }) => {
          document.documentElement.dataset.mode = mode
          for (const [property, value] of Object.entries(variables)) document.documentElement.style.setProperty(property, value)
        }, { mode, variables: resolveWebThemeVariables('orange', mode) })
        await page.evaluate(async () => { await document.fonts.ready })
        const label = page.locator('[data-today-date-row] button[aria-disabled]')
        await label.hover()
        const hovered = await label.evaluate((button) => {
          const bounds = button.getBoundingClientRect()
          const style = getComputedStyle(button)
          const numeric = getComputedStyle(button.querySelector('p:last-child')!)
          const textWidth = Math.max(...Array.from(button.querySelectorAll('p')).map((line) => {
            const range = document.createRange()
            range.selectNodeContents(line)
            return range.getBoundingClientRect().width
          }))
          return { width: bounds.width, height: bounds.height, textWidth, padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
            background: style.backgroundColor, numeric: numeric.color,
            expectedInk: style.getPropertyValue(button.getAttribute('aria-disabled') === 'true' ? '--fg-3' : '--fg-2').trim() }
        })
        expect(hovered.width, 'the date target hugs its text and inline padding').toBeLessThanOrEqual(hovered.textWidth + 16 + 1)
        expect(hovered.width).toBeGreaterThanOrEqual(48)
        expect(hovered.height).toBeGreaterThanOrEqual(48)
        expect(hovered.padding).toEqual(['4px', '8px', '4px', '8px'])
        expect(hovered.background === 'rgba(0, 0, 0, 0)').toBe(isTodaySelected)
        const expectedInk = await page.evaluate((color) => {
          const probe = document.createElement('span')
          probe.style.color = color
          document.body.append(probe)
          const resolved = getComputedStyle(probe).color
          probe.remove()
          return resolved
        }, hovered.expectedInk)
        expect(hovered.numeric).toBe(expectedInk)
        if (width >= 393) {
          const sidePoints = await label.evaluate((button) => {
            const row = button.closest('[data-today-date-row]')!
            const previous = row.querySelector('button')!.getBoundingClientRect()
            const next = row.querySelector(':scope > button:last-child')!.getBoundingClientRect()
            const bounds = button.getBoundingClientRect()
            return [(previous.right + bounds.left) / 2, (bounds.right + next.left) / 2].map((x) => ({ x, y: bounds.top + bounds.height / 2 }))
          })
          for (const point of sidePoints) {
            await label.hover()
            expect(await page.evaluate(({ x, y }) => {
              const target = document.elementFromPoint(x, y)!
              return { button: Boolean(target.closest('button')), background: getComputedStyle(target).backgroundColor }
            }, point)).toEqual({ button: false, background: 'rgba(0, 0, 0, 0)' })
            await page.mouse.move(point.x, point.y)
            expect(await label.evaluate((button) => getComputedStyle(button).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
          }
        }
        await label.hover()
        await page.mouse.down()
        expect(await label.evaluate((button) => getComputedStyle(button).backgroundColor === 'rgba(0, 0, 0, 0)')).toBe(isTodaySelected)
        await page.mouse.move(0, 914)
        await page.mouse.up()
        await page.keyboard.press('Tab')
        await label.focus()
        const focus = await label.evaluate((button) => {
          const style = getComputedStyle(button)
          return { outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle, shadow: style.boxShadow }
        })
        expect(focus).toEqual({ outlineWidth: '2px', outlineStyle: 'solid', shadow: 'none' })
      } finally { await page.close() }
    },
  )

  const headerCases = (['en', 'pt-BR'] as const).flatMap((locale) => [
    ...[320, 400, 412].flatMap((width) => [1, 2].map((scale) => ({ locale, width, scale, labelResize: false }))),
    ...[1, 2].map((scale) => ({ locale, width: 400, scale, labelResize: true })),
  ])
  it.each(headerCases)('fits both $locale rows at $width px with $scale text scale, label resize=$labelResize', async ({ locale, width, scale, labelResize }) => {
    const messages = locale === 'en' ? en : ptBr
    const dayName = locale === 'en' ? 'Tuesday' : 'Terça-feira'
    const shortDayName = locale === 'en' ? 'Tue' : 'Ter.'
    const { container } = render(<NextIntlClientProvider locale={locale} messages={messages}><TodayDateControl {...props}
      dayName={dayName} shortDayName={shortDayName} /></NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
      await page.evaluate(async ({ textScale, labelsOnly }) => {
        await document.fonts.ready
        if (labelsOnly) {
          const labels = document.querySelectorAll<HTMLElement>('[data-today-date-row] p')
          labels[0]!.style.fontSize = `${22 * textScale}px`
          labels[1]!.style.fontSize = `${12 * textScale}px`
        } else document.documentElement.style.fontSize = `${16 * textScale}px`
      }, { textScale: scale, labelsOnly: labelResize })
      const geometry = await page.evaluate(() => {
        const box = (element: Element) => {
          const rectangle = element.getBoundingClientRect()
          return { left: rectangle.left, right: rectangle.right, top: rectangle.top, bottom: rectangle.bottom, width: rectangle.width, height: rectangle.height }
        }
        const date = document.querySelector('[data-today-date-row]')!
        const header = document.querySelector('[data-today-header-actions]')!
        const dateBlock = date.querySelector('[aria-disabled]')!
        const day = dateBlock.querySelector('p')!
        const range = document.createRange()
        range.selectNodeContents(day)
        return {
          date: box(date), header: box(header), dateBlock: box(dateBlock),
          arrows: Array.from(date.querySelectorAll('button:not([aria-disabled])')).map(box),
          actions: Array.from(header.querySelectorAll('button')).map(box),
          dayLines: range.getClientRects().length, dayFontSize: Number.parseFloat(getComputedStyle(day).fontSize),
          documentWidth: document.documentElement.scrollWidth,
        }
      })
      expect(geometry.documentWidth).toBe(width)
      expect(geometry.dayLines).toBe(1)
      expect(geometry.dayFontSize).toBe(22 * scale)
      expect(geometry.arrows[0]!.left).toBeCloseTo(geometry.date.left + 16)
      expect(geometry.arrows[1]!.right).toBeCloseTo(geometry.date.right - 16)
      expect(Math.abs((geometry.dateBlock.left + geometry.dateBlock.right - geometry.date.left - geometry.date.right) / 2)).toBeLessThanOrEqual(1)
      assertHeaderControls(geometry.arrows, width, scale)
      const actionTargets = await Promise.all((await page.locator('[data-today-header-actions] button').all()).map(control => control.evaluate(readExpandedControlGeometry)))
      assertHeaderControls(geometry.actions.map((control, index) => ({ ...control, targetWidth: actionTargets[index]!.width, targetHeight: actionTargets[index]!.height })), width, scale)
    } finally { await page.close() }
  })
  it.each([320, 412].flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale }))))(
    'keeps full month names inside the centred $locale pager at $width', async ({ width, locale }) => {
      const messages = locale === 'en' ? en : ptBr
      const { container } = render(<NextIntlClientProvider locale={locale} messages={messages}>
        <TodayDateControl {...props} dayName={messages.dates.today} shortDayName={messages.dates.today}
          numericDate={formatLocaleDayMonth('2026-09-30', locale)} isTodaySelected nextDisabled />
      </NextIntlClientProvider>)
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
        await page.evaluate(async () => { await document.fonts.ready })
        for (const scale of [1, 2]) {
          await page.evaluate((size) => { document.documentElement.style.fontSize = `${16 * size}px` }, scale)
          const geometry = await page.evaluate(() => {
            const row = document.querySelector('[data-today-date-row]')!
            const arrows = Array.from(row.querySelectorAll('button:not([aria-disabled])')).map((arrow) => {
              const bounds = arrow.getBoundingClientRect()
              return { left: bounds.left, right: bounds.right, width: bounds.width, height: bounds.height }
            })
            const labels = Array.from(row.querySelectorAll('p')).map((label) => {
              const range = document.createRange()
              range.selectNodeContents(label)
              const fragments = Array.from(range.getClientRects()).filter((bounds) => bounds.width > 0)
              const bounds = range.getBoundingClientRect()
              return { left: bounds.left, right: bounds.right,
                lines: new Set(fragments.map((fragment) => fragment.top)).size }
            })
            return { arrows, labels, documentWidth: document.documentElement.scrollWidth }
          })
          expect(geometry.documentWidth).toBe(width)
          expect(geometry.arrows[0]!.left).toBe(16)
          expect(geometry.arrows[1]!.right).toBe(width - 16)
          for (const label of geometry.labels) {
            expect(label.left).toBeGreaterThanOrEqual(geometry.arrows[0]!.right + 12 - 1)
            expect(label.right).toBeLessThanOrEqual(geometry.arrows[1]!.left - 12 + 1)
            expect(Math.abs((label.left + label.right) / 2 - width / 2)).toBeLessThanOrEqual(1)
            if (scale === 1) expect(label.lines).toBe(1)
          }
        }
      } finally { await page.close() }
    },
  )
  it.each([['en', 1], ['pt-BR', 1], ['en', 2], ['pt-BR', 2]] as const)('fits the open %s menu at 320 pixels and text scale %i', async (locale, textScale) => {
    const messages = locale === 'en' ? en : ptBr
    render(<NextIntlClientProvider locale={locale} messages={messages}><TodayDateControl {...props}
      menuHeading={messages.common.options} moreLabel={messages.habits.listOptions}
      selectLabel={messages.common.select} collapseLabel={messages.habits.collapseAll}
      refreshLabel={messages.habits.refresh} completedLabel={messages.habits.showCompletedMenu} /></NextIntlClientProvider>)
    fireEvent.pointerDown(screen.getByRole('button', { name: messages.habits.listOptions }), { button: 0, ctrlKey: false })
    const page = await browser.newPage({ viewport: { width: 320, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${document.body.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
      await page.evaluate(async (scale) => { await document.fonts.ready; document.documentElement.style.fontSize = `${16 * scale}px` }, textScale)
      const geometry = await page.evaluate(() => {
        const labels = Array.from(document.querySelectorAll('.orbit-menu-label, .orbit-sheet-title')).map((label) => {
          const range = document.createRange()
          range.selectNodeContents(label)
          const bounds = label.getBoundingClientRect()
          const text = range.getBoundingClientRect()
          const row = label.closest('.orbit-menu-item')
          const rowBounds = row?.getBoundingClientRect()
          const icon = row?.querySelector('[data-icon]')?.getBoundingClientRect()
          return { text: label.textContent, textWidth: text.width, textHeight: text.height,
            available: bounds.width, lines: range.getClientRects().length,
            rowHeight: rowBounds?.height,
            centerOffset: rowBounds ? (bounds.top + bounds.bottom - rowBounds.top - rowBounds.bottom) / 2 : undefined,
            iconOffset: icon ? icon.top - bounds.top : undefined,
            lineHeight: Number.parseFloat(getComputedStyle(label).lineHeight) }
        })
        const close = document.querySelector('.orbit-sheet-close')!.getBoundingClientRect()
        return { labels, close: { width: close.width, height: close.height } }
      })
      expect(geometry.labels).toHaveLength(6)
      for (const label of geometry.labels) {
        expect(label.textWidth, label.text).toBeLessThanOrEqual(label.available)
        expect(label.lines).toBeGreaterThanOrEqual(1)
        if (textScale === 1) expect(label.lines).toBe(1)
        if (label.rowHeight !== undefined) expect(label.textHeight).toBeLessThanOrEqual(label.rowHeight)
        if (textScale === 1 && label.centerOffset !== undefined) expect(Math.abs(label.centerOffset)).toBeLessThanOrEqual(1)
        if (label.iconOffset !== undefined) expect(label.iconOffset).toBeLessThanOrEqual(label.lineHeight / 2)
      }
      expect(geometry.close.width).toBeGreaterThanOrEqual(48)
      expect(geometry.close.height).toBeGreaterThanOrEqual(48)
    } finally { await page.close() }
  })

  it.each(['en', 'pt-BR'] as const)('refreshes through the header options menu in %s', async (locale) => {
    const messages = locale === 'en' ? en : ptBr
    const refresh = vi.fn()
    render(<NextIntlClientProvider locale={locale} messages={messages}><TodayDateControl {...props}
      menuHeading={messages.common.options} moreLabel={messages.habits.listOptions}
      refreshLabel={messages.habits.refresh} onRefresh={refresh} /></NextIntlClientProvider>)
    fireEvent.pointerDown(screen.getByRole('button', { name: messages.habits.listOptions }), { button: 0, ctrlKey: false })
    const menu = screen.getByRole('menu', { name: messages.habits.listOptions })
    expect(screen.getByRole('dialog', { name: messages.habits.listOptions })).toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('menuitem', { name: messages.habits.refresh }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  })

  it.each(['en', 'pt-BR'] as const)('fits the %s clear confirmation at 320 pixels and 200 percent text', async (locale) => {
    const messages = locale === 'en' ? en : ptBr
    render(<NextIntlClientProvider locale={locale} messages={messages}><ConfirmSheet open destructive
      title={messages.notifications.deleteAllAction} minimumActionHeight={48} message={messages.notifications.deleteAllConfirmDescription}
      confirmLabel={messages.notifications.deleteAllAction} onCancel={noop} onConfirm={noop} /></NextIntlClientProvider>)
    const dialog = screen.getByRole('dialog', { name: messages.notifications.deleteAllAction })
    expect(dialog.querySelectorAll('[data-slot="action-row"]')).toHaveLength(1)
    expect(dialog.querySelector<HTMLElement>('[data-slot="action-row"]')!.style.justifyContent).toBe('flex-end')
    const page = await browser.newPage({ viewport: { width: 320, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${document.body.innerHTML}`)
      await page.locator('.orbit-menu-panel, .orbit-sheet-panel').evaluateAll((panels) => Promise.all(panels.flatMap((panel) => panel.getAnimations().map((animation) => animation.finished))))
      await page.evaluate(async () => { await document.fonts.ready; document.documentElement.style.fontSize = '32px' })
      const geometry = await page.evaluate(() => {
        const heading = document.querySelector('.orbit-sheet-title')!
        const range = document.createRange()
        range.selectNodeContents(heading)
        const actions = Array.from(document.querySelectorAll('[data-slot="action-row"] button')).map((button) => {
          const bounds = button.getBoundingClientRect()
          const text = document.createRange()
          const label = button.querySelector('span')
          if (label) text.selectNodeContents(label)
          return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width, height: bounds.height, lines: label ? text.getClientRects().length : 1 }
        })
        return { headingWidth: range.getBoundingClientRect().width, available: heading.getBoundingClientRect().width, lines: range.getClientRects().length, actions }
      })
      expect(geometry.headingWidth).toBeLessThanOrEqual(geometry.available)
      expect(geometry.lines).toBe(1)
      expect(geometry.actions).toHaveLength(2)
      for (const action of geometry.actions) {
        expect(action.left).toBeGreaterThanOrEqual(0)
        expect(action.right).toBeLessThanOrEqual(320)
        expect(action.width).toBeGreaterThanOrEqual(48)
        expect(action.height).toBeGreaterThanOrEqual(48)
        expect(action.lines).toBe(1)
      }
      const [cancel, confirm] = geometry.actions
      expect(cancel!.right <= confirm!.left || cancel!.bottom <= confirm!.top).toBe(true)
    } finally { await page.close() }
  })

})
