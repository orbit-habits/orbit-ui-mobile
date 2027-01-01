import type { Locator, Page } from '@playwright/test'
import { addDays, subDays } from 'date-fns'
import { formatAPIDate } from '@orbit/shared/utils/dates'
import { expect, test } from './support'

test.use({ hasTouch: true, isMobile: true })

async function swipe(page: Page, direction: 'left' | 'right', y?: number, edge = false) {
  const { width, height } = page.viewportSize()!
  const sign = direction === 'left' ? -1 : 1
  const x = width / 2 - sign * (edge ? width / 2 - 16 : 135)
  const session = await page.context().newCDPSession(page)
  const start = (Date.now() - 250) / 1000
  for (let step = 0; step <= 11; step++) {
    await session.send('Input.dispatchTouchEvent', {
      type: step === 0 ? 'touchStart' : step === 11 ? 'touchEnd' : 'touchMove',
      timestamp: start + Math.min(step, 10) * 0.025,
      touchPoints: step === 11 ? [] : [{ x: x + sign * step * 27, y: y ?? height * 0.63 }],
    })
  }
  await session.detach()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).not.toHaveURL(/\/habits?\//)
}

async function checkTargets(controls: Locator) {
  const boxes = await controls.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON() as DOMRect))
  expect(boxes.length).toBeGreaterThan(2)
  for (const [index, box] of boxes.entries()) {
    expect(box.height).toBeGreaterThanOrEqual(44)
    for (const other of boxes.slice(index + 1)) {
      expect(box.bottom <= other.top || other.bottom <= box.top || box.right <= other.left || other.right <= box.left).toBe(true)
    }
  }
}

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
  test(`a thumb changes dates without pressing the row at ${viewport.width}`, async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize(viewport)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const today = new Date()
    for (let n = 1; n <= 7; n++) {
      const data = { title: `Walk ${n}`, frequencyUnit: 'Day', frequencyQuantity: 1 }
      expect((await page.request.post('/api/habits', { data })).ok()).toBe(true)
    }
    await page.goto('/')
    const dial = page.locator('.k-dial[data-seats-ready]')
    await expect(dial).toBeVisible()
    const date = page.locator('[data-today-date]')
    await swipe(page, 'right', undefined, true)
    await expect(date).toHaveAccessibleName(/^Today,/)
    await swipe(page, 'right')
    await expect(date).toHaveAccessibleName(/^Yesterday,/)
    await expect(page.getByText('Nothing open on this day.')).toBeVisible()
    await swipe(page, 'left')
    await expect(date).toHaveAccessibleName(/^Today,/)
    await expect(dial).toBeVisible()
    await expect(page.locator('[data-today-date-row]')).toContainText('0 of 7')
    await checkTargets(dial.locator('.k-moon :is(.k-open, button.k-check, .k-acts button)'))
    await checkTargets(page.locator('[data-today-date-row] button'))

    await page.goto('/calendar')
    const detail = page.getByTestId('calendar-day-detail')
    const title = page.locator('[data-calendar-month-title], [data-calendar-period-title]')
    for (const view of ['Month', 'Week', 'Range', 'Agenda']) {
      if (view !== 'Month') await page.getByRole('radio', { name: view, exact: true }).click()
      const body = page.locator(`[data-calendar-view="${view.toLowerCase()}"]`)
      await expect(body).toBeVisible()
      const current = await title.innerText()
      const arrows = page.locator('.k-turn .k-ib')
      await arrows.first().click()
      await expect(title).not.toHaveText(current)
      const previous = await title.innerText()
      await arrows.last().click()
      await expect(title).toHaveText(current)
      await expect(body).toBeVisible()
      let y: number | undefined
      if (view === 'Month') {
        if (today.getDate() !== 1) await page.locator('[data-calendar-month-title]').click()
        const row = detail.getByText('Walk 3', { exact: true })
        await row.evaluate(node => node.scrollIntoView({ block: 'center' }))
        const box = (await row.boundingBox())!
        y = box.y + box.height / 2
        expect(y).toBeGreaterThanOrEqual(viewport.height / 2 - 1)
      }
      await swipe(page, 'right', y)
      await expect(title).toHaveText(previous)
      await expect(body).toBeVisible()
      await swipe(page, 'left')
      await expect(title).toHaveText(current)
      await expect(body).toBeVisible()
    }
    await page.getByRole('radio', { name: 'Month', exact: true }).click()
    const other = today.getDate() === 1 ? addDays(today, 1) : subDays(today, 1)
    await page.getByTestId(`calendar-day-select-${formatAPIDate(other)}`).click()
    await expect(title).toHaveCount(0)
    await expect(detail).toBeVisible()
    await swipe(page, 'left')
    await expect(page).toHaveURL(url => url.searchParams.get('date') === formatAPIDate(addDays(other, 1)))
    await expect(detail).toBeVisible()
    await expect(title).toHaveCount(0)
  })
}
