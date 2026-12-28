import { measureTextOverflow } from './text-overflow-geometry'
import { expect, type Locator, type Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { formatPrice, monthlyEquivalent } from '@orbit/shared/utils/subscription-pricing'
import { subscriptionPlansFixtures } from '../../test-support/hermetic/mock-api/fixtures/subscription-plans'
import { test } from './upgrade-fixtures'


async function lineCountsOf(page: Page, selector: string): Promise<number[]> {
  return page.locator(`[data-upgrade-screen] ${selector}`).evaluateAll((elements) =>
    elements.filter((element) => element.checkVisibility()).map((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return new Set(Array.from(range.getClientRects()).filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size
    }))
}

async function renderedLineCounts(page: Page, label: string): Promise<number[]> {
  return page.locator('[data-upgrade-screen]').getByText(label, { exact: true }).evaluateAll((elements) =>
    elements.map((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return new Set(Array.from(range.getClientRects()).filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size
    }))
}

async function assertSubscriptionOutcome(upgradeScreen: Locator, state: string, messages: typeof en): Promise<void> {
  if (state === 'playCanceled') {
    await expect(upgradeScreen.locator('p').filter({ hasText: messages.upgrade.billing.plan.canceledBadge }).filter({ hasText: messages.upgrade.billing.plan.canceledBody })).toBeVisible()
  }
  if (state === 'lifetime' || state === 'pastDue') {
    await expect(upgradeScreen.locator('p.k-cap').filter({ hasText: messages.upgrade.billing.usage.aiMessages })).toBeVisible()
    await expect(upgradeScreen.getByRole('progressbar')).toHaveCount(0)
  } else if (state === 'lapsed') {
    await expect(upgradeScreen.getByText(messages.upgrade.billing.lapsed.title, { exact: true })).toBeVisible()
    await expect(upgradeScreen.getByText(messages.upgrade.billing.lapsed.lostCalendar, { exact: true })).toBeVisible()
    await expect(upgradeScreen.getByText(messages.upgrade.billing.lapsed.lostRetrospective, { exact: true })).toBeVisible()
    await expect(upgradeScreen.getByRole('progressbar')).toHaveCount(0)
  } else {
    await expect(upgradeScreen.getByRole('progressbar', { name: new RegExp(`^(${messages.upgrade.billing.usage.aiMessages}|${messages.upgrade.billing.usage.aiMessagesWeekly})$`) })).toBeVisible()
  }
}

for (const [locale, messages] of [['en', en], ['pt-BR', ptBr]] as const) {
  for (const subscriptionState of ['free', 'trial'] as const) {
    for (const width of [320, 1440] as const) {
      test.describe(`${locale} ${subscriptionState} at ${width}px`, () => {
        test.use({ appLocale: locale, subscriptionState, viewport: { width, height: 1400 } })

        test('keeps copy and actions inside the layout', async ({ page }) => {
          await page.goto('/upgrade')
          const upgradeScreen = page.locator('[data-upgrade-screen]')
          const pitchHeading = upgradeScreen.getByRole('heading', { level: 1 })
          await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
          await expect(pitchHeading, `${locale} ${subscriptionState}: pitch heading was not found`).toBeVisible({ timeout: 5000 })
          await expect(upgradeScreen.getByRole('link', { name: messages.upgrade.convert.stayFree, exact: true })).toBeVisible()
          await expect(upgradeScreen.getByRole('progressbar')).toHaveCount(0)
          await page.evaluate(() => document.fonts.ready)

          const overflows = await upgradeScreen.evaluate(measureTextOverflow, 'p,h1,h2,h3,a,button,span')
          expect(overflows, `copy stays inside the layout at ${width}px`).toEqual([])

          if (width === 320) {
            const documentWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))
            expect(documentWidth, `${locale} ${subscriptionState}: document width at 320px`).toBeLessThanOrEqual(width)
            const clippedActions = await upgradeScreen.locator('button, a').evaluateAll((actions) =>
              actions.filter((action) => action.checkVisibility()).filter((action) => {
                const bounds = action.getBoundingClientRect()
                return bounds.left < -0.5 || bounds.right > innerWidth + 0.5
              }).map((action) => action.textContent.trim()),
            )
            expect(clippedActions, `${locale} ${subscriptionState}: actions stay inside 320px`).toEqual([])
          }

          const titleLines = await lineCountsOf(page, 'h1 [data-scene="title-line"]')
          expect(titleLines.length, 'the title draws its lines').toBeGreaterThan(0)
          expect(titleLines.every((count) => count === 1), `each drawn title line stays on one rendered line; lines=${titleLines.join(',')}`).toBe(true)
          expect(await pitchHeading.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize)), 'the title keeps a large size').toBeGreaterThanOrEqual(28)

          const plans = subscriptionPlansFixtures[locale === 'pt-BR' ? 'brl' : 'usd']
          const monthlyPrice = formatPrice(plans.monthly.unitAmount, plans.currency)
          const yearlyEquivalentPrice = formatPrice(monthlyEquivalent(plans.yearly.unitAmount), plans.currency)
          const deals = upgradeScreen.getByRole('radiogroup')
          await expect(deals.getByRole('radio')).toHaveCount(2)
          await expect(deals.locator('strong').getByText(monthlyPrice, { exact: true })).toBeVisible()
          await expect(deals.locator('strong').getByText(yearlyEquivalentPrice, { exact: true })).toBeVisible()
          await expect(deals.getByText(`${formatPrice(plans.yearly.unitAmount, plans.currency)}${messages.upgrade.plans.yearly.period}`, { exact: true })).toBeVisible()
          if (width > 320) {
            for (const selector of ['.k-deal small', '.k-deal strong', '.k-deal span', '[data-fit="label"]', 'section dt', 'section dd']) {
              const counts = await lineCountsOf(page, selector)
              expect(counts.length, `${selector} is present at ${width}px`).toBeGreaterThan(0)
              expect(counts.every((count) => count === 1), `${selector} stays on one line at ${width}px; lines=${counts.join(',')}`).toBe(true)
            }
          }
          const equivalent = messages.upgrade.plans.yearly.equivalent
            .replace('{price}', yearlyEquivalentPrice)
            .replace('{percent}', String(plans.savingsPercent))
          await expect(upgradeScreen.getByText(equivalent, { exact: true })).toBeVisible()

          const allowance = upgradeScreen.getByRole('region', { name: messages.upgrade.convert.allowanceLabel })
          await expect(allowance.getByText(messages.upgrade.convert.freeAllowance, { exact: true })).toBeVisible()
          await expect(allowance.getByText(messages.upgrade.convert.proAllowance, { exact: true })).toBeVisible()
          const sizes = await allowance.locator('dd').evaluateAll((values) => values.map((value) => getComputedStyle(value).fontSize))
          expect(new Set(sizes).size, 'the two allowance numbers share one size').toBe(1)
        })
      })
    }
  }

  for (const subscriptionState of ['stripe', 'play', 'playCanceled', 'lifetime', 'canceled', 'pastDue', 'lapsed', 'loading', 'loadFailed', 'offline', 'portalOpening', 'portalFailed'] as const) {
    for (const width of [320, 640] as const) {
      test.describe(`${locale} ${subscriptionState} at ${width}px`, () => {
        test.use({ appLocale: locale, subscriptionState, viewport: { width, height: 1400 } })

        test('keeps subscription management copy inside its box', async ({ page }) => {
          await page.goto('/upgrade')
          const upgradeScreen = page.locator('[data-upgrade-screen]')
          if (subscriptionState === 'loading') {
            await expect(upgradeScreen.locator('[aria-busy="true"]').first()).toBeVisible()
          } else if (subscriptionState === 'loadFailed') {
            await expect(upgradeScreen.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15000 })
            await expect(upgradeScreen.getByRole('button', { name: messages.upgrade.billing.retry, exact: true })).toBeVisible()
          } else {
            await assertSubscriptionOutcome(upgradeScreen, subscriptionState, messages)
            await page.evaluate(() => document.fonts.ready)
            if (subscriptionState === 'offline') {
              await page.context().setOffline(true)
              await expect(upgradeScreen).toHaveAttribute('data-state', 'offline')
            }
            if (subscriptionState === 'portalOpening' || subscriptionState === 'portalFailed') {
              await upgradeScreen.getByRole('button', { name: messages.upgrade.billing.actions.manage, exact: true }).click()
              await expect(upgradeScreen).toHaveAttribute('data-state', subscriptionState === 'portalOpening' ? 'portal-opening' : 'portal-failed')
            }
          }
          await page.evaluate(() => document.fonts.ready)

          const overflows = await upgradeScreen.evaluate(measureTextOverflow, 'p,h1,h2,a,button,span')
          expect(overflows, `subscription copy stays inside the layout at ${width}px`).toEqual([])

          const usageLines = await lineCountsOf(page, subscriptionState === 'lifetime' || subscriptionState === 'pastDue' ? 'p.k-cap >> nth=0' : '[role="progressbar"] ~ small')
          if (subscriptionState === 'lapsed' || subscriptionState === 'loading' || subscriptionState === 'loadFailed') {
            expect(usageLines).toEqual([])
          } else {
            expect(usageLines.length).toBeGreaterThan(0)
            expect(usageLines.every((count) => count === 1)).toBe(true)
          }
          if (subscriptionState === 'stripe') {
            const values = await lineCountsOf(page, '[data-slot="list-row-value"]')
            expect(values.length, 'the plan price, the card end and the invoice price show').toBe(3)
            expect(values.every((count) => count <= 2), `a value row takes two lines at most; lines=${values.join(',')}`).toBe(true)
            expect(await renderedLineCounts(page, '•••• 4242'), 'the card end stays on one line').toEqual([1])
          }
        })
      })
    }
  }

  // WHY: a tablet held sideways or a small notebook window is 1024 to 1221 wide with the side column open. The words take at most 52% of the page there, so both prices stay whole. https://github.com/orbit-habits/orbit-tickets/issues/3174
  for (const subscriptionState of ['free', 'trial'] as const) {
    for (const [width, height] of [[1024, 768], [1180, 820]] as const) {
      test.describe(`${locale} ${subscriptionState} at ${width}x${height}`, () => {
        test.use({ appLocale: locale, subscriptionState, viewport: { width, height } })

        test('shows both prices, the actions and the title whole inside the window', async ({ page }) => {
          await page.goto('/upgrade')
          const upgradeScreen = page.locator('[data-upgrade-screen]')
          const deals = upgradeScreen.getByRole('radiogroup')
          await expect(deals.getByRole('radio')).toHaveCount(2)
          await page.evaluate(() => document.fonts.ready)
          const plans = subscriptionPlansFixtures[locale === 'pt-BR' ? 'brl' : 'usd']
          const subscribe = upgradeScreen.locator('.k-moment-side button').first()
          const stay = upgradeScreen.getByRole('link', { name: messages.upgrade.convert.stayFree, exact: true })
          await expect(deals.locator('strong').getByText(formatPrice(plans.monthly.unitAmount, plans.currency), { exact: true })).toBeVisible()
          await expect(subscribe).toBeVisible()
          await expect(stay).toBeVisible()

          const cut = await upgradeScreen.locator('[role="radio"], [role="radio"] strong, .k-moment-side button, .k-moment-side a, [data-scene="title-line"]').evaluateAll((parts) => parts.map((part) => {
            const box = part.getBoundingClientRect()
            let clipped = box.left < 0 || box.top < 0 || box.right > innerWidth + 0.5 || box.bottom > innerHeight + 0.5
            for (let parent = part.parentElement; parent && !clipped; parent = parent.parentElement) {
              if (getComputedStyle(parent).overflowX === 'visible') continue
              const room = parent.getBoundingClientRect()
              clipped = box.left < room.left - 0.5 || box.right > room.right + 0.5
            }
            return clipped ? part.textContent.trim() : null
          }).filter(Boolean))
          expect(cut, `${locale} ${subscriptionState}: each price, action and title line is whole at ${width}x${height}`).toEqual([])

          const back = (await page.locator('[data-screen="moment"] > .k-top button').first().boundingBox())!
          const title = (await upgradeScreen.locator('.k-big').first().boundingBox())!
          expect(title.y, 'the title starts under the back arrow').toBeGreaterThanOrEqual(back.y + back.height)
          const overflows = await upgradeScreen.evaluate(measureTextOverflow, '.k-moment-side p,.k-moment-side span,.k-moment-side strong,h1')
          expect(overflows, 'the words of the prices stay inside their boxes').toEqual([])
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'no sideways scroll').toBe(0)
        })
      })
    }
  }
}
