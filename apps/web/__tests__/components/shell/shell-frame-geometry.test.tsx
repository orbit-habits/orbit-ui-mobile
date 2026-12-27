import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import { Composer } from '@/components/shell/composer'
import { TopBar } from '@/components/kit/top-bar'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { ShellWide } from '@/components/shell/shell-wide'
import { FlowShell } from '@/components/shell/flow-shell'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('@/app/fonts', () => ({ geist: { variable: '' }, geistMono: { variable: '' }, spaceGrotesk: { variable: '' } }))
vi.mock('next-intl', async (original) => ({ ...await original<typeof import('next-intl')>(), useTranslations: () => (key: string) => key }))

const windows = [{ width: 360, height: 640 }, { width: 412, height: 915 }, { width: 840, height: 900 }, { width: 1280, height: 800 }]
const destinations = ['today', 'calendar', 'progress', 'profile'] as const
const items = destinations.map((id) => ({ id, label: id, href: `/${id}`, icon: id }))
const tabs = destinations.map((id) => ({ id, label: id, href: `/${id}`, icon: () => <svg width="24" height="24" aria-hidden="true" /> }))

function Destination() {
  return (
    <ShellWide items={items} activeId="today" navLabel="Navigation" conversationEntryRow={{ label: 'Talk to Orbit', onOpen: vi.fn() }} onCreate={vi.fn()} createLabel="Create"
      composer={<Composer state="idle" value="" words={en.shell.composer} suggestions={[]} onChangeValue={vi.fn()} onSend={vi.fn()} />}
      tabBar={<BottomTabBar label="Navigation" activeId="today" onSelect={vi.fn()} items={tabs} createLabel="Create" onCreate={vi.fn()} />}>
      <TopBar views={<b>Today</b>} tools={<><button type="button" className="k-ib" aria-label="Search" /><button type="button" className="k-ib" aria-label="Notifications" /><button type="button" className="k-ib" aria-label="More" /></>} />
      <p data-probe="">A line of the page that must stay whole inside its margin</p>
    </ShellWide>
  )
}

describe('Shell frame geometry', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(windows)('keeps each control of the destination visible, 44 high, apart and inside the window at $width by $height', async ({ width, height }) => {
    const { container } = render(<Destination />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const boxes = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
          .filter((element) => element.checkVisibility() && element.getBoundingClientRect().width > 0)
          .map((element) => { const box = element.getBoundingClientRect(); return { name: element.getAttribute('aria-label') ?? element.textContent, left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height } })
        const apart = (list: ReturnType<typeof boxes>) => list.flatMap((a, index) => list.slice(index + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.name} over ${b.name}`))
        const page = document.querySelector('[data-probe]')!
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        return {
          topBar: boxes('.k-top button'),
          tabBar: boxes('[data-shell-tab-bar] a, [data-shell-tab-bar] button'),
          composer: boxes('[data-composer-content]'),
          overlaps: [...apart(boxes('.k-top button')), ...apart(boxes('[data-shell-tab-bar] a, [data-shell-tab-bar] button'))],
          overflowX: document.documentElement.scrollWidth - innerWidth,
          probe: { cut: page.scrollWidth > (page as HTMLElement).clientWidth, left: page.getBoundingClientRect().left, right: page.getBoundingClientRect().right },
          scrollerRight: scroller.getBoundingClientRect().right,
        }
      })
      expect(geometry.overflowX).toBeLessThanOrEqual(0)
      expect(geometry.overlaps).toEqual([])
      expect(geometry.topBar.length).toBeGreaterThanOrEqual(3)
      for (const control of [...geometry.topBar, ...geometry.tabBar]) {
        expect(control.height, control.name).toBeGreaterThanOrEqual(44)
        expect(control.width, control.name).toBeGreaterThanOrEqual(44)
        expect(control.left, control.name).toBeGreaterThanOrEqual(0)
        expect(control.right, control.name).toBeLessThanOrEqual(width)
        expect(control.bottom, control.name).toBeLessThanOrEqual(height)
      }
      for (const [index, control] of geometry.topBar.slice(1).entries()) {
        const before = geometry.topBar[index]!
        if (before.right <= control.left) expect(control.left - before.right, `${before.name} to ${control.name}`).toBeGreaterThanOrEqual(4)
      }
      if (width < 1024) {
        expect(geometry.tabBar).toHaveLength(5)
        for (const control of geometry.composer) expect(control.bottom).toBeLessThanOrEqual(geometry.tabBar[0]!.top)
      }
      expect(geometry.probe.cut).toBe(false)
      expect(geometry.probe.left).toBeGreaterThanOrEqual(0)
      expect(geometry.probe.right).toBeLessThanOrEqual(geometry.scrollerRight)
    } finally { await page.close() }
  })

  it.each(windows)('centres the column of the destination within 740 at $width by $height', async ({ width, height }) => {
    const { container } = render(<Destination />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const column = await page.evaluate(() => {
        const content = document.querySelector('[data-shell-page-content]')!.getBoundingClientRect()
        const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
        const area = scroller.getBoundingClientRect()
        return { width: content.width, before: content.left - area.left, after: area.right - (scroller.offsetWidth - scroller.clientWidth) - content.right }
      })
      expect(column.width).toBeLessThanOrEqual(740)
      expect(Math.abs(column.before - column.after)).toBeLessThanOrEqual(1)
    } finally { await page.close() }
  })

  it.each([windows[0]!, windows[1]!])('keeps a notice above the tab bar and the scroll to top button below the top bar at $width by $height', async ({ width, height }) => {
    const { container } = render(
      <ShellWide items={items} activeId="today" navLabel="Navigation" conversationEntryRow={{ label: 'Talk to Orbit', onOpen: vi.fn() }} onCreate={vi.fn()} createLabel="Create"
        notice={<div data-notice="">A notice that waits for the person</div>}
        scrollToTop={<button type="button" data-top="" style={{ width: 44, height: 44 }}>Top</button>}
        tabBar={<BottomTabBar label="Navigation" activeId="today" onSelect={vi.fn()} items={tabs} createLabel="Create" onCreate={vi.fn()} />}>
        <TopBar views={<b>Today</b>} tools={<button type="button" className="k-ib" aria-label="Search" />} />
        <div style={{ height: 2000 }} />
      </ShellWide>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    try {
      await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
      const geometry = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        return { notice: box('[data-notice]'), tabs: box('[data-shell-tab-bar]'), top: box('[data-top]'), bar: box('.k-top') }
      })
      expect(geometry.notice.bottom).toBeLessThanOrEqual(geometry.tabs.top)
      expect(geometry.notice.left).toBeGreaterThanOrEqual(0)
      expect(geometry.notice.right).toBeLessThanOrEqual(width)
      expect(geometry.top.top).toBeGreaterThanOrEqual(geometry.bar.bottom)
      expect(geometry.top.bottom).toBeLessThanOrEqual(geometry.notice.top)
    } finally { await page.close() }
  })

  it.each(['document', 'full'] as const)('keeps a flow of the %s mode whole inside the window at 360 by 640 and at 1280', async (mode) => {
    for (const { width, height } of [{ width: 360, height: 640 }, { width: 1280, height: 800 }]) {
      const { container, unmount } = render(<FlowShell mode={mode}><TopBar onBack={vi.fn()} backLabel="Back" title="A flow" /><p data-probe="">A line of the flow that must stay whole</p></FlowShell>)
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
      try {
        await page.setContent(`<!DOCTYPE html><style>${stylesheet}</style>${container.innerHTML}`)
        const flow = await page.evaluate(() => {
          const back = document.querySelector('.k-top button')!.getBoundingClientRect()
          const probe = document.querySelector<HTMLElement>('[data-probe]')!
          const box = probe.getBoundingClientRect()
          return { overflowX: document.documentElement.scrollWidth - innerWidth, back: { width: back.width, height: back.height, left: back.left }, cut: probe.scrollWidth > probe.clientWidth, left: box.left, right: box.right }
        })
        expect(flow.overflowX).toBeLessThanOrEqual(0)
        expect(flow.back.width).toBeGreaterThanOrEqual(44)
        expect(flow.back.height).toBeGreaterThanOrEqual(44)
        expect(flow.cut).toBe(false)
        expect(flow.left).toBeGreaterThanOrEqual(0)
        expect(flow.right).toBeLessThanOrEqual(width)
      } finally { await page.close(); unmount() }
    }
  })
})
