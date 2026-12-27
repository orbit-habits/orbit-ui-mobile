import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ShellWide } from '@/components/shell/shell-wide'
import { TopBar } from '@/components/kit/top-bar'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const INSET = { top: 47, right: 44, bottom: 21, left: 44 }
const TOAST_GUTTER = 16

describe('Page head and toast insets', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    const theme = Object.entries(resolveWebThemeVariables('orange', 'light')).map(([key, value]) => `${key}:${value}`).join(';')
    stylesheet += `:root{${theme};--safe-top:${INSET.top}px;--safe-right:${INSET.right}px;--safe-bottom:${INSET.bottom}px;--safe-left:${INSET.left}px}`
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([390, 1100])('keeps the head of a page and the toast gutter inside the safe area at %ipx', async (width) => {
    const view = render(<ShellWide items={[]} activeId="hoje" navLabel="Navigation" conversationEntryRow={{ label: 'Orbit', onOpen: vi.fn() }} tabBar={<nav>Tabs</nav>}>
      <div className="k-screen"><TopBar title="Head" tools={<button type="button" className="k-ib" aria-label="Tool" />} /></div>
      <AppToastHost placement="page" />
    </ShellWide>)
    const page = await browser.newPage({ viewport: { width, height: 700 } })
    try {
      await page.setContent(`<!doctype html><html lang="en"><style>${stylesheet}</style>${view.container.innerHTML}</html>`)
      const head = await page.locator('.k-top').evaluate((element) => { const box = element.getBoundingClientRect(); return { top: box.top, right: box.right } })
      expect(head.top, 'the head starts below the top inset').toBeGreaterThanOrEqual(INSET.top)
      expect(head.right, 'the head ends before the right inset').toBeLessThanOrEqual(width - INSET.right)
      const tool = await page.getByRole('button', { name: 'Tool' }).evaluate((element) => element.getBoundingClientRect().right)
      expect(tool, 'the last tool stays clear of the right inset').toBeLessThanOrEqual(width - INSET.right)
      const host = await page.locator('[data-toast-page-host]').evaluate((element) => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return { left: box.left, right: box.right, bottom: box.bottom, gutter: parseFloat(style.paddingLeft), end: parseFloat(style.paddingRight), padBottom: parseFloat(style.paddingBottom) } })
      expect(host.left).toBeGreaterThanOrEqual(INSET.left)
      expect(host.right).toBeLessThanOrEqual(width - INSET.right)
      expect([host.gutter, host.end], 'the toast keeps its side gutter').toEqual([TOAST_GUTTER, TOAST_GUTTER])
      expect(host.padBottom, 'the toast stands above the bottom inset').toBeGreaterThanOrEqual(INSET.bottom)
    } finally { await page.close(); view.unmount() }
  })
})
