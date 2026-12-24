import { compileHabitRowStylesheet } from '@/__tests__/support/habit-row-standard-geometry'
import { render } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { afterAll, beforeAll, describe, it, vi } from 'vitest'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

describe('habit row selection spacer in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    stylesheet = await compileHabitRowStylesheet()
  })
  afterAll(async () => { vi.unstubAllGlobals(); await closeChrome(browserLaunch) }, 30_000)

  it.for([false, true])('lets the body of a selecting row take a tap at its right end, large text=%s', async (largeText, { expect }) => {
    const rootFontSize = largeText ? 32 : 16
    document.documentElement.style.fontSize = `${rootFontSize}px`
    const mounted = render(<div className="habit-panel">
      <HabitRow habit={createMockHabit({ title: 'Read' })} structuralColumn selectMode
        actions={{ onEdit: vi.fn(), onLog: vi.fn(), onToggleSelection: vi.fn(), onEnterSelectMode: vi.fn() }} />
    </div>)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    document.documentElement.style.removeProperty('font-size')
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens};font-size:${rootFontSize}px}body{margin:0;padding:16px}</style>${markup}`)
      const tap = await page.evaluate(() => {
        const row = document.querySelector<HTMLElement>('[data-testid="habit-row"]')!.getBoundingClientRect()
        const target = document.elementFromPoint(row.right - 8, row.top + row.height / 2)
        return {
          slots: document.querySelectorAll('[data-habit-row-trailing-slot]').length,
          menus: document.querySelectorAll('[data-habit-row-control="menu"]').length,
          tapTarget: target?.closest('[data-habit-row-body]') ? 'body' : target?.tagName,
        }
      })
      expect(tap).toEqual({ slots: 0, menus: 0, tapTarget: 'body' })
    } finally {
      await page.close()
    }
  })
})
