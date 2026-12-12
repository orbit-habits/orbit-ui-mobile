import { expect, type Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { API } from '@orbit/shared/api'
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
        test.use({ appLocale: locale, viewport: { width, height: 1000 }, layoutProfile: { themePreference: theme }, guidedFlows: true })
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
          await expect(screen.getByRole('button', { name: `${flow.summary.type}, ${messages.habits.form.typeTask}`, exact: true })).toBeVisible()
          const noDate = screen.getByRole('button', { name: `${flow.summary.when}, ${flow.summary.noDate}`, exact: true })
          await expect(noDate).toBeVisible()
          await expect(screen.getByRole('button', { name: new RegExp(`^${flow.summary.time}, `) })).toHaveCount(0)
          await expect(screen.getByRole('radiogroup', { name: messages.habits.form.frequency, exact: true })).toHaveCount(0)
          await expect(screen.getByRole('textbox', { name: flow.when.freeLabel, exact: true })).toHaveCount(0)
          const bounds = await expectInsideViewport(noDate, width)
          expect(bounds.height).toBeGreaterThanOrEqual(48)
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
          await expect(screen.getByRole('button', { name: messages.habits.createTask, exact: true })).toBeVisible()
        })

        test('keeps decisions ordered and timing inside its own step', async ({ page }) => {
          const messages = locale === 'en' ? en : ptBR
          const { flow, form } = messages.habits
          await page.goto('/habits/new')
          const screen = page.locator('[data-habit-create-screen]')
          const button = (name: string | RegExp) => screen.getByRole('button', { name, exact: typeof name === 'string' })
          const summaryChip = (label: string) => button(new RegExp(`^${label}, `))
          await expect(screen.getByRole('heading', { name: flow.what.question, exact: true })).toHaveCSS('font-size', '22px')
          await expect(button(flow.continue)).toBeVisible()
          await screen.getByRole('textbox', { name: flow.what.label, exact: true }).fill('Walk')
          await button(flow.continue).click()

          const options = screen.getByRole('group', { name: flow.when.question, exact: true })
          const dated = options.getByRole('button', { name: flow.when.today, exact: true })
          const noDate = options.getByRole('button', { name: flow.when.noDate, exact: true })
          await expect(options.getByRole('button')).toHaveCount(4)
          const noDateBounds = await expectInsideViewport(noDate, width)
          expect(noDateBounds.height).toBeGreaterThanOrEqual(width >= 1024 ? 44 : 48)
          await expectWholeLabel(noDate)
          const free = screen.getByRole('textbox', { name: flow.when.freeLabel, exact: true })
          expect((await free.boundingBox())!.y).toBeGreaterThan((await dated.boundingBox())!.y + noDateBounds.height)
          await noDate.click()

          await expect(screen.getByRole('heading', { name: flow.confirm.question, exact: true })).toBeVisible()
          await expect(button(`${flow.summary.type}, ${form.typeTask}`)).toBeVisible()
          await expect(button(`${flow.summary.when}, ${flow.summary.noDate}`)).toBeVisible()
          await expect(summaryChip(flow.summary.time)).toHaveCount(0)
          await expect(screen.getByRole('textbox', { name: flow.when.freeLabel, exact: true })).toHaveCount(0)

          await summaryChip(flow.summary.when).click()
          await options.getByRole('button', { name: flow.when.today, exact: true }).click()
          await expect(summaryChip(flow.summary.time)).toBeVisible()
          await expect(summaryChip(flow.summary.duration)).toHaveCount(0)
          await summaryChip(flow.summary.type).click()
          await screen.getByRole('radiogroup', { name: form.itemType, exact: true }).getByRole('radio', { name: new RegExp(form.typeHabit) }).click()
          await expect(button(`${flow.summary.type}, ${form.typeHabit}`)).toBeVisible()
          await summaryChip(flow.summary.when).click()
          await expect(screen.getByRole('group', { name: flow.repeat.question, exact: true }).getByRole('button')).toHaveCount(2)
          await button(flow.continue).click()

          const timeChip = summaryChip(flow.summary.time)
          const whenChip = summaryChip(flow.summary.when)
          const whenBox = (await whenChip.boundingBox())!
          const timeBox = (await timeChip.boundingBox())!
          expect(timeBox.y + 1).toBeGreaterThanOrEqual(whenBox.y)
          await timeChip.click()
          await screen.getByRole('textbox', { name: flow.time.freeLabel, exact: true }).fill('08:00')
          await expect(summaryChip(flow.summary.duration)).toBeVisible()
          await summaryChip(flow.summary.duration).click()
          await expect(screen.getByRole('textbox', { name: form.dueEndTime, exact: true })).toBeVisible()
          await button(flow.continue).click()

          await summaryChip(flow.summary.reminder).click()
          await screen.getByRole('button', { name: flow.reminderKind.repeat, exact: true }).click()
          await expect(screen.getByRole('combobox', { name: form.repeatInterval, exact: true })).toBeVisible()
          const scroll = await screen.locator('[data-flow-scroll]').evaluate((element) => {
            const box = element.getBoundingClientRect()
            return { left: box.left, right: box.right, scrollWidth: document.documentElement.scrollWidth }
          })
          expect(scroll.left).toBeGreaterThanOrEqual(0)
          expect(scroll.right).toBeLessThanOrEqual(width)
          expect(scroll.scrollWidth).toBeLessThanOrEqual(width)
          await button(flow.continue).click()
          await button(flow.more).click()
          for (const id of ['description', 'checklist', 'subHabits', 'avoid', 'tags', 'goals', 'endDate'] as const) {
            await expect(screen.getByRole('button', { name: flow.optional[id] })).toBeVisible()
          }
        })
      })
    }
  }
}
