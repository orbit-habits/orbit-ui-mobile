import type { Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

test.use({ viewport: { width: 360, height: 640 } })
test.setTimeout(180_000)

async function createHabit(page: Page, title: string) {
  const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok(), await created.text()).toBe(true)
  return ((await created.json()) as { id: string }).id
}

const sentence = (page: Page, text: string) => page.getByRole('region', { name: text, exact: true })

async function reachDaySentence(page: Page, words: (typeof WORDS)['en'], text: string) {
  const close = page.getByRole('button', { name: words.celebration.close, exact: true })
  // WHY: a streak or a level celebration can come before the one of the day, and a person closes it to reach the day. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    if (!(await sentence(page, text).isVisible()) && (await close.first().isVisible())) await close.first().click({ timeout: 2000 })
    await expect(sentence(page, text)).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
}

function dayLine(words: (typeof WORDS)['en'], count: number) {
  const line = words.celebration.day.line
  if (count === 1) return line.match(/one \{([^}]*)\}/)![1]!
  return line.match(/other \{([^}]*)\}/)![1]!.replace('#', String(count))
}

for (const language of ['en', 'pt-BR'] as const) {
  const words = WORDS[language]
  test.describe(language, () => {
    test.use({ language })

    test(`the day sentence counts the habits that were done, not a skip (${language})`, async ({ page, today }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const water = await createHabit(page, 'Water plants')
      await createHabit(page, 'Floss')
      await page.goto('/')
      await expect(page.getByText(words.habits.rowProgress.replace('{done}', '0').replace('{total}', '2'), { exact: true })).toBeVisible()

      await expect(today.log('Water plants')).toBeVisible()
      // WHY: the web write is a Server Action, which posts to the page itself. The skip waits for the log to land, as a person sees it land. https://nextjs.org/docs/app/getting-started/mutating-data
      const logged = page.waitForResponse((response) => {
        const request = response.request()
        return request.method() === 'POST' && 'next-action' in request.headers() && (request.postData() ?? '').includes(water)
      })
      await today.log('Water plants').click()
      expect((await logged).ok()).toBe(true)
      // WHY: the first log can open a streak celebration that covers the dial, and a person closes it before the next tap. https://playwright.dev/docs/test-assertions#expecttopass
      const close = page.getByRole('button', { name: words.celebration.close, exact: true })
      await close.waitFor({ timeout: 5000 }).catch(() => null)
      await expect(async () => {
        if (await close.isVisible()) await close.click({ timeout: 2000 })
        await expect(close).toHaveCount(0, { timeout: 2000 })
      }).toPass({ timeout: 30_000 })
      await expect(page.getByText(words.habits.rowProgress.replace('{done}', '1').replace('{total}', '2'), { exact: true })).toBeVisible()
      await today.bringToFront('Floss')
      await page.getByRole('button', { name: words.habits.actions.skip, exact: true }).click()

      await reachDaySentence(page, words, dayLine(words, 1))
      await page.screenshot({ path: `test-results/all-done-skip-${language}.png` })
      await expect(sentence(page, dayLine(words, 2))).toHaveCount(0)
    })

    test(`the day sentence counts a habit with sub-habits once, as the Today header does (${language})`, async ({ page, today }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await createHabit(page, 'Alpha')
      await createHabit(page, 'Bravo')
      const charlie = await createHabit(page, 'Charlie')
      for (const title of ['Charlie one', 'Charlie two']) {
        expect((await page.request.post(`/api/habits/${charlie}/sub-habits`, { data: { title } })).ok()).toBe(true)
      }
      await page.goto('/')
      await expect(page.getByText(words.habits.rowProgress.replace('{done}', '0').replace('{total}', '3'), { exact: true })).toBeVisible()

      await expect(today.log('Alpha')).toBeVisible()
      // WHY: a tap before the page hydrates does nothing, so the menu opens again until it shows. https://playwright.dev/docs/test-assertions#expecttopass
      const select = page.getByRole('menuitem', { name: words.common.select, exact: true })
      await expect(async () => {
        if (!(await select.isVisible())) await page.getByRole('button', { name: words.habits.listOptions, exact: true }).click()
        await expect(select).toBeVisible({ timeout: 3000 })
      }).toPass({ timeout: 30_000 })
      await select.click()
      await page.getByRole('button', { name: words.common.selectAll, exact: true }).click()
      await page.getByRole('button', { name: words.habits.bulkBar.log, exact: true }).click()

      await reachDaySentence(page, words, dayLine(words, 3))
      await page.screenshot({ path: `test-results/all-done-sub-habits-${language}.png` })
      await expect(sentence(page, dayLine(words, 5))).toHaveCount(0)
    })
  })
}
