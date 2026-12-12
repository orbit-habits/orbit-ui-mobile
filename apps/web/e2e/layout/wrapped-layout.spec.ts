import { expect } from '@playwright/test'
import { test } from './layout-test'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { createMockRecap } from '@orbit/shared/__tests__/factories'
import { recapResponseSchema } from '@orbit/shared/types/gamification'
import { profileSchema } from '@orbit/shared/types/profile'
import { buildRecapRequestUrl, buildWrappedSlides } from '@orbit/shared/utils'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { resolveWebThemeVariables } from '../../lib/theme-dom'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession } from './profile-session'

const recap = recapResponseSchema.parse(createMockRecap())
const finalSlideIndex = buildWrappedSlides(recap).length - 1
const themeVariables = resolveWebThemeVariables('orange', 'dark')

function computedCssColor(value: string): string {
  if (value.startsWith('#')) {
    const channels = [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16))
    return `rgb(${channels.join(', ')})`
  }
  return value.replace(/\s*,\s*/g, ', ')
}

const optionBackground = computedCssColor(themeVariables['--bg-card']!)
const selectedRing = `${computedCssColor(themeVariables['--primary']!)} 0px 0px 0px 2px inset`

for (const [locale, messages] of [['en', en], ['pt-BR', ptBr]] as const) {
  for (const [width, height] of [[320, 1400], [412, 1400], [640, 1400], [1440, 1400], [412, 700], [500, 706]] as const) {
    test.describe(`${locale} Wrapped final page at ${width} by ${height}`, () => {
      test.use({ viewport: { width, height }, guidedFlows: true })

      test('keeps the Pager actions visible without horizontal overflow', async ({ page, context }) => {
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        const profile = profileSchema.parse({ ...profileFixture, language: locale })
        await setLayoutProfileSession(context, profile)
        await context.addInitScript(() => {
          Object.defineProperties(navigator, {
            share: { configurable: true, value: async () => undefined },
            canShare: { configurable: true, value: () => true },
          })
        })
        await context.route(`${LAYOUT_ORIGIN}${buildRecapRequestUrl('week')}`,
          (route) => route.fulfill({ json: recap }))

        await page.goto('/wrapped')
        const periodGroup = page.getByRole('group', { name: messages.wrapped.periodQuestion })
        await expect(periodGroup.getByRole('button')).toHaveCount(3)
        const chipStyles = await periodGroup.getByRole('button').evaluateAll((buttons) => {
          return buttons.map((button) => {
            const selected = button.getAttribute('aria-pressed') === 'true'
            const style = getComputedStyle(button)
            return {
              selected,
              fontSize: style.fontSize,
              background: style.backgroundColor,
              ring: style.boxShadow,
              height: button.getBoundingClientRect().height,
            }
          })
        })
        expect(chipStyles.filter((chip) => chip.selected)).toHaveLength(1)
        for (const chip of chipStyles) {
          expect(chip.fontSize).toBe('17px')
          expect(chip.background).toBe(optionBackground)
          expect(chip.ring).toBe(chip.selected ? selectedRing : 'none')
          expect(chip.height).toBeGreaterThanOrEqual(48)
        }
        await page.getByRole('button', { name: messages.wrapped.start, exact: true }).click()
        for (const id of ['wrapped-previous-zone', 'wrapped-next-zone']) {
          const zone = page.getByTestId(id)
          await expect(zone).toHaveAttribute('tabindex', '-1')
          await expect(zone.locator('..')).toHaveAttribute('aria-hidden', 'true')
        }
        if (width === 412) {
          await page.evaluate(() => document.fonts.ready)
          const frame = await page.getByTestId('wrapped-frame').boundingBox()
          const introTitle = await page.getByTestId('wrapped-slide-intro').locator('h1').boundingBox()
          expect(frame).not.toBeNull()
          expect(introTitle).not.toBeNull()
          expect(Math.abs(introTitle!.x - frame!.x - 16)).toBeLessThanOrEqual(1)
        }
        const pager = page.getByTestId('wrapped-pager')
        for (let index = 0; index < finalSlideIndex; index += 1) {
          await pager.getByRole('button', { name: messages.wrapped.next, exact: true }).click()
        }
        await expect(page.getByTestId('wrapped-slide-share')).toBeVisible()
        await page.evaluate(() => document.fonts.ready)

        const activeActions = pager.locator('[data-slot="action-row"]')
        await expect(activeActions).toBeVisible()
        await expect(activeActions.getByRole('button', { name: messages.wrapped.previous, exact: true })).toBeVisible()
        await expect(activeActions.getByRole('button', { name: messages.shareCard.share, exact: true })).toBeVisible()
        await expect(activeActions.getByRole('button', { name: messages.shareCard.download, exact: true })).toBeVisible()
        await expect(activeActions.locator('[data-size="md"]')).toHaveCount(0)

        const geometry = await activeActions.evaluate((row) => {
          const bounds = row.getBoundingClientRect()
          const buttons = [...row.querySelectorAll('button')].map((button) => {
            const { left, right, top, bottom, width: buttonWidth } = button.getBoundingClientRect()
            return { left, right, top, bottom, width: buttonWidth }
          })
          return { width: bounds.width, right: bounds.right, buttons }
        })
        expect(geometry.buttons).toHaveLength(3)
        expect(geometry.buttons.at(-1)!.right).toBeCloseTo(geometry.right, 1)
        const requiredWidth = geometry.buttons.reduce((sum, button) => sum + button.width, 24)
        if (requiredWidth <= geometry.width) {
          expect(new Set(geometry.buttons.map((button) => button.top)).size).toBe(1)
          for (let index = 1; index < geometry.buttons.length; index += 1) {
            expect(geometry.buttons[index]!.left - geometry.buttons[index - 1]!.right).toBeCloseTo(12, 1)
          }
        }

        const header = page.getByTestId('wrapped-header')
        const scroller = page.getByTestId('wrapped-page-scroll')
        const headerAtStart = await header.boundingBox()
        const pagerAtStart = await pager.boundingBox()
        expect(headerAtStart).not.toBeNull()
        expect(pagerAtStart).not.toBeNull()
        expect(headerAtStart!.y).toBeGreaterThanOrEqual(0)
        expect(headerAtStart!.y + headerAtStart!.height).toBeLessThanOrEqual(height)
        expect(pagerAtStart!.y + pagerAtStart!.height).toBeLessThanOrEqual(height)
        await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight })
        expect(await header.boundingBox()).toEqual(headerAtStart)
        expect(await pager.boundingBox()).toEqual(pagerAtStart)
        const closeBounds = await header.getByRole('button', { name: messages.wrapped.close }).boundingBox()
        expect(closeBounds).not.toBeNull()
        expect(closeBounds!.y).toBeGreaterThanOrEqual(0)
        expect(closeBounds!.y + closeBounds!.height).toBeLessThanOrEqual(height)
        const preview = await page.getByTestId('wrapped-slide-share').locator('[data-wrapped-figure="primary"]').boundingBox()
        expect(preview).not.toBeNull()
        expect(preview!.y + preview!.height).toBeLessThanOrEqual(pagerAtStart!.y + 0.5)

        const documentWidth = await page.evaluate(() => Math.max(
          document.documentElement.scrollWidth,
          document.body.scrollWidth,
        ))
        expect(documentWidth, `document width at ${width}px`).toBeLessThanOrEqual(width)

        const clippedActions = await pager.locator('button').evaluateAll((buttons) => {
          const pagerBounds = buttons[0]?.closest('[data-testid="wrapped-pager"]')?.getBoundingClientRect()
          if (!pagerBounds) return ['Pager missing']
          return buttons.filter((button) => {
            const bounds = button.getBoundingClientRect()
            if (bounds.width === 0 || bounds.height === 0) return false
            return bounds.left < Math.max(0, pagerBounds.left) - 0.5
              || bounds.right > Math.min(innerWidth, pagerBounds.right) + 0.5
          }).map((button) => button.textContent.trim())
        })
        expect(clippedActions, `Pager actions stay inside the viewport at ${width}px`).toEqual([])
      })
    })
  }

  for (const width of [1000, 1024, 1440] as const) {
    test.describe(`${locale} Wrapped frame at ${width}px`, () => {
      test.use({ viewport: { width, height: 900 }, guidedFlows: true })

      test('centres the cover and player with the wide slide treatment at the breakpoint', async ({ page, context }) => {
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        const profile = profileSchema.parse({ ...profileFixture, language: locale })
        await setLayoutProfileSession(context, profile)
        await context.route(`${LAYOUT_ORIGIN}${buildRecapRequestUrl('week')}`,
          (route) => route.fulfill({ json: recap }))

        await page.goto('/wrapped')
        await page.evaluate(() => document.fonts.ready)
        const mark = await page.locator('[data-wrapped-cover-block] svg[data-asset="orbit-mascot"]').boundingBox()
        const coverTitle = await page.locator('main h1').boundingBox()
        const back = await page.getByRole('button', { name: messages.common.backToProfile }).boundingBox()
        const frameLeft = (width - 900) / 2
        expect(mark).not.toBeNull()
        expect(coverTitle).not.toBeNull()
        expect(back).not.toBeNull()
        expect(Math.abs(mark!.x + mark!.width / 2 - width / 2)).toBeLessThanOrEqual(1)
        expect(Math.abs(coverTitle!.x + coverTitle!.width / 2 - width / 2)).toBeLessThanOrEqual(1)
        expect(back!.x).toBeGreaterThanOrEqual(frameLeft)

        await page.getByRole('button', { name: messages.wrapped.start, exact: true }).click()
        const frame = await page.getByTestId('wrapped-frame').boundingBox()
        expect(frame).not.toBeNull()
        expect(Math.abs(frame!.width - 900)).toBeLessThanOrEqual(1)
        expect(Math.abs(frame!.x - (width - frame!.x - frame!.width))).toBeLessThanOrEqual(1)

        const wide = width >= 1024
        const intro = page.getByTestId('wrapped-slide-intro')
        const introPadding = await intro.evaluate((element) => {
          const style = getComputedStyle(element)
          return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft]
        })
        expect(introPadding).toEqual(wide
          ? ['48px', '64px', '48px', '64px']
          : ['24px', '16px', '24px', '16px'])
        expect(await intro.locator('h1').evaluate((element) => getComputedStyle(element).fontSize))
          .toBe(wide ? '44px' : '34px')

        if (wide) {
          const pager = page.getByTestId('wrapped-pager')
          for (let index = 0; index < finalSlideIndex; index += 1) {
            await pager.getByRole('button', { name: messages.wrapped.next, exact: true }).click()
            const padding = await page.getByTestId('wrapped-slide-travel').locator('[data-testid^="wrapped-slide-"]').evaluate((element) => {
              const style = getComputedStyle(element)
              return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft]
            })
            expect(padding).toEqual(['48px', '64px', '48px', '64px'])
          }
        }
      })
    })
  }
}
