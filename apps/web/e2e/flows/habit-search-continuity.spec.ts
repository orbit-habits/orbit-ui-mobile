import { readLabelFaults } from './label-faults'
import { expect, test, WORDS } from './support'

test.describe.configure({ mode: 'default' })

const words = WORDS.en
const rows = '[data-command-result]'

for (const mode of ['search', 'command menu'] as const) {
  test(`${mode} keeps habit rows while the next real answer is pending`, async ({ page }) => {
    test.setTimeout(180_000)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    for (const title of ['Walk before breakfast', 'Warm up before breakfast']) {
      expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
    }
    await page.goto(mode === 'search' ? '/search' : '/')
    if (mode === 'command menu') await page.keyboard.press('Control+k')
    const field = page.getByRole('combobox')
    await field.fill('Wa')
    await expect(page.locator(rows)).toHaveCount(2)
    await page.evaluate((selector) => {
      document.body.dataset.searchGap = 'false'
      new MutationObserver(() => {
        if (!document.querySelector(selector)) document.body.dataset.searchGap = 'true'
      }).observe(document.body, { childList: true, subtree: true })
    }, rows)
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    const next = /\/api\/habits\?.*search=Wal(?:&|$)/
    await page.route(next, async (route) => {
      await held
      await route.continue()
    })
    const requested = page.waitForRequest(next, { timeout: 20_000 })
    await field.press('ArrowRight')
    await field.press('ArrowRight')
    await field.press('l')
    try {
      await requested
      await expect(page.locator(rows)).toHaveCount(2, { timeout: 750 })
    } finally {
      release()
    }
    await expect(page.locator(rows)).toHaveCount(1)
    await expect(page.locator(rows).first()).toContainText('Walk before breakfast')
    await expect(page.locator('body')).toHaveAttribute('data-search-gap', 'false')
    if (mode === 'search') await expect(page.getByRole('listbox')).toHaveCSS('overflow-y', 'auto')
    await expect(page.getByRole('option', { selected: true })).toContainText('Walk before breakfast')
    await field.press('Enter')
    await expect(page).toHaveURL(/\/habits\//, { timeout: 90_000 })
  })
}

test('Today, All and General filter loaded habits offline', async ({ page, context }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  for (const title of ['Walk to the library', 'Read a book']) {
    expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  }
  for (const title of ['Visit the library', 'Sort the shelf']) {
    expect((await page.request.post('/api/habits', { data: { title, isGeneral: true } })).ok()).toBe(true)
  }

  await page.goto('/')
  const list = page.locator('[data-virtual-rows]')
  for (const [view, match, other] of [
    [words.habits.viewToday, 'Walk to the library', 'Read a book'],
    [words.habits.viewAll, 'Walk to the library', 'Read a book'],
    [words.habits.viewGeneral, 'Visit the library', 'Sort the shelf'],
  ] as const) {
    await page.getByRole('radio', { name: view, exact: true }).click()
    if (view === words.habits.viewToday) {
      await page.getByRole('button', { name: words.today.layout.list, exact: true }).click()
    }
    await expect(list.getByText(other, { exact: true })).toBeVisible()
    const requests: string[] = []
    const watch = (request: { url(): string }) => {
      if (new URL(request.url()).pathname === '/api/habits') requests.push(request.url())
    }
    page.on('request', watch)
    try {
      await context.setOffline(true)
      await page.getByPlaceholder(words.habits.search.title, { exact: true }).fill('library')
      await expect(list.getByText(other, { exact: true })).toHaveCount(0, { timeout: 3000 })
      await expect(list.getByText(match, { exact: true })).toBeVisible()
      expect(requests).toEqual([])
    } finally {
      page.off('request', watch)
      await context.setOffline(false)
    }
  }
})

test('Today keeps an undated General child and its parent when the child matches', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const { userId } = await (await page.request.get('/api/auth/session')).json() as { userId: string }
  await page.addInitScript((id) => localStorage.setItem(`orbit_show_general_on_today:${id}`, 'true'), userId)
  expect((await page.request.post('/api/habits', { data: { title: 'Drink water', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  const parent = await page.request.post('/api/habits', { data: { title: 'Someday', isGeneral: true } })
  expect(parent.ok()).toBe(true)
  const { id } = await parent.json() as { id: string }
  for (const title of ['Needle child', 'Other child']) {
    expect((await page.request.post(`/api/habits/${id}/sub-habits`, { data: { title } })).ok()).toBe(true)
  }

  await page.goto('/')
  await page.getByRole('button', { name: words.today.layout.list, exact: true }).click()
  await page.getByRole('button', { name: words.common.expand, exact: true }).click()
  const row = (title: string) => page.locator(`[data-testid="habit-row"][data-habit-title="${title}"]`)
  await expect(row('Other child')).toBeVisible()
  await page.getByRole('textbox', { name: words.habits.search.title }).fill('Needle child')
  await expect(row('Other child')).toHaveCount(0)
  await expect(row('Drink water')).toHaveCount(0)
  await expect(row('Someday')).toBeVisible()
  await expect(row('Needle child')).toBeVisible()
})

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test('the frequency name survives reload and clears in one press', async ({ page }) => {
      test.setTimeout(120_000)
      const words = WORDS[language]
      await page.request.put('/api/calendar/dismiss')
      expect((await page.request.post('/api/habits', {
        data: { title: 'Read a book', frequencyUnit: 'Day', frequencyQuantity: 1 },
      })).ok()).toBe(true)
      await page.goto('/')
      await page.getByRole('radio', { name: words.habits.viewAll, exact: true }).click()
      await expect(page.locator('[data-virtual-rows]').getByText('Read a book', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: words.habits.listOptions, exact: true }).click()
      await page.getByRole('menuitem', { name: new RegExp(words.habits.frequencyFilter) }).click()
      await page.getByRole('menuitemcheckbox', { name: words.habits.filter.weekly, exact: true }).click()
      const filter = page.locator('[data-list-filter]')
      const weekly = filter.getByRole('button', { name: (language === 'en' ? 'Clear filter: ' : 'Limpar filtro: ') + words.habits.filter.weekly })
      await expect(weekly).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      expect(await page.evaluate(readLabelFaults, ['Read a book'])).toEqual([])
      await page.reload()
      await expect(weekly).toBeVisible()
      await expect(page.getByRole('button', { name: language === 'en' ? 'Clear filter' : 'Limpar filtro', exact: true })).toBeVisible()
      await weekly.click()
      await expect(weekly).toHaveCount(0)
      await expect(filter.getByRole('textbox')).toBeFocused()
      await expect(page.locator('[data-virtual-rows]').getByText('Read a book', { exact: true })).toBeVisible()
    })
  })
}
