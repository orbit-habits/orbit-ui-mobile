import { HABIT_CHECK_SIZE } from '@orbit/shared/utils/habit-row-status'
import { assertCompletionFill, compileHabitRowStylesheet, completionPaint, rowLight } from '@/__tests__/support/habit-row-standard-geometry'
import { render } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

function checkPressScales(parent: boolean, motion: 'reduce' | 'no-preference') {
  if (motion === 'reduce') return { pressScale: 1, circleScale: 1 }
  return parent ? { pressScale: 0.96, circleScale: 0.96 } : { pressScale: 1, circleScale: 0.78 }
}

describe('habit row standard in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    stylesheet = await compileHabitRowStylesheet()
  })
  afterAll(async () => { vi.unstubAllGlobals(); await closeChrome(browserLaunch) }, 30_000)

  // WHY: Independent pages overlap animation waits; DOM renders finish before the first await. https://github.com/thomasluizon/orbit-tickets/issues/1693
  it.concurrent.for((['light', 'dark'] as const).flatMap((mode) => [320, 412, 1352].flatMap((width) =>
    [1, 2].flatMap((scale) => [false, true].flatMap((parent) => (['reduce', 'no-preference'] as const).map((motion) => ({ mode, width, scale, parent, motion })))),
  )))('contains completion feedback in $mode at $width with $scale text, parent=$parent motion=$motion', async ({ mode, width, scale, parent, motion }, { expect }) => {
    document.documentElement.style.fontSize = `${16 * scale}px`
    const mounted = render(<div>
      {(['empty', 'done', 'overdue', 'bad'] as const).map((state) => <HabitRow key={state} state={state}
        habit={createMockHabit({ title: 'Read', description: 'Read two pages.', isBadHabit: state === 'bad' })}
        hasChildren={parent} childProgress={parent ? { done: state === 'done' ? 3 : 1, total: 3 } : undefined}
        actions={{ onEdit: vi.fn(), onLog: vi.fn() }} />)}
    </div>)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    document.documentElement.style.removeProperty('font-size')
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: motion })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens};font-size:${16 * scale}px}body{margin:0;padding:16px}</style>${markup}`)
      await page.bringToFront()
      for (const control of await page.locator('[data-habit-row-control="check"]').all()) {
        await page.mouse.move(0, 0)
        await control.evaluate((element) => (element as HTMLElement).blur())
        const restingFeedback = await completionPaint(control)
        const border = await control.locator('[data-habit-check]').evaluate((element) => getComputedStyle(element).boxShadow)
        await control.hover()
        await expect.poll(() => completionPaint(control)).not.toBe('rgba(0, 0, 0, 0)')
        await assertCompletionFill(control, scale, 1, expect)
        expect(await control.locator('[data-habit-check]').evaluate((element) => getComputedStyle(element).boxShadow)).toBe(border)
        const progress = control.locator('svg path[stroke-dasharray]')
        if (await progress.count()) expect(await progress.getAttribute('stroke')).toBe(await control.locator('[data-habit-check]').getAttribute('data-status') === 'bad' ? 'var(--status-bad)' : 'var(--primary)')
        await page.mouse.down()
        const { pressScale, circleScale } = checkPressScales(parent, motion)
        await expect.poll(() => control.evaluate((element) => element.getBoundingClientRect().width)).toBeCloseTo(48 * pressScale, 1)
        await expect.poll(() => control.locator('[data-habit-check]').evaluate((element) => element.getBoundingClientRect().width)).toBeCloseTo(HABIT_CHECK_SIZE * circleScale, 1)
        await assertCompletionFill(control, scale, pressScale, expect, circleScale)
        await page.mouse.up()
        await page.mouse.move(0, 0)
        await expect.poll(() => completionPaint(control)).toBe(restingFeedback)
        await page.keyboard.press('Tab')
        await control.focus()
        await expect.poll(() => control.evaluate((element) => getComputedStyle(element).outlineOffset), { message: 'the ring settles' }).toBe('2px')
        const rings = await control.evaluate((element) => [element, ...element.querySelectorAll('*')]
          .map((part) => getComputedStyle(part)).filter((style) => style.outlineStyle !== 'none' && style.outlineColor !== 'rgba(0, 0, 0, 0)')
          .map((style) => ({ width: style.width, radius: style.borderRadius, offset: style.outlineOffset, outline: style.outline })))
        expect(rings, 'one ring').toHaveLength(1)
        expect(rings[0], `the ring hugs the 48 target ${JSON.stringify(rings)}`).toMatchObject({ width: '48px', offset: '2px' })
        expect(Number.parseFloat(rings[0]!.radius)).toBeGreaterThanOrEqual(HABIT_CHECK_SIZE / 2)
      }
    } finally { await page.close() }
  })

  it.concurrent.for((['light', 'dark'] as const).flatMap((mode) => [false, true].flatMap((parent) =>
    (['reduce', 'no-preference'] as const).map((motion) => ({ mode, parent, motion })),
  )))('paints completion on press without hover in $mode, parent=$parent motion=$motion', async ({ mode, parent, motion }, { expect }) => {
    const mounted = render(<>{(['empty', 'done', 'overdue', 'bad'] as const).map((state) => <HabitRow key={state} state={state}
      habit={createMockHabit({ title: 'Read', description: 'Read two pages.', isBadHabit: state === 'bad' })}
      hasChildren={parent} childProgress={parent ? { done: state === 'done' ? 3 : 1, total: 3 } : undefined}
      actions={{ onEdit: vi.fn(), onLog: vi.fn() }} />)}</>)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion: motion, hasTouch: true })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet}:root{${tokens}}body{margin:0;padding:16px}</style>${markup}`)
      expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(false)
      for (const control of await page.locator('[data-habit-row-control="check"]').all()) {
        const rest = await completionPaint(control)
        await control.hover()
        expect(await completionPaint(control)).toBe(rest)
        await page.mouse.down()
        const { pressScale, circleScale } = checkPressScales(parent, motion)
        await expect.poll(() => control.evaluate((element) => element.getBoundingClientRect().width)).toBeCloseTo(48 * pressScale, 1)
        await expect.poll(() => control.locator('[data-habit-check]').evaluate((element) => element.getBoundingClientRect().width)).toBeCloseTo(HABIT_CHECK_SIZE * circleScale, 1)
        await assertCompletionFill(control, 1, pressScale, expect, circleScale)
        await page.mouse.move(0, 0)
        await page.mouse.up()
        await expect.poll(() => completionPaint(control)).toBe(rest)
      }
    } finally { await page.close() }
  })

  it.each(['light', 'dark'] as const)('keeps disabled and selection status checks unpainted in %s', async (mode) => {
    const mounted = render(<>{[false, true].flatMap((parent) => [false, true].flatMap((done) =>
      (['disabled', 'read-only', 'selection'] as const).map((kind) => <HabitRow key={`${parent}-${done}-${kind}`}
        habit={createMockHabit({ title: 'Read', isCompleted: done })} state={done ? 'done' : 'empty'}
        hasChildren={parent} childProgress={parent ? { done: done ? 3 : 1, total: 3 } : undefined}
        completionReadOnly={kind !== 'selection'} completionReason={kind === 'read-only' ? 'Read only' : undefined}
        selectMode={kind === 'selection'} />)))}</>)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    const page = await browser.newPage({ viewport: { width: 412, height: 1500 }, reducedMotion: 'reduce' })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet}:root{${tokens}}body{margin:0;padding:16px}</style>${markup}`)
      for (const check of await page.locator('[data-habit-check]').all()) {
        const paint = () => check.evaluate((element) => [element, ...element.querySelectorAll('*')].map((part) => ({ background: getComputedStyle(part).backgroundColor, border: getComputedStyle(part).boxShadow })))
        const rest = await paint()
        const bounds = await check.boundingBox()
        await page.mouse.move(bounds!.x + 14, bounds!.y + 14)
        expect(await paint()).toEqual(rest)
        await page.mouse.down()
        expect(await paint()).toEqual(rest)
        await page.mouse.move(0, 0)
        await page.mouse.up()
      }
    } finally { await page.close() }
  })

  it('lights the whole row from its body only, and never from a control', async () => {
    const mounted = render(<HabitRow habit={createMockHabit({ title: 'Read', description: 'Read two pages.' })}
      structuralColumn hasChildren actions={{ onEdit: vi.fn(), onLog: vi.fn(), onToggleExpand: vi.fn() }} />)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion: 'no-preference' })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet}:root{${tokens}}body{margin:0;padding:16px}</style>${markup}`)
      await page.bringToFront()
      const row = page.getByTestId('habit-row')
      const body = row.locator('[data-habit-row-body]')
      const hoverBody = () => body.hover({ position: { x: 12, y: 12 } })
      expect((await rowLight(row)).opacity).toBe('0')
      await hoverBody()
      await expect.poll(async () => (await rowLight(row)).opacity).toBe('1')
      expect((await rowLight(row)).width).toBeCloseTo(await row.evaluate((element) => element.getBoundingClientRect().width), 0)
      await page.mouse.down()
      expect((await rowLight(row)).opacity, 'a press keeps the light').toBe('1')
      await page.mouse.up()
      const controls = row.locator('[data-habit-row-control]:not(.sr-only)')
      expect(await controls.count()).toBe(2)
      for (const control of await controls.all()) {
        await hoverBody()
        await expect.poll(async () => (await rowLight(row)).opacity).toBe('1')
        await control.hover()
        await expect.poll(async () => (await rowLight(row)).opacity).toBe('0')
        await page.mouse.down()
        expect((await rowLight(row)).opacity).toBe('0')
        await page.mouse.up()
      }
    } finally { await page.close() }
  })
})
