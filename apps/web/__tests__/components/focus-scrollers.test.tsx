import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { enUS } from 'date-fns/locale'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import type { Locator } from '@playwright/test'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { goalKeys } from '@orbit/shared/query'
import { calendarDayEntrySchema } from '@orbit/shared/types/calendar'
import { CalendarTimeGrid } from '@/components/calendar/calendar-time-grid'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { HabitEmojiSelector } from '@/components/habits/habit-form-fields/habit-emoji-selector'
import { TagPickerField } from '@/components/habits/habit-form-fields/tag-picker-field'
import { GoalLinkingField } from '@/components/habits/goal-linking-field'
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
  const scrolling = vi.spyOn(control.closest('.orbit-list-action-surface') ?? control, 'scrollIntoView')
  scrolling.mockClear()
  fireEvent.focus(control)
  expect(scrolling).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
  scrolling.mockRestore()
}

async function expectFocusPerimeter(control: Locator, context?: string) {
  const rowOwnsFocus = await control.evaluate((element) => element.classList.contains('orbit-list-row-body') && !!element.closest('.orbit-list-action-surface'))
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
  if (surface === 'tag picker') {
    const tags = Array.from({ length: 21 }, (_, index) => ({ ...makeHabitScheduleItem().tags[0]!, id: `tag-${index}`, name: `Tag ${index}` }))
    const rendered = render(<TagPickerField tags={tags} selectedIds={[]} atLimit={false} disabled={false}
      onToggle={vi.fn()} onCreate={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} editLabel="Edit" deleteLabel="Delete" />)
    fireEvent.click(screen.getByRole('button', { name: /habits.form.tags/ }))
    return rendered
  }
  if (surface === 'goal picker') {
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    queryClient.setQueryData(goalKeys.lists(), Array.from({ length: 21 }, (_, index) => createMockGoal({ id: `goal-${index}`, title: index === 0 ? 'UnbrokenToken'.repeat(24) : `Goal ${index}` })))
    const rendered = render(<QueryClientProvider client={queryClient}><GoalLinkingField selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={vi.fn()} /></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: /habits.form.goals/ }))
    return rendered
  }
  const entries = Array.from({ length: 8 }, (_, index) => calendarDayEntrySchema.parse({
    habitId: `calendar-habit-${index}`, title: `Habit ${index}`, status: 'upcoming', isBadHabit: false, isOneTime: false,
    dueTime: index < 6 ? null : index === 6 ? '00:00' : '23:00',
  }))
  return render(<CalendarTimeGrid columns={[{ date: new Date('2025-01-06T12:00:00Z'), dateStr: '2025-01-06', isToday: false, isFuture: false }]}
    dayMap={new Map([['2025-01-06', entries]])} onSelectDay={vi.fn()} displayTime={(time) => time} dateFnsLocale={enUS} allDayLabel="Any time" nowLabel="Now" timeZone="UTC" />)
}

const surfaces = [
  { surface: 'years', selector: '[data-focus-inset] button' },
  { surface: 'checklist', selector: '[role="checkbox"]' },
  { surface: 'emoji categories', selector: '[aria-label="habits.form.emojiCategories"] button' },
  { surface: 'time options', selector: '[role="radio"][tabindex="0"]' },
  { surface: 'time options end', selector: '[role="radio"][tabindex="0"]' },
  { surface: 'time options 12-hour', selector: '[role="radio"][tabindex="0"]' },
  { surface: 'tag picker', selector: '[data-focus-inset] button' },
  { surface: 'goal picker', selector: 'button[aria-pressed]' },
  { surface: 'calendar controls', selector: '[data-testid="calendar-time-grid"] button' },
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

  it.each(cases)('goal picker fills the whole row from its body and keeps separate disclosure feedback at $width in $mode', async ({ width, mode }) => {
    const restoreMeasurement = measureClampedPersonalText()
    const { container, unmount } = mountSurface('goal picker')
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([property, value]) => `${property}: ${value};`).join(' ')
      await page.setContent(`<style>${stylesheet}:root {${variables}}body {padding:16px}</style>${container.innerHTML}`)
      const row = page.locator('[data-picker-row]').first()
      const toggle = row.locator('button[aria-pressed]')
      const disclosure = row.locator('button[aria-expanded]')
      expect(await toggle.locator('[data-personal-text]').evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
      const background = async (selector: string) => row.evaluate((element, target) => {
        for (const animation of element.getAnimations({ subtree: true })) animation.finish()
        return getComputedStyle(target ? element.querySelector(target)! : element).backgroundColor
      }, selector)
      const restingRow = await background('')
      const restingToggle = await background('button[aria-pressed]')
      await toggle.hover()
      expect(await background('')).toBe(restingRow)
      const measured = await row.evaluate(measureNotificationFill)
      expect(measured.fills).toEqual([measured.row])
      expect(measured.bodyPaints).toEqual([])
      expect(await background('button[aria-pressed]')).toBe(restingToggle)
      await disclosure.hover()
      expect(await background('')).toBe(restingRow)
      expect(await background('button[aria-pressed]')).toBe(restingToggle)
      expect(await background('button[aria-expanded]')).not.toBe('rgba(0, 0, 0, 0)')
      const value = row.locator('[data-fit="label"]')
      expect(await value.count()).toBe(1)
      await value.hover()
      expect(await background('')).toBe(restingRow)
      expect(await background('button[aria-pressed]')).toBe(restingToggle)
    } finally { unmount(); restoreMeasurement(); await page.close() }
  })

  for (const { surface, selector } of surfaces) {
    it.each(cases)(`${surface} has complete perimeters at $width in $mode`, async ({ width, mode }) => {
      const { container, unmount } = mountSurface(surface)
      if (surface !== 'checklist' && surface !== 'calendar controls') {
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
          if (surface === 'calendar controls' && await control.getAttribute('data-testid') === 'time-grid-event') {
            const contentClearance = await control.evaluate((element) => {
              const style = getComputedStyle(element)
              return {
                textInset: element.querySelector('[data-testid="time-grid-event-name"]')!.getBoundingClientRect().left - element.getBoundingClientRect().left,
                outlineInset: -Number.parseFloat(style.outlineOffset),
              }
            })
            expect(contentClearance.textInset).toBeGreaterThanOrEqual(contentClearance.outlineInset)
          }
        }
        if (surface === 'tag picker' || surface === 'goal picker') {
          const firstControl = container.querySelector('button[aria-pressed]')!
          const scroller = firstControl.closest('[data-focus-inset]')!
          fireEvent.scroll(scroller, { target: { scrollTop: 18 * 120 } })
          expect(container.textContent).toContain(surface === 'tag picker' ? 'Tag 20' : 'Goal 20')
          await page.setContent(`<style>${stylesheet}:root {${variables}}body {padding:16px}</style><button>Before</button>${container.innerHTML}<button>After</button>`)
          await loadAppFonts(page)
          await page.addScriptTag({ content: `document.querySelectorAll('[data-focus-inset=""]').forEach((scroller) => scroller.addEventListener('focus', ${revealFocusedControl.toString()}, true));` })
          const finalControls = page.locator(selector)
          for (let index = 0; index < await finalControls.count(); index += 1) {
            const control = finalControls.nth(index)
            await control.focus()
            await page.keyboard.press('Shift+Tab')
            await page.keyboard.press('Tab')
            expect((await inspectFocusedRing(page))?.indicators).toHaveLength(1)
            await expectFocusPerimeter(control)
          }
        }
      } finally { await page.close(); unmount() }
    })
  }
})
