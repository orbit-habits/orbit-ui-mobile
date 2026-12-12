import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { CalendarHeader } from '@/app/(app)/calendar/_components/calendar-shell'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { PillButton } from '@/components/ui/pill-button'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import type { Locator, Page } from '@playwright/test'
import { readControlPaint } from '@/e2e/layout/control-paint'
import { expectFullTouchTarget, expectHoverOnHitArea } from '@/e2e/layout/press-shape-helpers'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from './chromium'

type Evaluate = (read: unknown, argument?: unknown) => Promise<unknown>

describe('press shape hover sampling in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await launch
  })

  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })

  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function renderPill(styles = '') {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
    await page.bringToFront()
    const variables = Object.entries(resolveWebThemeVariables('orange', 'dark'))
      .map(([name, value]) => `${name}: ${value};`).join(' ')
    const markup = renderToStaticMarkup(<PillButton variant="ghost">Cancel</PillButton>)
    await page.setContent(`<!doctype html><style>${stylesheet}
      :root { ${variables} }
      body { padding: 80px; }
      ${styles}
    </style>${markup}`)
    return page
  }

  function replaceAtHoveredRead(page: Page, control: Locator, hoveredRead: number, staleEvaluations: number) {
    const evaluate = control.evaluate.bind(control) as Evaluate
    const state = { hoveredReads: 0, staleLeft: 0, replaced: false }
    let stale: Awaited<ReturnType<Locator['elementHandle']>>
    control.evaluate = (async (read: unknown, argument?: unknown) => {
      if (!state.replaced && read === readControlPaint && await page.locator('button:hover').count()
        && ++state.hoveredReads === hoveredRead) {
        state.replaced = true
        state.staleLeft = staleEvaluations
        stale = await control.elementHandle()
        await page.evaluate(() => { const button = document.querySelector('button')!; button.replaceWith(button.cloneNode(true)) })
      }
      if (state.staleLeft === 0) return evaluate(read, argument)
      state.staleLeft -= 1
      return (stale!.evaluate.bind(stale) as Evaluate)(read, argument)
    }) as Locator['evaluate']
    return state
  }

  it('waits for the previous hover fill to leave before reading the resting state', async () => {
    const page = await renderPill(`
      button { transition: background-color 600ms steps(1, end); }
      button:hover { transition: none; }
    `)
    try {
      const control = page.getByRole('button', { name: 'Cancel' })
      await control.hover()
      await expectHoverOnHitArea(control, 'pill', '--bg-hover')
    } finally {
      await page.close()
    }
  })

  it.each([412, 1280])('measures the real calendar and grouped row fill owners at %spx', async (width) => {
    const page = await renderPill()
    await page.setViewportSize({ width, height: 915 })
    const markup = renderToStaticMarkup(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <CalendarHeader currentMonth={new Date(2026, 8, 1)} todayKey="2026-10-12"
        previousMonthLabel="Previous month" nextMonthLabel="Next month"
        onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()} />
      <CalendarHeader currentMonth={new Date(2026, 8, 1)} todayKey="2026-10-12"
        previousMonthLabel="Previous month" nextMonthLabel="Next month"
        onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()}
        period={{ view: 'week', label: 'Week', previousLabel: 'Previous week', nextLabel: 'Next week', onPrevious: vi.fn(), onNext: vi.fn(), onCurrent: vi.fn() }} />
      <SettingsGroup><ListRow title="Settings row" onClick={vi.fn()} /><ListRow title="Next row" onClick={vi.fn()} /></SettingsGroup>
      <div style={{ padding: 16 }}><ListRow placement="column" title="Column row" onClick={vi.fn()} /></div>
    </NextIntlClientProvider>)
    try {
      await page.locator('body').evaluate((body, markup) => { body.innerHTML = markup }, markup)
      for (const [label, radius] of [['Previous month', 'pill'], ['Next month', 'pill'], [`September, ${en.calendar.monthPicker}`, 12], ['Previous week', 'pill'], ['Next week', 'pill'], [en.calendar.period.goToCurrent.replace('{period}', 'Week'), 12], ['Settings row', 12], ['Column row', 12]] as const) {
        const control = page.getByRole('button', { name: label, exact: true })
        await expectFullTouchTarget(control, radius, '--bg-hover')
      }
      await page.addStyleTag({ content: 'button[aria-label="Previous month"]:hover::before { content: ""; position: absolute; inset: 8px; border-radius: inherit; background: var(--bg-hover); pointer-events: none; }' })
      await expect(expectFullTouchTarget(page.getByRole('button', { name: 'Previous month', exact: true }), 'pill', '--bg-hover'))
        .rejects.toThrow('the fill reaches the left paint edge')
    } finally { await page.close() }
  })

  it('waits for a separate fill layer to lose its previous hover opacity', async () => {
    const page = await renderPill(`
      [data-press-fill] { position: absolute; inset: 0; border-radius: inherit;
        pointer-events: none; background: var(--bg-hover-opaque); opacity: 0;
        transition: opacity 600ms steps(1, end); }
      button:hover [data-press-fill] { opacity: 1; transition: none; }
    `)
    try {
      const control = page.getByRole('button', { name: 'Cancel' })
      await control.evaluate((element) => {
        const fill = document.createElement('span')
        fill.setAttribute('data-press-fill', '')
        fill.setAttribute('aria-hidden', 'true')
        element.append(fill)
      })
      await control.hover()
      await expectHoverOnHitArea(control, 'pill', '--bg-hover-opaque')
    } finally {
      await page.close()
    }
  })

  it('waits for an exiting overlay to uncover the hover point', async () => {
    const page = await renderPill(`
      [data-overlay] { position: fixed; inset: 0; z-index: 1;
        animation: uncover 800ms steps(1, end) forwards; }
      @keyframes uncover { to { transform: translateX(100%); } }
    `)
    try {
      await page.evaluate(() => {
        const overlay = document.createElement('div')
        overlay.setAttribute('data-overlay', '')
        document.body.append(overlay)
      })
      const control = page.getByRole('button', { name: 'Cancel' })
      expect(await control.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        return element.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2))
      })).toBe(false)
      await expectHoverOnHitArea(control, 'pill', '--bg-hover')
    } finally {
      await page.close()
    }
  })

  it('waits for the owning surface entrance even when the hit box is already still', async () => {
    const page = await renderPill(`
      @keyframes enter { from { opacity: 0.1; } to { opacity: 1; } }
    `)
    try {
      const control = page.getByRole('button', { name: 'Cancel' })
      await control.evaluate((element) => {
        const surface = document.createElement('section')
        surface.style.animation = 'enter 800ms steps(1, end)'
        element.before(surface)
        surface.append(element)
      })
      await expectHoverOnHitArea(control, 'pill', '--bg-hover')
      expect(await control.evaluate((element) => getComputedStyle(element.parentElement!).opacity)).toBe('1')
    } finally {
      await page.close()
    }
  })

  it('settles hover without waiting on an infinite pulse, and reduced motion settles the pulse at once', async () => {
    const page = await renderPill(`
      [data-loading] { animation: loading 1s linear infinite; }
      @keyframes loading { 50% { opacity: 0.55; } }
    `)
    try {
      await page.evaluate(() => {
        const loading = document.createElement('span')
        loading.setAttribute('data-loading', '')
        loading.setAttribute('aria-hidden', 'true')
        document.querySelector('button')!.append(loading)
      })
      const pulseEnds = () => page.locator('[data-loading]').evaluate((element) => element.getAnimations().map((animation) => animation.effect!.getComputedTiming().endTime))
      expect(await pulseEnds()).toEqual([Infinity])
      const control = page.getByRole('button', { name: 'Cancel' })
      await control.hover()
      await expectHoverOnHitArea(control, 'pill', '--bg-hover')
      await page.mouse.move(0, 0)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await expect.poll(pulseEnds).toEqual([])
      await control.hover()
      await expectHoverOnHitArea(control, 'pill', '--bg-hover')
    } finally {
      await page.close()
    }
  })

  it('rejects a pill whose hover fill has been removed', async () => {
    const page = await renderPill('button:hover { background: transparent !important; }')
    try {
      await expect(expectHoverOnHitArea(page.getByRole('button', { name: 'Cancel' }), 'pill'))
        .rejects.toThrow('the painted hit area responds to hover')
    } finally {
      await page.close()
    }
  })

  it('does not count a hover read of a replaced pill as a hover fill', async () => {
    const page = await renderPill('button:hover { background: transparent !important; }')
    try {
      const control = page.getByRole('button', { name: 'Cancel' })
      const state = replaceAtHoveredRead(page, control, 1, 1)
      await expect(expectHoverOnHitArea(control, 'pill')).rejects.toThrow('the painted hit area responds to hover')
      expect(state.replaced).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('does not pass the fill token check on a last read of a replaced pill', async () => {
    const page = await renderPill('button:hover { background: rgb(255, 0, 0) !important; }')
    try {
      const control = page.getByRole('button', { name: 'Cancel' })
      const state = replaceAtHoveredRead(page, control, 2, 3)
      await expect(expectHoverOnHitArea(control, 'pill', '--bg-hover')).rejects.toThrow('the interaction uses --bg-hover')
      expect(state.replaced).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('reads the touch target again when the pill is replaced at its size read', async () => {
    const page = await renderPill()
    try {
      const control = page.getByRole('button', { name: 'Cancel' })
      const state = replaceAtHoveredRead(page, control, 3, 3)
      await expectFullTouchTarget(control, 'pill', '--bg-hover')
      expect(state.replaced).toBe(true)
    } finally {
      await page.close()
    }
  })
})
