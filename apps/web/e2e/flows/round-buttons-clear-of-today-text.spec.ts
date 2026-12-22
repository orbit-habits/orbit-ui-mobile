import type { Page } from '@playwright/test'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 }, language: 'pt-BR' })

const words = ptBR

async function crossedButtons(page: Page, text: string) {
  return page.evaluate(
    ({ text, labels }) => {
      const element = [...document.querySelectorAll('p, div')].find((candidate) => candidate.children.length === 0 && candidate.textContent === text)
      if (!element) return ['no text']
      const range = document.createRange()
      range.selectNodeContents(element)
      const lines = [...range.getClientRects()]
      const crossed: string[] = []
      for (const label of labels) {
        const button = document.querySelector(`button[aria-label="${label}"]`)
        if (!button) continue
        const box = button.getBoundingClientRect()
        const hit = lines.some((line) => !(box.left >= line.right || line.left >= box.right || box.top >= line.bottom || line.top >= box.bottom))
        if (hit) crossed.push(label)
      }
      return crossed
    },
    { text, labels: [words.shell.astraButton.open, words.nav.createHabit] },
  )
}

async function noButtonOnText(page: Page, text: string) {
  const scroller = page.locator('[data-shell-scroller]')
  const end = await scroller.evaluate((element) => element.scrollHeight - element.clientHeight)
  for (let top = 0; top <= end + 24; top += 24) {
    await scroller.evaluate((element, value) => { element.scrollTop = value }, Math.min(top, end))
    await page.waitForTimeout(50)
    expect(await crossedButtons(page, text), `a round button sits on "${text}" at scroll ${top}`).toEqual([])
  }
}

test('with no habits, the round Orbit button never covers the text under the title', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/')
  await expect(page.getByText(words.habits.noHabitsBody)).toBeVisible()
  await page.waitForTimeout(500)
  await noButtonOnText(page, words.habits.noHabitsBody)
  await noButtonOnText(page, words.habits.emptyState)
})

test('on the completed day, after a reload, the round buttons never cover the line under "Você conseguiu"', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  for (const title of ['Ler dez páginas', 'Beber água']) {
    expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  }
  await page.goto('/')
  const log = page.getByRole('button', { name: new RegExp(words.habits.logHabit) })
  for (let left = 2; left > 0; left -= 1) {
    await expect(log).toHaveCount(left)
    await log.first().click()
  }
  await expect(page.getByText(words.habits.allDoneHint)).toBeVisible()
  await page.reload()
  await expect(page.getByText(words.habits.allDoneHint)).toBeVisible()
  await page.waitForTimeout(500)
  await noButtonOnText(page, words.habits.allDoneHint)
})
