import { expect, type Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { API } from '@orbit/shared/api'
import { startsWith, tileName } from './create-flow'
import { test } from './upgrade-fixtures'
import { setLayoutFixtureSession } from './profile-session'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'

async function expectWholeLabel(control: Locator) {
  const fits = await control.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element)
    return [...range.getClientRects()].every(line => line.left >= bounds.left - 1 && line.right <= bounds.right + 1)
  })
  expect(fits).toBe(true)
}

async function expectInsideViewport(control: Locator, width: number) {
  const bounds = (await control.boundingBox())!
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
  return bounds
}

for (const locale of ['en', 'pt-BR'] as const) {
  for (const width of [320, 360, 384, 412, 1280]) {
    for (const theme of ['light', 'dark'] as const) {
      test.describe(`form decisions ${locale} ${width}px ${theme}`, () => {
        test.use({ appLocale: locale, viewport: { width, height: 1000 }, layoutProfile: { themePreference: theme } })
        test('opens an undated task from General without repetition controls', async ({ page, context }) => {
          const messages = locale === 'en' ? en : ptBR
          const { flow } = messages.habits
          await setLayoutFixtureSession(context, [{ path: API.habits.list, body: emptyHabitsPageFixture }])
          await page.goto('/')
          await page.getByRole('radiogroup', { name: messages.habits.viewsLabel }).getByRole('radio', { name: messages.habits.viewGeneral, exact: true }).click()
          await page.getByRole('button', { name: messages.habits.createManually, exact: true }).click()
          const screen = page.locator('[data-habit-create-screen]')
          await expect(screen.getByRole('heading', { name: flow.what.question, exact: true })).toBeVisible()
          await screen.getByRole('textbox', { name: flow.what.label, exact: true }).fill('Walk')
          await screen.getByRole('button', { name: flow.continue, exact: true }).click()
          await expect(screen.getByRole('heading', { name: flow.confirm.question, exact: true })).toBeVisible()
          const noDate = screen.getByRole('button', { name: messages.habits.sentence.change.replace('{text}', messages.habits.sentence.noDate), exact: true })
          await expect(noDate).toBeVisible()
          await expect(screen.getByRole('radiogroup', { name: messages.habits.form.frequency, exact: true })).toHaveCount(0)
          await expect(screen.getByRole('textbox', { name: flow.when.freeLabel, exact: true })).toHaveCount(0)
          const bounds = await expectInsideViewport(noDate, width)
          expect(bounds.height).toBeGreaterThanOrEqual(44)
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
          await expect(screen.getByRole('button', { name: messages.habits.createTask, exact: true })).toBeVisible()
        })

        test('keeps decisions ordered and timing inside its own step', async ({ page }) => {
          const messages = locale === 'en' ? en : ptBR
          const { flow, form } = messages.habits
          await page.goto('/habits/new')
          const screen = page.locator('[data-habit-create-screen]')
          const button = (name: string | RegExp) => screen.getByRole('button', { name, exact: typeof name === 'string' })
          await expect(screen.getByRole('heading', { name: flow.what.question, exact: true })).toHaveCSS('font-size', '22px')
          await expect(button(flow.continue)).toBeVisible()
          await screen.getByRole('textbox', { name: flow.what.label, exact: true }).fill('Walk')
          await button(flow.continue).click()

          const options = screen.getByRole('radiogroup', { name: flow.when.question, exact: true })
          const dated = options.getByRole('radio', { name: startsWith(flow.when.today) })
          const noDate = options.getByRole('radio', { name: flow.when.noDate, exact: true })
          await expect(options.getByRole('radio')).toHaveCount(5)
          const noDateBounds = await expectInsideViewport(noDate, width)
          expect(noDateBounds.height).toBeGreaterThanOrEqual(44)
          await expectWholeLabel(noDate)
          const free = screen.getByRole('textbox', { name: flow.when.freeLabel, exact: true })
          expect((await free.boundingBox())!.y).toBeGreaterThan((await dated.boundingBox())!.y + noDateBounds.height)
          await noDate.click()

          const word = (text: string) => button(messages.habits.sentence.change.replace('{text}', text))
          await expect(screen.getByRole('heading', { name: flow.confirm.question, exact: true })).toBeVisible()
          await expect(word(messages.habits.sentence.noDate)).toBeVisible()
          await expect(screen.getByRole('textbox', { name: flow.when.freeLabel, exact: true })).toHaveCount(0)

          await word(messages.habits.sentence.noDate).click()
          await options.getByRole('radio', { name: startsWith(flow.when.today) }).click()
          await expect(screen.getByRole('heading', { name: flow.time.question, exact: true })).toBeVisible()
          await screen.locator('button', { hasText: flow.time.none }).click()
          await expect(screen.getByRole('heading', { name: flow.confirm.question, exact: true })).toBeVisible()

          await button(flow.more).click()
          const tiles = screen.getByRole('group', { name: flow.more, exact: true })
          for (const name of [form.checklist, form.description, form.tags, form.goals, form.ending]) {
            await expect(tiles.getByRole('button', { name: new RegExp(`^${name}(,|$)`) })).toBeVisible()
          }
          for (const tile of await tiles.getByRole('button').all()) await expectInsideViewport(tile, width)
        })
      })
    }
  }
}
