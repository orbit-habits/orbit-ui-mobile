import type { Page } from '@playwright/test'
import { expect, test } from './support'

const TITLE = 'Correr'

function localDay(offset = 0): string {
  const day = new Date()
  day.setDate(day.getDate() + offset)
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
}

async function seed(page: Page) {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', { data: { title: TITLE, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: localDay(-10) } })
  expect(created.ok()).toBe(true)
  const habitId = ((await created.json()) as { id: string }).id
  expect((await page.request.post(`/api/habits/${habitId}/log`, { data: {} })).ok()).toBe(true)
  const goal = await page.request.post('/api/goals', { data: { title: 'Run a 10k', targetValue: 10, unit: 'km', habitIds: [habitId] } })
  expect(goal.ok()).toBe(true)
  return { habitId, goalId: ((await goal.json()) as { id: string }).id }
}

const SLOW = { timeout: 90_000 }

// WHY: each test signs in and seeds its own account, and one worker keeps a busy machine from timing out the pages: https://playwright.dev/docs/test-parallel#parallelize-tests-in-a-single-file
test.describe.configure({ mode: 'default' })

async function backFromHabit(page: Page, label: string, url: RegExp) {
  await expect(page).toHaveURL(/\/habits\//, SLOW)
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible(SLOW)
  await page.getByRole('button', { name: label, exact: true }).click()
  await expect(page).toHaveURL(url, SLOW)
}

test.describe('the arrow of a habit gives back the page that opened it', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('from Today, Progress, the Calendar on an earlier day, the search, a goal and a direct link', async ({ page }) => {
    test.setTimeout(600_000)
    const { habitId, goalId } = await seed(page)
    const today = localDay()
    const earlier = localDay(-6)

    await page.goto('/')
    await page.getByRole('radio', { name: 'All', exact: true }).click(SLOW)
    await page.getByRole('button', { name: new RegExp(`^${TITLE}(,|$)`) }).first().click()
    await backFromHabit(page, 'Back to Today', /\/(\?.*)?$/)

    await page.goto('/progress')
    await page.getByRole('link', { name: new RegExp(TITLE) }).first().click(SLOW)
    await backFromHabit(page, 'Back to Progress', /\/progress$/)

    await page.goto(`/calendar?date=${earlier}&view=month`)
    await page.locator('main').getByText(TITLE, { exact: true }).filter({ visible: true }).first().click(SLOW)
    await backFromHabit(page, 'Back to Calendar', new RegExp(`/calendar\\?date=${earlier}&view=month$`))

    await page.goto('/search')
    await page.getByPlaceholder('Search habits').fill(TITLE, SLOW)
    await page.locator('main').getByText(TITLE, { exact: true }).filter({ visible: true }).first().click(SLOW)
    await backFromHabit(page, 'Back to Search', /\/search/)
    await expect(page.getByPlaceholder('Search habits')).toHaveValue(TITLE)

    await page.goto('/progress/goals')
    await page.getByText('Run a 10k').first().click(SLOW)
    await expect(page).toHaveURL(new RegExp(`/progress/goals/${goalId}$`), SLOW)
    await expect(page.getByRole('button', { name: 'Back to Goals', exact: true })).toBeVisible(SLOW)
    await page.locator('main').getByText(TITLE, { exact: true }).filter({ visible: true }).first().click(SLOW)
    await backFromHabit(page, 'Back to the goal', new RegExp(`/progress/goals/${goalId}$`))

    const direct = await page.context().newPage()
    await direct.goto(`/habits/${habitId}?date=${today}`)
    await backFromHabit(direct, 'Back to Today', new RegExp(`/\\?date=${today}$`))
    await direct.close()
  })

  test('the goal over a habit names the habit, and Portuguese names the Calendar', async ({ page }) => {
    test.setTimeout(600_000)
    const { habitId } = await seed(page)
    await page.goto(`/habits/${habitId}`)
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible(SLOW)
    await page.getByRole('button', { name: /Run a 10k/ }).first().click()
    await page.getByRole('button', { name: 'Back to the habit', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible()

    expect((await page.request.put('/api/profile/language', { data: { language: 'pt-BR' } })).ok()).toBe(true)
    await page.goto(`/calendar?date=${localDay(-6)}&view=month`).catch(() => page.goto(`/calendar?date=${localDay(-6)}&view=month`))
    await expect(page.getByRole('radio', { name: 'Mês', exact: true })).toBeVisible(SLOW)
    await page.locator('main').getByText(TITLE, { exact: true }).filter({ visible: true }).first().click(SLOW)
    await backFromHabit(page, 'Voltar para Calendário', /\/calendar\?date=/)
    expect((await page.request.put('/api/profile/language', { data: { language: 'en' } })).ok()).toBe(true)
  })

  test('Notices keep the lit place of Calendar, Progress and Profile, and the arrow names that page and gives it back', async ({ page }) => {
    test.setTimeout(600_000)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const tabBar = page.locator('[data-shell-tab-bar]')
    for (const [path, tab, label] of [['/calendar', 'Calendar', 'Back to Calendar'], ['/progress', 'Progress', 'Back to Progress'], ['/profile', 'Profile', 'Back to Profile']] as const) {
      await page.goto(path)
      await expect(tabBar.getByRole('link', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page', SLOW)
      await page.getByRole('button', { name: /^Alerts/ }).first().click(SLOW)
      await expect(page).toHaveURL(/\/notifications$/, SLOW)
      await expect(tabBar.getByRole('link', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('button', { name: 'Go back', exact: true })).toHaveCount(0)
      await page.getByRole('button', { name: label, exact: true }).click(SLOW)
      await expect(page).toHaveURL(new RegExp(`${path}$`), SLOW)
    }

    const direct = await page.context().newPage()
    await direct.goto('/notifications')
    await direct.getByRole('button', { name: 'Back to Today', exact: true }).click(SLOW)
    await expect(direct).toHaveURL(/\/(\?.*)?$/, SLOW)
    await direct.close()

    expect((await page.request.put('/api/profile/language', { data: { language: 'pt-BR' } })).ok()).toBe(true)
    await page.goto('/calendar').catch(() => page.goto('/calendar'))
    await page.getByRole('button', { name: /^Avisos/ }).first().click(SLOW)
    await expect(page).toHaveURL(/\/notifications$/, SLOW)
    await page.getByRole('button', { name: 'Voltar para Calendário', exact: true }).click(SLOW)
    await expect(page).toHaveURL(/\/calendar$/, SLOW)
    expect((await page.request.put('/api/profile/language', { data: { language: 'en' } })).ok()).toBe(true)
  })

  test('the import of the calendar gives back Profile and Orbit', async ({ page }) => {
    test.setTimeout(600_000)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    for (const [path, entry] of [['/profile', 'Import calendar'], ['/profile/ai', 'Google Calendar']] as const) {
      await page.goto(path)
      await page.locator('main').getByText(entry, { exact: true }).filter({ visible: true }).first().click(SLOW)
      await expect(page).toHaveURL(/\/calendar\?import=1/, SLOW)
      await page.getByRole('button', { name: 'Go back', exact: true }).first().click(SLOW)
      await expect(page).toHaveURL(new RegExp(`${path}$`), SLOW)
    }
  })
})

test.describe('at 1280 wide', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('Notices opened from Support by the bell of the side column name Support and give it back', async ({ page }) => {
    test.setTimeout(600_000)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    await page.goto('/support')
    await expect(page).toHaveURL(/\/support$/, SLOW)
    await page.getByRole('button', { name: /^Alerts/ }).first().click(SLOW)
    await expect(page).toHaveURL(/\/notifications$/, SLOW)
    await page.getByRole('button', { name: 'Back to Support', exact: true }).click(SLOW)
    await expect(page).toHaveURL(/\/support$/, SLOW)
  })

  test('a habit keeps the lit place of Progress and the Calendar in the side column', async ({ page }) => {
    test.setTimeout(600_000)
    await seed(page)
    for (const [path, tab] of [['/progress', 'Progress'], [`/calendar?date=${localDay(-6)}&view=month`, 'Calendar']] as const) {
      await page.goto(path)
      await page.locator('main').getByText(TITLE, { exact: true }).filter({ visible: true }).first().click(SLOW)
      await expect(page).toHaveURL(/\/habits\//, SLOW)
      await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible(SLOW)
      await expect(page.getByRole('navigation').getByRole('link', { name: tab, exact: true }).first()).toHaveAttribute('aria-current', 'page')
    }
  })
})

test.describe('the list comes back at the place where the person left it', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('All, a habit, back by the arrow and by the browser, then the Today tab starts at the top', async ({ page }) => {
    test.setTimeout(600_000)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    for (let index = 1; index <= 28; index += 1) {
      const created = await page.request.post('/api/habits', { data: { title: `Habit ${String(index).padStart(2, '0')}`, frequencyUnit: 'Day', frequencyQuantity: 1 } })
      expect(created.ok()).toBe(true)
    }
    await page.goto('/')
    await page.getByRole('radio', { name: 'All', exact: true }).click(SLOW)
    const list = page.locator('[data-shell-scroller] [data-page-viewport] .k-scroll')
    await expect.poll(() => list.evaluate((node) => node.scrollHeight - node.clientHeight), SLOW).toBeGreaterThan(900)
    await page.mouse.move(195, 420)
    await page.mouse.wheel(0, 895)
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(800)
    await page.waitForTimeout(500)
    const place = () => list.evaluate((node) => {
      const top = node.getBoundingClientRect().top
      const row = [...node.querySelectorAll<HTMLElement>('[data-row-key]')].find((item) => item.getBoundingClientRect().bottom > top)
      return { scrollTop: node.scrollTop, row: row?.dataset.rowKey ?? null, offset: row ? row.getBoundingClientRect().top - top : 0 }
    })
    const before = await place()

    for (const back of ['arrow', 'browser'] as const) {
      await page.mouse.click(160, 420)
      await expect(page).toHaveURL(/\/habits\//, SLOW)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible(SLOW)
      if (back === 'arrow') await page.getByRole('button', { name: 'Back to Today', exact: true }).click()
      else await page.goBack()
      await expect(page).toHaveURL(/\/(\?.*)?$/, SLOW)
      await expect.poll(async () => (await place()).row, SLOW).toBe(before.row)
      const after = await place()
      expect(Math.abs(after.offset - before.offset), `${back}: the first habit moved`).toBeLessThanOrEqual(8)
      expect(Math.abs(after.scrollTop - before.scrollTop), `${back}: the list moved`).toBeLessThanOrEqual(8)
    }

    await page.locator('[data-shell-tab-bar]').getByRole('link', { name: 'Today', exact: true }).click()
    await expect(page.getByRole('radio', { name: 'Today', exact: true })).toBeChecked(SLOW)
    await expect.poll(async () => (await page.getByRole('radio', { name: 'Today', exact: true }).boundingBox())?.y ?? -1).toBeLessThan(80)
    await page.getByRole('radio', { name: 'All', exact: true }).click()
    await expect.poll(() => list.evaluate((node) => node.scrollTop), SLOW).toBe(0)
  })
})
