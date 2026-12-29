import type { Locator, Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

type Language = keyof typeof WORDS

async function createDaily(page: Page, title: string, emoji?: string): Promise<string> {
  const response = await page.request.post('/api/habits', { data: { title, emoji, frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(response.ok()).toBe(true)
  return ((await response.json()) as { id: string }).id
}

function listTitles(page: Page) {
  return page.locator('[data-testid="habit-row"]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-habit-title')))
}

async function orbitTitles(page: Page, language: Language) {
  const roster = page.getByRole('list', { name: WORDS[language].habits.sectionLabel, exact: true })
  return (await roster.getByRole('button').allTextContents()).map((text) => text.split(', ')[0])
}

async function dragAbove(page: Page, moving: Locator, target: Locator) {
  const from = (await moving.boundingBox())!
  const to = (await target.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  const steps = 12
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + ((to.y + 4 - from.y) * step) / steps)
  }
  await page.mouse.up()
}

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(`the list of Today (${language})`, () => {
    test.use({ language, viewport: { width: 390, height: 844 } })

    test('one press shows the list, a check and a drag work there, the list stays after a restart, a change of day and the Today tab, and the orbit then shows the same order', async ({ page, today }) => {
      const words = WORDS[language]
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const [first, second, third, fourth] = language === 'en'
        ? ['Drink water', 'Read a book', 'Stretch', 'Walk outside']
        : ['Beber água', 'Ler um livro', 'Alongar', 'Caminhar lá fora']
      const ids: string[] = []
      for (const title of [first, second, third, fourth]) ids.push(await createDaily(page, title))

      await page.goto('/')
      const toList = page.getByRole('button', { name: words.today.layout.list, exact: true })
      const toOrbit = page.getByRole('button', { name: words.today.layout.orbit, exact: true })
      await expect(toList).toBeInViewport()
      await expect(toList).toHaveAttribute('title', words.today.layout.list)
      await expect(page.locator('.k-dial')).toBeVisible()

      await toList.click()
      await expect(toOrbit).toBeInViewport()
      await expect(page.locator('.k-dial')).toHaveCount(0)
      await expect(page.locator('[data-today-pick-sky]')).toBeVisible()
      await expect.poll(() => listTitles(page)).toEqual([first, second, third, fourth])

      // WHY: the web sends a check and a reorder to its API route with a time limit, so one write with no answer holds no other, https://github.com/orbit-habits/orbit-tickets/issues/3167
      const logged = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/habits/${ids[3]!}/log`)
      await today.log(fourth).click()
      expect((await logged).ok()).toBe(true)
      const close = page.getByRole('button', { name: words.celebration.close, exact: true })
      await close.click()
      await expect(close).toBeHidden()
      await expect(page.locator(`[data-testid="habit-row"][data-habit-title="${fourth}"]`), 'a done habit waits behind Show completed, as in the orbit').toHaveCount(0)

      const row = (title: string) => page.locator(`[data-testid="habit-row"][data-habit-title="${title}"] [data-habit-row-body]`)
      const saved = page.waitForResponse((response) => response.request().method() === 'PUT' && new URL(response.url()).pathname === '/api/habits/reorder')
      await dragAbove(page, row(third), row(second))
      await expect.poll(() => listTitles(page)).toEqual([first, third, second])
      expect((await saved).ok()).toBe(true)
      await page.reload()
      await expect(toOrbit).toBeVisible()
      await expect.poll(() => listTitles(page)).toEqual([first, third, second])

      await page.getByRole('button', { name: words.dates.nextDay, exact: true }).click()
      await expect(toOrbit).toBeVisible()
      await expect(page.locator('.k-dial')).toHaveCount(0)
      await page.getByRole('link', { name: words.nav.today, exact: true }).first().click()
      await expect(toOrbit).toBeVisible()
      await expect.poll(() => listTitles(page)).toEqual([first, third, second])

      await toOrbit.click()
      await expect(page.locator('.k-dial')).toBeVisible()
      await expect.poll(() => orbitTitles(page, language)).toEqual([first, third, second])
      await page.reload()
      await expect(page.locator('.k-dial')).toBeVisible()
      await expect(toList).toBeVisible()
    })
  })
}

test('the button leaves while the field has text or a selection is open, and the field takes its room', async ({ page }) => {
  const words = WORDS.en
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await createDaily(page, 'Drink water')
  await createDaily(page, 'Read a book')
  await page.goto('/')
  const toList = page.getByRole('button', { name: words.today.layout.list, exact: true })
  await toList.click()
  const toOrbit = page.getByRole('button', { name: words.today.layout.orbit, exact: true })
  const field = page.getByRole('textbox', { name: words.habits.search.title })
  const narrow = (await field.boundingBox())!.width
  await field.fill('Drink')
  await expect(toOrbit).toHaveCount(0)
  await expect(page.locator('[data-today-pick-sky]')).toBeVisible()
  await expect.poll(() => listTitles(page)).toEqual(['Drink water'])
  await expect(page.getByRole('group', { name: 'Drink water' }).getByRole('button', { name: words.habits.actions.more }).locator('svg')).toBeVisible()
  expect((await field.boundingBox())!.width).toBeGreaterThan(narrow)
  await field.fill('')
  await expect(toOrbit).toBeVisible()
  await page.getByRole('button', { name: words.habits.listOptions, exact: true }).click()
  await page.getByRole('menuitem', { name: words.common.select, exact: true }).click()
  await expect(page.getByRole('button', { name: words.common.selectAll, exact: true })).toBeVisible()
  await expect(toOrbit).toHaveCount(0)
  await expect(toList).toHaveCount(0)
})

for (const { width, height } of [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 }]) {
  test(`at ${width}x${height} the list stands in the places of the Select screen, and the rows hold still when Select opens`, async ({ page, today }) => {
    await page.setViewportSize({ width, height })
    const words = WORDS.en
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    await createDaily(page, 'Drink water')
    await createDaily(page, 'Stretch', '🧘')
    const parent = await createDaily(page, 'Morning')
    expect((await page.request.post(`/api/habits/${parent}/sub-habits`, { data: { title: 'Brush teeth' } })).ok()).toBe(true)
    await page.goto('/')

    const toList = page.getByRole('button', { name: words.today.layout.list, exact: true })
    await expect(toList).toBeInViewport()
    await toList.click()
    await expect(page.getByRole('button', { name: words.today.layout.orbit, exact: true })).toBeInViewport()
    await page.getByRole('button', { name: words.common.expand, exact: true }).click()
    await expect(page.locator('[data-testid="habit-row"][data-habit-title="Brush teeth"]')).toBeVisible()

    const more = { name: words.habits.actions.more, exact: true }
    const rowMenu = (title: string) => page.getByRole('group', { name: title, exact: true }).getByRole('button', more)
    for (const title of ['Drink water', 'Stretch', 'Morning', 'Brush teeth']) {
      await expect(rowMenu(title).locator('svg')).toBeVisible()
      await rowMenu(title).scrollIntoViewIfNeeded()
      await expect(rowMenu(title)).toBeInViewport()
      const target = await rowMenu(title).boundingBox()
      expect(Math.min(target!.width, target!.height)).toBeGreaterThanOrEqual(44)
    }
    if (width === 360 || width === 1440) {
      const readActions = async (title: string) => {
        const menu = page.getByRole('menu', { name: title, exact: true })
        await expect(menu.getByRole('menuitem', { name: words.common.edit, exact: true })).toBeVisible()
        const labels = await menu.getByRole('menuitem').allTextContents()
        await page.keyboard.press('Escape')
        await expect(menu).toBeHidden()
        return labels
      }
      for (const title of ['Morning', 'Brush teeth']) {
        await rowMenu(title).click()
        const actions = await readActions(title)
        await page.getByRole('button', { name: words.today.layout.orbit, exact: true }).click()
        await today.bringToFront(title)
        await today.openOptions()
        expect(actions).toEqual(await readActions(title))
        await toList.click()
      }
    }

    const measure = () => page.evaluate(() => {
      const left = (element: Element | null) => element ? Math.round(element.getBoundingClientRect().left * 10) / 10 : null
      const sky = document.querySelector('[data-today-pick-sky]')!.getBoundingClientRect()
      const rows = [...document.querySelectorAll('[data-testid="habit-row"]')].map((row) => {
        const control = row.querySelector('[data-habit-row-lead] [data-habit-row-control] > *, [data-habit-row-control="selection"] > *')
        return {
          title: row.getAttribute('data-habit-title'),
          top: Math.round(row.getBoundingClientRect().top * 10) / 10,
          control: left(control),
          mark: left(row.querySelector('.k-mark')),
          name: left(row.querySelector('[data-personal-text]')),
        }
      })
      const dateRow = document.querySelector('[data-today-date-row]')?.getBoundingClientRect()
      return { sky: { x: sky.x, y: sky.y, width: sky.width, height: sky.height }, rows, dateRowHeight: dateRow?.height ?? 0 }
    })
    await page.waitForTimeout(400)
    const list = await measure()

    await page.getByRole('button', { name: words.habits.listOptions, exact: true }).click()
    await page.getByRole('menuitem', { name: words.common.select, exact: true }).click()
    await expect(page.getByRole('button', { name: words.common.selectAll, exact: true })).toBeVisible()
    await page.waitForTimeout(400)
    const select = await measure()
    await expect(page.getByTestId('habit-row').getByRole('button', more)).toHaveCount(0)

    const across = (m: typeof list) => m.rows.map(({ title, control, mark, name }) => ({ title, control, mark, name }))
    expect(across(list)).toEqual(across(select))
    expect(list.rows.map((row) => row.title)).toEqual(['Drink water', 'Stretch', 'Morning', 'Brush teeth'])
    expect({ x: list.sky.x, width: list.sky.width, height: list.sky.height }).toEqual({ x: select.sky.x, width: select.sky.width, height: select.sky.height })
    const window = width >= 1024
    const shift = window ? 0 : list.dateRowHeight
    if (!window) expect(shift).toBeGreaterThan(0)
    for (const [index, row] of list.rows.entries()) expect(Math.abs(row.top - select.rows[index]!.top - shift), `${row.title} moves`).toBeLessThanOrEqual(1)
    expect(Math.abs(list.sky.y - select.sky.y - shift)).toBeLessThanOrEqual(1)

    await page.getByRole('button', { name: words.common.cancel, exact: true }).click()
    await expect(rowMenu('Morning').locator('svg')).toBeVisible()
    if (width === 360 || width === 1440) {
      for (const title of ['Stretch', 'Brush teeth']) {
        await rowMenu(title).click()
        await page.getByRole('menuitem', { name: words.common.edit, exact: true }).click()
        const sentence = page.locator('[data-screen="sentence"] [data-scene="sentence"]')
        await expect(sentence).toContainText(title.toLowerCase())
        await page.keyboard.press('Escape')
        await expect(sentence).toBeHidden()
      }
    }
  })
}

for (const { width, themeRows } of [{ width: 1440, themeRows: 0 }, { width: 390, themeRows: 1 }]) {
  test(`at ${width} wide the three dots of Today hold ${themeRows} light and dark row`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const words = WORDS.en
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    await createDaily(page, 'Drink water')
    await page.goto('/')
    await expect(page.getByRole('button', { name: words.today.layout.list, exact: true })).toBeVisible()
    await page.getByRole('button', { name: words.habits.listOptions, exact: true }).click()
    await expect(page.getByRole('menuitem', { name: words.common.select, exact: true })).toBeVisible()
    const themeNames = new RegExp(`^(${words.settings.theme.switchToDark}|${words.settings.theme.switchToLight})$`)
    await expect(page.getByRole('menuitem', { name: themeNames })).toHaveCount(themeRows)
    await expect(page.locator('[data-theme-toggle]:visible')).toHaveCount(width >= 1024 ? 1 : 0)
  })
}

for (const { width, height, language } of [{ width: 360, height: 640, language: 'en' }, { width: 1440, height: 900, language: 'pt-BR' }] as const) {
  test.describe(`habit menus at ${width}x${height}`, () => {
    test.use({ language, viewport: { width, height } })

    test('each open, completed and matching row has its own visible menu outside Select', async ({ page }) => {
      const words = WORDS[language]
      const [first, second, parent, child, done] = language === 'en'
        ? ['Drink water', 'Read ten pages of a book before bed every night', 'Morning routine', 'Brush teeth', 'Stretch']
        : ['Beber água', 'Ler dez páginas de um livro antes de dormir', 'Rotina da manhã', 'Escovar os dentes', 'Alongar']
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await createDaily(page, first)
      await createDaily(page, second)
      const parentId = await createDaily(page, parent)
      expect((await page.request.post(`/api/habits/${parentId}/sub-habits`, { data: { title: child } })).ok()).toBe(true)
      const doneId = await createDaily(page, done)
      expect((await page.request.post(`/api/habits/${doneId}/log`, { data: {} })).ok()).toBe(true)

      await page.goto('/')
      const more = { name: words.habits.actions.more, exact: true }
      await expect(page.getByRole('button', more).locator('svg')).toBeVisible()
      await page.getByRole('button', { name: words.today.layout.list, exact: true }).click()
      const row = (title: string) => page.getByRole('group', { name: title, exact: true })
      const disclosure = row(parent).getByRole('button', { name: words.common.expand, exact: true })
      await disclosure.click()

      const trigger = (title: string) => row(title).getByRole('button', more)
      async function expectVisibleTrigger(title: string) {
        const button = trigger(title)
        await expect(button).toHaveCount(1)
        await button.scrollIntoViewIfNeeded()
        await expect(button).toBeInViewport()
        await expect(button.locator('svg')).toBeVisible()
        await expect.poll(async () => {
          const box = await button.boundingBox()
          return box ? Math.min(box.width, box.height) : 0
        }).toBeGreaterThanOrEqual(44)
        const titleBox = (await row(title).locator('[data-habit-row-title-block]').boundingBox())!
        const buttonBox = (await button.boundingBox())!
        expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(buttonBox.x + 1)
      }
      for (const title of [first, second, parent, child]) await expectVisibleTrigger(title)

      const expanded = row(parent).getByRole('button', { name: words.common.collapse, exact: true })
      const menu = (title: string) => page.getByRole('menu', { name: title, exact: true })
      const url = page.url()
      const before = await listTitles(page)
      const childTop = (await row(child).boundingBox())!.y
      await trigger(parent).click()
      await expect(menu(parent).getByRole('menuitem', { name: words.habits.actions.openSubHabits, exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu(parent)).toBeHidden()
      await expect(expanded).toHaveAttribute('aria-expanded', 'true')
      await expect.poll(() => listTitles(page)).toEqual(before)
      await expect(page).toHaveURL(url)
      expect(Math.abs((await row(child).boundingBox())!.y - childTop)).toBeLessThanOrEqual(1)

      for (const title of [second, child]) {
        await trigger(title).click()
        await menu(title).getByRole('menuitem', { name: words.common.edit, exact: true }).click()
        await expect(page.getByRole('button', { name: words.common.save, exact: true })).toBeVisible()
        await expect(page.locator('[data-screen="sentence"] [data-scene="sentence"]')).toContainText(title.toLocaleLowerCase(language))
        await page.keyboard.press('Escape')
        await expect(page.getByRole('button', { name: words.common.save, exact: true })).toBeHidden()
        await expect(expanded).toHaveAttribute('aria-expanded', 'true')
      }

      const field = page.getByRole('textbox', { name: words.habits.search.title })
      await field.fill(second.split(' ')[0]!)
      await expect.poll(() => listTitles(page)).toEqual([second])
      await expectVisibleTrigger(second)
      await trigger(second).click()
      await expect(menu(second).getByRole('menuitem', { name: words.common.edit, exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await field.fill('')

      const listOptions = page.getByRole('button', { name: words.habits.listOptions, exact: true })
      await listOptions.click()
      await page.getByRole('menuitemcheckbox', { name: words.habits.showCompletedMenu, exact: true }).click()
      await expectVisibleTrigger(done)
      await trigger(done).click()
      await expect(menu(done).getByRole('menuitem', { name: words.common.edit, exact: true })).toBeVisible()
      await expect(menu(done).getByRole('menuitem', { name: words.habits.actions.reschedule, exact: true })).toHaveCount(0)
      await page.keyboard.press('Escape')

      await listOptions.click()
      await page.getByRole('menuitem', { name: words.common.select, exact: true }).click()
      await expect(page.getByRole('button', { name: words.common.selectAll, exact: true })).toBeVisible()
      await expect(page.getByRole('button', more)).toHaveCount(0)
      await page.getByRole('button', { name: words.common.cancel, exact: true }).click()
      for (const title of [first, second, parent, child, done]) await expectVisibleTrigger(title)
    })
  })
}
