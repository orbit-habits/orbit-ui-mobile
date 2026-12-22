import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

const KEYBOARD_OPEN_VIEWPORT = { width: 360, height: 341 }
const SHORT_PHONE_VIEWPORT = { width: 360, height: 640 }

for (const [language, words, phrase, marks, expectedTitle] of [
  ['en', en, 'Read ten pages every day at 9pm', ['every day', 'at 9pm'], 'Read ten pages'],
  ['pt-BR', ptBR, 'Ler dez páginas todo dia às 21h', ['todo dia', 'às 21h'], 'Ler dez páginas'],
] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`keeps Orbit, understood chips and More options whole in the 360x640 create flow (${language})`, async ({ page }) => {
      await page.setViewportSize(KEYBOARD_OPEN_VIEWPORT)
      await page.goto('/habits/new')

      const field = page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })
      await expect(field).toBeVisible()
      await field.fill(phrase)

      for (const mark of marks) {
        await expect(page.getByRole('listitem').filter({ hasText: mark })).toBeVisible()
      }

      const phraseBoxes = await page.evaluate(() => {
        const scroll = document.querySelector<HTMLElement>('[data-flow-scroll]')!
        const mascot = document.querySelector<SVGElement>('[data-flow-orbit-group] svg')!
        const items = [...document.querySelectorAll<HTMLElement>('[data-question-flow] mark')]
        const scrollBox = scroll.getBoundingClientRect()
        const mascotBox = mascot.getBoundingClientRect()
        return {
          scrollTop: scrollBox.top,
          scrollBottom: scrollBox.bottom,
          mascotTop: mascotBox.top,
          mascotBottom: mascotBox.bottom,
          marks: items.map((item) => {
            const box = item.getBoundingClientRect()
            return { top: box.top, bottom: box.bottom }
          }),
        }
      })

      expect(phraseBoxes.mascotTop).toBeGreaterThanOrEqual(phraseBoxes.scrollTop)
      expect(phraseBoxes.marks).toHaveLength(2)
      for (const mark of phraseBoxes.marks) {
        expect(mark.top).toBeGreaterThanOrEqual(phraseBoxes.scrollTop)
        expect(mark.bottom).toBeLessThanOrEqual(phraseBoxes.scrollBottom)
      }

      await page.setViewportSize(SHORT_PHONE_VIEWPORT)
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await page.getByRole('button', { name: words.habits.flow.reminder.yes, exact: true }).click()
      await expect(page.getByRole('heading', { name: words.habits.flow.confirm.question, exact: true })).toBeVisible()

      const more = page.getByRole('button', { name: words.habits.flow.more, exact: true })
      await expect(more).toBeVisible()

      const summaryBoxes = await page.evaluate(() => {
        const scroll = document.querySelector<HTMLElement>('[data-flow-scroll]')!
        const mascot = document.querySelector<SVGElement>('[data-flow-orbit-group] svg')!
        return {
          overflow: scroll.scrollHeight - scroll.clientHeight,
          scrollTop: scroll.getBoundingClientRect().top,
          scrollBottom: scroll.getBoundingClientRect().bottom,
          mascotTop: mascot.getBoundingClientRect().top,
        }
      })
      const moreBox = (await more.boundingBox())!
      const createButton = page.getByRole('button', { name: words.habits.createHabit, exact: true })
      const createBox = (await createButton.boundingBox())!

      const moreBottom = moreBox.y + moreBox.height
      expect(summaryBoxes.overflow).toBeLessThanOrEqual(0)
      expect(summaryBoxes.mascotTop).toBeGreaterThanOrEqual(summaryBoxes.scrollTop)
      expect(moreBottom).toBeLessThanOrEqual(summaryBoxes.scrollBottom)
      expect(moreBottom).toBeLessThanOrEqual(createBox.y)

      await createButton.click()
      await page.getByRole('button', { name: words.result.seeToday, exact: true }).click()
      await expect(page.getByText(expectedTitle)).toBeVisible()
    })
  })
}
