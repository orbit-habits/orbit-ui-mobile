import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import type { Locator } from '@playwright/test'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { goalKeys } from '@orbit/shared/query'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { HabitEmojiSelector } from '@/components/habits/habit-form-fields/habit-emoji-selector'
import { TimeField } from '@/components/ui/time-field'
import { YearPicker } from '@/components/ui/year-picker'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { revealFocusedControl } from '@/lib/focus-scroll'
import { inspectFocusedRing, readOutlineVisibility } from '@/e2e/layout/focus-indicators'
import { measureNotificationFill } from '@/e2e/layout/notification-fill-geometry'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { uses24HourClock: true } }) }))
vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => <section>{children}{actions}</section>,
  useSheetHost: () => ({ sheetRef: null, closeSheet: vi.fn() }),
}))

const cases = [412, 1352].flatMap((width) => ['dark', 'light'].map((mode) => ({ width, mode: mode as 'dark' | 'light' })))

function expectFocusScroll(control: Element) {
  const scrolling = vi.spyOn(control.closest('[data-slot="list-row"]') ?? control, 'scrollIntoView')
  scrolling.mockClear()
  fireEvent.focus(control)
  expect(scrolling).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
  scrolling.mockRestore()
}

async function expectFocusPerimeter(control: Locator, context?: string) {
  const rowOwnsFocus = await control.evaluate((element) => element.matches('[data-slot="list-row-body"]') && !!element.closest('[data-slot="list-row"]'))
  expect(await readOutlineVisibility(rowOwnsFocus ? control.locator('..') : control, rowOwnsFocus ? '::before' : undefined), context).toMatchObject({ visible: true, clippedBy: [] })
}

function mountSurface(surface: string) {
  if (surface === 'years') return render(<YearPicker selectedYear={2025} onSelectYear={vi.fn()} />)
  if (surface === 'checklist') return render(<HabitChecklist items={[{ text: 'First', isChecked: false }, { text: 'Last', isChecked: true }]} interactive onToggle={vi.fn()} />)
  if (surface === 'emoji categories') {
    const rendered = render(<HabitEmojiSelector selectedEmoji="" onSelect={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.emojiOpenPicker' }))
    return rendered
  }
  if (surface.startsWith('time options')) {
    const rendered = render(<TimeField label="Time" value={surface === 'time options' ? '00:00' : '23:55'} hourCycle={surface === 'time options 12-hour' ? 'h12' : 'h23'} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Time: common.selectTime' }))
    return rendered
  }
  throw new Error(`No surface has the name ${surface}`)
}

const surfaces = [
  { surface: 'years', selector: '[data-focus-inset] button' },
  { surface: 'checklist', selector: '[role="checkbox"]' },
  { surface: 'emoji categories', selector: '[aria-label="habits.form.emojiCategories"] button' },
  { surface: 'time options', selector: '[role="radio"][tabindex="0"]' },
  { surface: 'time options end', selector: '[role="radio"][tabindex="0"]' },
  { surface: 'time options 12-hour', selector: '[role="radio"][tabindex="0"]' },
]

describe('other clipped control containers in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch }, {
    ignoreDefaultArgs: ['--hide-scrollbars'],
  })
  beforeAll(async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    HTMLElement.prototype.scrollIntoView = vi.fn()
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { vi.unstubAllGlobals(); await closeChrome(browserLaunch) }, 30_000)


  for (const { surface, selector } of surfaces) {
    it.each(cases)(`${surface} has complete perimeters at $width in $mode`, async ({ width, mode }) => {
      const { container, unmount } = mountSurface(surface)
      if (surface !== 'checklist') {
        expectFocusScroll(container.querySelector(selector)!)
      }
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([property, value]) => `${property}: ${value};`).join(' ')
        await page.setContent(`<style>${stylesheet}:root {${variables}}body {padding:16px}</style><button>Before</button>${container.innerHTML}<button>After</button>`)
        await loadAppFonts(page)
        await page.addScriptTag({ content: `document.querySelectorAll('[data-focus-inset=""]').forEach((scroller) => scroller.addEventListener('focus', ${revealFocusedControl.toString()}, true));` })
        const controls = page.locator(selector)
        expect(await controls.count()).toBeGreaterThan(0)
        const count = await controls.count()
        for (let index = 0; index < count; index += 1) {
          const control = controls.nth(index)
          await control.focus()
          await page.keyboard.press('Shift+Tab')
          await page.keyboard.press('Tab')
          expect(await control.evaluate((element) => element === document.activeElement)).toBe(true)
          expect((await inspectFocusedRing(page))?.indicators).toHaveLength(1)
          const geometry = await control.evaluate((element) => ({ label: element.textContent, bounds: element.getBoundingClientRect().toJSON(), parent: element.parentElement!.getBoundingClientRect().toJSON() }))
          await expectFocusPerimeter(control, JSON.stringify({ index, geometry }))
        }
      } finally { await page.close(); unmount() }
    })
  }
})
