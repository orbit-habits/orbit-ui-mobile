import { HABIT_CHECK_SIZE } from '@orbit/shared/utils/habit-row-status'
import { compileHabitRowStylesheet, geometryLocale } from '@/__tests__/support/habit-row-standard-geometry'
import { SPACING } from '@orbit/shared/theme'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { render } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

describe('habit row standard in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    stylesheet = await compileHabitRowStylesheet()
  })
  afterAll(async () => { vi.unstubAllGlobals(); await closeChrome(browserLaunch) }, 30_000)

  it.each((['light', 'dark'] as const).flatMap((mode) => [320, 360, 384, 412, 1352].flatMap((width) =>
    [1, 2].flatMap((scale) => (['en', 'pt-BR'] as const).map((locale) => ({ mode, width, scale, locale }))),
  )))('keeps the check and row geometry in $mode at $width with $scale text', async ({ mode, width, scale, locale }) => {
    geometryLocale.value = locale
    vi.stubGlobal('innerWidth', width)
    document.documentElement.style.fontSize = `${16 * scale}px`
    const mounted = render(<div className="habit-panel">
      {(['empty', 'done', 'overdue', 'bad'] as const).map((state) => <HabitRow key={state}
        habit={createMockHabit({ title: `Habit ${state}`, isBadHabit: state === 'bad', frequencyUnit: state === 'empty' ? null : 'Day' })} state={state} />)}
      <HabitRow habit={createMockHabit({ title: 'Child' })} depth={1} />
      <HabitRow habit={createMockHabit({ title: 'Empty parent' })} hasChildren childProgress={{ done: 0, total: 2 }} />
      <HabitRow habit={createMockHabit({ title: 'Partial parent' })} hasChildren childProgress={{ done: 1, total: 3 }} />
      <HabitRow habit={createMockHabit({ title: 'Complete parent' })} hasChildren childProgress={{ done: 3, total: 3 }} state="done" />
      <HabitRow habit={createMockHabit({ title: 'Selected' })} selectMode />
      <HabitRow habit={createMockHabit({ title: 'Unavailable' })} completionReadOnly completionStatusUnavailable />
    </div>)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    document.documentElement.style.removeProperty('font-size')
    const page = await browser.newPage({ viewport: { width, height: 1500 } })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens};font-size:${16 * scale}px}body{margin:0;padding:16px;background:var(--bg)}</style>${markup}`)
      await loadAppFonts(page)
      const expectedPaint = await page.evaluate(() => {
        const reference = document.createElement('span')
        reference.style.background = 'var(--bg-card)'
        reference.style.boxShadow = 'inset 0 0 0 1px var(--hairline)'
        document.body.append(reference)
        const paint = getComputedStyle(reference)
        const result = { fill: paint.backgroundColor, border: paint.boxShadow, track: '' }
        reference.style.boxShadow = 'inset 0 0 0 2px var(--track-empty)'
        result.track = getComputedStyle(reference).boxShadow
        reference.remove()
        return result
      })
      const rows = await page.locator('[data-testid="habit-row"]').evaluateAll((elements) => elements.map((row) => {
        const check = row.querySelector('[data-habit-check]') as HTMLElement | null
        const paint = check && getComputedStyle(check)
        const body = getComputedStyle(row)
        const bounds = row.getBoundingClientRect()
        return { check: check && { width: check.getBoundingClientRect().width, height: check.getBoundingClientRect().height, radius: paint!.borderTopLeftRadius, border: paint!.boxShadow, background: paint!.backgroundColor }, radius: body.borderTopLeftRadius, layoutBorders: [body.borderTopWidth, body.borderRightWidth, body.borderBottomWidth, body.borderLeftWidth], border: body.boxShadow, background: body.backgroundColor, left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, titleLeft: row.querySelector('[data-personal-text]')!.getBoundingClientRect().left }
      }))
      expect(await page.locator('[data-habit-row-type]').count(), 'the type word is read in the name and is not drawn').toBe(0)
      const messages = locale === 'en' ? en : ptBR
      const names = await page.locator('[data-habit-row-body]').evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label') ?? ''))
      expect(names).toHaveLength(10)
      expect(names[0]).toContain(messages.habits.rowTypeTask)
      expect(rows).toHaveLength(10)
      const leadEdges = await page.locator('[data-testid="habit-row"]').evaluateAll((elements) => elements.map((row) => {
        const lead = row.querySelector('[data-habit-row-control="check"], [data-habit-row-control="selection"], [data-habit-check]')
        return lead ? lead.getBoundingClientRect().left - row.getBoundingClientRect().left : null
      }))
      expect(leadEdges.filter((edge) => edge !== null).length, 'the rows with a check or a selection mark').toBeGreaterThanOrEqual(9)
      expect(leadEdges.every((edge) => edge === null || edge >= 0), 'the check or the selection mark stands inside the row').toBe(true)
      expect(leadEdges.slice(0, 4).every((edge) => Math.abs(edge! - leadEdges[0]!) < 0.5), 'the checks of one level stand on one line').toBe(true)
      expect(rows[4]!.left - rows[3]!.left, 'a sub-habit with no emoji is one level (16) and 20 to the right').toBe(SPACING.s16 + 20)
      expect(rows[4]!.titleLeft - rows[3]!.titleLeft, 'the title of a sub-habit starts one level and one check width after the title of its parent').toBe(SPACING.s16 + 20)
      expect(rows[4]!.right).toBe(rows[3]!.right)
      for (const [index, row] of rows.entries()) {
        if (index === 8) expect(row.check, 'select mode renders no log control').toBeNull()
        else expect(row.check, `row ${index}`).toMatchObject({ width: HABIT_CHECK_SIZE, height: HABIT_CHECK_SIZE })
        expect(row.radius).toBe('20px')
        expect(row.layoutBorders).toEqual(['0px', '0px', '0px', '0px'])
        expect(row.border).toContain(expectedPaint.border)
        expect(row.background, 'the row has no fill at rest').toMatch(/^rgba\(\d+, \d+, \d+, 0\)$/)
        expect(row.left).toBeGreaterThanOrEqual(16)
        expect(row.right).toBeLessThanOrEqual(width - 16)
      }
      expect(rows.slice(1).map((row, index) => row.top - rows[index]!.bottom)).toEqual(Array.from({ length: 9 }, () => SPACING.s8))
      const emptyParent = page.locator('[data-habit-title="Empty parent"] [data-habit-row-control="check"]')
      expect(await emptyParent.getAttribute('aria-label')).toContain('0/2')
      expect(await emptyParent.locator('[data-habit-check] path').count()).toBe(0)
      expect(await emptyParent.locator('[data-habit-check]').evaluate((element) => getComputedStyle(element).boxShadow)).toBe(expectedPaint.track)
      const partial = await page.locator('[data-habit-title="Partial parent"] [data-habit-check] path').evaluate((element) => {
        const path = element as SVGPathElement
        return { perimeter: path.getTotalLength(), progress: Number.parseFloat(path.getAttribute('stroke-dasharray')!) }
      })
      expect(partial.progress / partial.perimeter).toBeCloseTo(1 / 3, 3)
      expect(await page.locator('[data-habit-title="Habit empty"] [data-personal-text]').evaluate((element) => getComputedStyle(element).fontSize)).toBe(`${17 * scale}px`)
      const toggle = page.getByRole('button', { name: 'habits.statusDot.empty, habits.logHabit: Habit empty', exact: true })
      await toggle.focus()
      const focus = await toggle.evaluate((element) => {
        const paint = getComputedStyle(element)
        const bounds = element.getBoundingClientRect()
        return { width: bounds.width, height: bounds.height, radius: paint.borderTopLeftRadius, outline: paint.outlineStyle, outlineWidth: paint.outlineWidth, offset: paint.outlineOffset,
          childOutlines: Array.from(element.querySelectorAll('*')).filter((child) => getComputedStyle(child).outlineStyle !== 'none').length }
      })
      expect(focus, 'one visible outline, drawn on the 48 wide control and on no part inside it').toMatchObject({ width: 48, outline: 'solid', outlineWidth: '2px', childOutlines: 0 })
      expect(focus.height).toBeGreaterThanOrEqual(48)
    } finally { await page.close() }
  })
})
