import type { Page, Route } from '@playwright/test'
import { expect, test, WORDS } from './support'

type Words = (typeof WORDS)['en']

const TAG = 'Health'

const SAYS = {
  'pt-BR': { tags: 'Não foi possível carregar suas tags. Tente de novo.', figures: 'Não foi possível carregar os números.', progress: 'Alguns números não carregaram. Tente de novo.', goals: '1 ativa', achievements: /Nível \d+/ },
  en: { tags: 'Could not load your tags. Try again.', figures: 'We could not load the numbers.', progress: 'Some numbers did not load. Try again.', goals: '1 active', achievements: /Level \d+/ },
} as const

async function failRead(page: Page, url: string | RegExp) {
  const state = { failing: true, failures: 0 }
  await page.route(url, async (route) => {
    if (!state.failing || route.request().method() !== 'GET') return route.continue()
    state.failures += 1
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Internal Server Error"}' })
  })
  return { state, heal: () => { state.failing = false } }
}

// WHY: the web app reads the tags through a Server Action, a POST with a Next-Action header and no arguments, so the flow knows it by its answer. https://nextjs.org/docs/app/getting-started/updating-data
async function failTagsRead(page: Page) {
  const state = { failing: true, failures: 0 }
  await page.route('**/*', async (route: Route) => {
    const request = route.request()
    if (!state.failing || request.method() !== 'POST' || !('next-action' in request.headers()) || request.postData() !== '[]') return route.continue()
    const response = await route.fetch()
    const body = await response.text()
    if (!body.includes(`"name":"${TAG}"`) || !body.includes('"color"')) return route.fulfill({ response, body })
    state.failures += 1
    await route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
  })
  return { state, heal: () => { state.failing = false } }
}

async function dismissPrompts(page: Page, words: Words) {
  // WHY: the calendar invitation opens on its own after a moment and covers the page. https://playwright.dev/docs/api/class-page#page-add-locator-handler
  await page.addLocatorHandler(page.getByRole('dialog', { name: words.onboarding.wizard.calendarQuestion, exact: true }), async (dialog) => {
    await dialog.getByRole('button', { name: words.common.later, exact: true }).click()
  })
}

async function createDoneHabit(page: Page, title: string, withTag = false) {
  const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  if (withTag) {
    const tag = await page.request.post('/api/tags', { data: { name: TAG, color: '#22c55e' } })
    expect(tag.ok()).toBe(true)
    const { id: tagId } = (await tag.json()) as { id: string }
    expect((await page.request.put(`/api/tags/${id}/assign`, { data: { tagIds: [tagId] } })).ok()).toBe(true)
  }
  expect((await page.request.post(`/api/habits/${id}/log`, { data: {} })).ok()).toBe(true)
  return id
}

const statusWith = (page: Page, text: string) => page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: text })

for (const language of ['pt-BR', 'en'] as const) {
  test.describe(`${language}: one part of a page that does not load says so and loads again`, () => {
    test.use({ language })
    const words = WORDS[language]
    const says = SAYS[language]

    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await dismissPrompts(page, words)
    })

    test('the tag step says that the tags did not load, keeps No tag, and shows the tag after Try again', async ({ page }) => {
      test.setTimeout(180_000)
      const id = await createDoneHabit(page, 'Drink water', true)
      await page.goto(`/habits/${id}`)
      await expect(page.getByRole('button', { name: words.habits.detail.undoLog, exact: true })).toBeVisible()
      const read = await failTagsRead(page)
      await page.getByRole('button', { name: new RegExp(`^${words.habits.form.tags}`) }).first().dispatchEvent('click')

      const answers = page.getByRole('group', { name: words.habits.flow.optional.tags, exact: true })
      const message = page.getByRole('alert').filter({ hasText: says.tags })
      await expect(message).toBeVisible({ timeout: 60_000 })
      expect(read.state.failures).toBeGreaterThan(0)
      await expect(answers.getByRole('checkbox', { name: words.habits.flow.tags.none, exact: true }).or(answers.getByRole('button', { name: words.habits.flow.tags.none, exact: true })).first()).toBeVisible()
      await expect(page.getByRole('textbox', { name: words.habits.form.newTag })).toBeVisible()

      read.heal()
      await page.getByRole('button', { name: words.common.retry, exact: true }).click()
      await expect(answers.getByText(TAG, { exact: true })).toBeVisible()
      await expect(message).toHaveCount(0)
      await expect(page.getByRole('button', { name: words.habits.sentence.manageTags, exact: true })).toBeVisible()
    })

    test('a habit done today shows Undo while its activity does not load, the Undo works, and the activity loads after Try again', async ({ page }) => {
      test.setTimeout(180_000)
      const id = await createDoneHabit(page, 'Read a page')
      const read = await failRead(page, `**/api/habits/${id}/logs`)
      await page.goto(`/habits/${id}`)

      const activity = statusWith(page, words.habits.detail.logsError)
      await expect(activity).toBeVisible({ timeout: 60_000 })
      const undo = page.getByRole('button', { name: words.habits.detail.undoLog, exact: true })
      await expect(undo).toBeEnabled()
      await undo.click()
      await expect(page.getByRole('button', { name: words.habits.logHabit, exact: true })).toBeEnabled()
      await expect.poll(async () => {
        const logs = (await (await page.request.get(`/api/habits/${id}/logs`)).json()) as { value: number }[]
        return logs.filter((log) => log.value > 0).length
      }).toBe(0)
      // WHY: the undo reads the activity again, and that read fails too, so the message comes back when its retries end. https://tanstack.com/query/v5/docs/framework/react/guides/query-retries
      await expect(activity).toBeVisible({ timeout: 60_000 })

      read.heal()
      await activity.getByRole('button', { name: words.habits.detail.retry, exact: true }).click()
      await expect(activity).toHaveCount(0)
      await expect(page.getByRole('button', { name: words.habits.logHabit, exact: true })).toBeEnabled()
    })

    test('the figures of a habit say that they did not load, in place of the dashes, and come back after Try again', async ({ page }) => {
      test.setTimeout(180_000)
      const id = await createDoneHabit(page, 'Walk')
      const read = await failRead(page, `**/api/habits/${id}/metrics`)
      await page.goto(`/habits/${id}`)

      const figures = statusWith(page, says.figures)
      await expect(figures).toBeVisible({ timeout: 60_000 })
      await expect(page.getByText(words.habits.detail.currentStreak, { exact: true })).toHaveCount(0)

      read.heal()
      await figures.getByRole('button', { name: words.habits.detail.retry, exact: true }).click()
      await expect(figures).toHaveCount(0)
      await expect(page.getByText(words.habits.detail.currentStreak, { exact: true })).toBeVisible()
      await expect(page.getByText(words.habits.detail.longestStreak, { exact: true })).toBeVisible()
    })

    for (const part of ['goals', 'achievements'] as const) {
      test.describe(() => {
        test.use({ person: 'pro' })

        test(`Progress says that some numbers did not load when the ${part} fail, and shows the value after Try again`, async ({ page }) => {
          test.setTimeout(180_000)
          await createDoneHabit(page, 'Stretch')
          expect((await page.request.post('/api/goals', { data: { title: 'Run 10 km', targetValue: 10, unit: 'km' } })).ok()).toBe(true)
          const read = await failRead(page, part === 'goals' ? /\/api\/goals(\?|$)/ : '**/api/gamification/profile')
          await page.goto('/progress')

          const row = page.getByRole('link', { name: new RegExp(`^${words.progressScreen.sections[part]}`) })
          await expect(row).toBeVisible({ timeout: 60_000 })
          const message = page.getByRole('alert').filter({ hasText: says.progress })
          await expect(message).toBeVisible({ timeout: 60_000 })
          await expect(row).toHaveAttribute('href', `/progress/${part}`)

          read.heal()
          await page.getByRole('button', { name: words.common.retry, exact: true }).click()
          await expect(message).toHaveCount(0)
          await expect(row).toContainText(says[part])
        })
      })
    }
  })
}
