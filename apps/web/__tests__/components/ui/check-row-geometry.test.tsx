import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { CheckRow } from '@/components/ui/check-row'
import { ListRow } from '@/components/ui/list-row'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PersonalText } from '@/components/ui/personal-text'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { expectFillShape, expectInteractionFill } from '@/e2e/layout/label-interaction-fill'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { readExpandedControlGeometry } from '@/e2e/layout/expanded-control-geometry'
import { inspectInteractionFill } from '@/e2e/layout/interaction-fill-geometry'
import { INTERACTION_FILL_CLEARANCE } from '@orbit/shared/theme'

type Locator = ReturnType<Awaited<ReturnType<Browser['newPage']>>['locator']>

async function expectRowHoverUnderlinesName(control: Locator) {
  const name = () => control.evaluate((element) => {
    const host = (element.querySelector('[data-slot="list-row-title"]') ?? element.querySelector('[data-slot="list-row-content"]'))!
    const owner = host.closest('b') ?? host.closest('[data-slot="list-row-content"]')!
    return { underline: getComputedStyle(owner).textDecorationLine.includes('underline'), fill: getComputedStyle(element).backgroundColor }
  })
  await control.page().mouse.move(0, 0)
  const resting = await name()
  await control.hover()
  await expect.poll(async () => (await name()).underline, { message: 'a row that you can press underlines its name on hover' }).toBe(true)
  expect(resting.underline).toBe(false)
  expect((await name()).fill).toBe(resting.fill)
}

describe('personal checkbox interaction fills in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([320, 360, 384, 412, 600].flatMap((width) => [en, ptBR].flatMap((words) => [1, 2].map((textScale) => ({ width, words, textScale })))))('aligns compact options and grows rows at $width, scale $textScale', async ({ width, words, textScale }) => {
    const markup = renderToStaticMarkup(<div style={{ padding: 24 }}>
      <h2>{words.calendar.options}</h2>
      <CheckRow placement="column" label={words.calendar.showRecurring} checked onChange={vi.fn()} />
      <ListRow placement="column" textMode="label" title={words.calendar.googleCalendar} onClick={vi.fn()} />
      <ListRow placement="column" textMode="label" title={words.calendar.legendTitle} onClick={vi.fn()} />
    </div>)
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${variables}"><style>${stylesheet}:root { font-size: ${16 * textScale}px; }</style><body>${markup}</body></html>`)
      await loadAppFonts(page)
      for (const label of [words.calendar.showRecurring, words.calendar.googleCalendar, words.calendar.legendTitle]) {
        const control = page.getByRole(label === words.calendar.showRecurring ? 'checkbox' : 'button', { name: label, exact: true })
        const geometry = await control.evaluate((element) => {
          const label = element.querySelector('[data-slot="list-row-title"]') ?? element.querySelector('[data-slot="list-row-content"] > span')!
          const range = document.createRange()
          range.selectNodeContents(label)
          const style = getComputedStyle(label)
          const tick = element.querySelector('svg')?.getBoundingClientRect()
          return { left: range.getBoundingClientRect().left, height: element.getBoundingClientRect().height, lines: range.getClientRects().length, fontSize: style.fontSize, fontWeight: style.fontWeight, clipped: label.scrollHeight > label.clientHeight || label.scrollWidth > label.clientWidth, tickCenter: tick ? tick.top + tick.height / 2 : undefined, firstLineCenter: label.getBoundingClientRect().top + Number.parseFloat(style.lineHeight) / 2 }
        })
        expect(geometry.left).toBe(24)
        expect(geometry.height).toBeGreaterThanOrEqual(50)
        expect(geometry.clipped).toBe(false)
        expect(geometry.fontSize).toBe(`${16 * textScale}px`)
        expect(geometry.fontWeight).toBe('500')
        if (textScale === 1) expect(geometry.lines).toBe(1)
        else {
          expect(geometry.height).toBeGreaterThan(50)
          if (label === words.calendar.showRecurring) expect(geometry.tickCenter).toBeCloseTo(geometry.firstLineCenter, 0)
        }
        await expectRowHoverUnderlinesName(control)
      }
    } finally { await page.close() }
  })

  it('draws the line of a name through each word, on hover and after a check', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 600 } })
    try {
      const row = (state: string) => renderToStaticMarkup(<div className={`k-row ${state}`}><button type="button" className="k-open"><span className="k-txt"><b><PersonalText>Read the new errors</PersonalText></b></span></button></div>)
      await page.setContent(`<!DOCTYPE html><html><style>${stylesheet}</style><body>${row('')}${row('k-done')}</body></html>`)
      const lines = (index: number) => page.locator('.k-row').nth(index).locator('[data-personal-text] > span').evaluateAll((words) => words.map((word) => getComputedStyle(word).textDecorationLine))
      expect(await lines(0)).toEqual(['none', 'none', 'none', 'none'])
      expect(await lines(1)).toEqual(['line-through', 'line-through', 'line-through', 'line-through'])
      await page.locator('.k-open').first().hover()
      await expect.poll(() => lines(0)).toEqual(['underline', 'underline', 'underline', 'underline'])
    } finally { await page.close() }
  })

  it.each([412, 1352].flatMap((width) => [false, true].flatMap((checked) => (['light', 'dark'] as const).flatMap((mode) => (['inset', 'column'] as const).flatMap((placement) => ([undefined, 'calendar-day'] as const).map(variant => ({ width, checked, mode, placement, variant })))))))('pads both controls in $mode at $width, checked $checked, placement $placement, variant $variant', async ({ width, checked, mode, placement, variant }) => {
    const markup = renderToStaticMarkup(<CheckRow placement={placement} variant={variant} label="Family calendar" textMode="personal" checked={checked} onChange={vi.fn()} onOpenLabel={vi.fn()} />)
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="${mode}" style="${variables}"><style>${stylesheet}</style><body style="padding:32px">${markup}</body></html>`)
      const checkbox = page.getByRole('checkbox', { name: 'Family calendar', exact: true })
      const label = page.getByRole('button', { name: 'Family calendar', exact: true })
      const insets = await label.evaluate((element) => {
        const row = element.closest('[data-slot="list-row-body"]')!.getBoundingClientRect()
        const label = element.getBoundingClientRect()
        const body = element.closest('[data-slot="list-row-body"]')!
        const graphic = body.querySelector('[data-slot="checkbox-box"], [data-slot="calendar-day-circle"]')!.getBoundingClientRect()
        return { start: label.left - row.left, end: row.right - graphic.right, gap: graphic.left - label.right,
          padding: [getComputedStyle(body).paddingLeft, getComputedStyle(body).paddingRight] }
      })
      expect(insets).toMatchObject({ start: 16, end: variant === 'calendar-day' ? 16 : 20, gap: 16 })
      expect(insets.padding).toEqual(['16px', variant === 'calendar-day' ? '16px' : '4px'])
      const hit = await checkbox.evaluate(readExpandedControlGeometry)
      expect(hit.width).toBeGreaterThanOrEqual(48)
      expect(hit.height).toBeGreaterThanOrEqual(48)
      expect(hit.edgeHits).toEqual([true, true, true, true])
      await expectInteractionFill(checkbox)
      await expectInteractionFill(label)
      const contents = await checkbox.evaluate((control) => {
        const fill = control.querySelector('[data-press-fill]')!
        return { checkboxInFill: Boolean(fill.querySelector('[data-slot="checkbox-box"], [data-slot="calendar-day-circle"]')), graphicCount: fill.querySelectorAll('svg').length }
      })
      expect(contents.checkboxInFill).toBe(true)
      expect(contents.graphicCount).toBeGreaterThan(0)
      const bounds = (await checkbox.boundingBox())!
      await checkbox.evaluate((element) => element.addEventListener('click', () => element.setAttribute('data-activated', 'true')))
      await page.mouse.click(bounds.x + 4, bounds.y + bounds.height / 2)
      expect(await checkbox.getAttribute('data-activated')).toBe('true')
      await checkbox.evaluate((element) => element.removeAttribute('data-activated'))
      await checkbox.focus()
      await page.keyboard.press('Space')
      await checkbox.evaluate(async (element) => { await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)) })
      await expectFillShape(checkbox, 'focus')
      const paint = await checkbox.evaluate(inspectInteractionFill, INTERACTION_FILL_CLEARANCE)
      expect(paint.violations).toEqual([])
      expect(await checkbox.getAttribute('data-activated')).toBe('true')
    } finally { await page.close() }
  })
})
