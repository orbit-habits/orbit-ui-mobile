import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { ORBIT_MASCOT_BOX_WIDTH, ORBIT_MASCOT_PLANET_RADIUS } from '@orbit/shared/contracts/brand'
import type { Locator } from '@playwright/test'
import { expect, test } from './support'

// WHY: in the first steps, a yearly bill in the words of a person comes back once a year on its date, as in the create flow since #3221. https://github.com/orbit-habits/orbit-tickets/issues/3232
test.use({ person: 'new', viewport: { width: 360, height: 640 } })

const CASES = {
  'pt-BR': { words: ptBR, phrase: 'todo dia 30 de janeiro pagar IPVA', title: 'pagar IPVA', when: 'todo ano em 30 de janeiro' },
  en: { words: en, phrase: 'every January 30 renew the car tax', title: 'renew the car tax', when: 'every year on January 30' },
} as const

interface SavedItem { title: string; frequencyUnit?: string | null; frequencyQuantity?: number | null; days?: string[] | null; dueDate?: string | null }

function nextJanuary30(today: string): string {
  const year = Number(today.slice(0, 4))
  return today <= `${year}-01-30` ? `${year}-01-30` : `${year + 1}-01-30`
}

async function openIntervalWithoutCoveringWords(interval: Locator) {
  const page = interval.page()
  await expect(page.locator('[data-scene-layer] .k-scene-flat')).toBeVisible()
  const screen = page.locator('[data-onboarding-flow]')
  const transition = await screen.evaluateHandle((flow, planetRatio) => {
    const covered = new Set<string>()
    const sample = () => {
      const orbit = document.querySelector('[data-scene-layer] .k-scene-flat')
      if (!orbit || flow.getAttribute('data-view') !== 'interval') return
      const { left, top, width, height } = orbit.getBoundingClientRect()
      const x = left + width / 2
      const y = top + height / 2
      for (const word of flow.querySelectorAll('[data-sentence-word]')) {
        const range = document.createRange()
        range.selectNodeContents(word)
        for (const line of range.getClientRects()) {
          const nearestX = Math.max(line.left, Math.min(x, line.right))
          const nearestY = Math.max(line.top, Math.min(y, line.bottom))
          if (Math.hypot(x - nearestX, y - nearestY) < width * planetRatio) covered.add(word.textContent.trim())
        }
      }
    }
    const result = new Promise<string[]>((resolve) => {
      const observer = new MutationObserver(() => {
        if (flow.getAttribute('data-view') !== 'interval') return
        observer.disconnect()
        sample()
        const desk = flow.querySelector('.k-desk')
        const until = Promise.allSettled(desk?.getAnimations().map((animation) => animation.finished) ?? [])
        let frame = requestAnimationFrame(function check() {
          sample()
          frame = requestAnimationFrame(check)
        })
        void until.then(() => {
          cancelAnimationFrame(frame)
          resolve([...covered])
        })
      })
      observer.observe(flow, { attributeFilter: ['data-view'] })
    })
    return { result }
  }, ORBIT_MASCOT_PLANET_RADIUS / ORBIT_MASCOT_BOX_WIDTH)
  await interval.click()
  const covered = await transition.evaluate(({ result }) => result)
  await transition.dispose()
  expect(covered, 'words covered while the interval opens').toEqual([])
  await expect(page.locator('[data-scene-layer] .k-scene-flat')).toBeVisible()
}

for (const language of ['pt-BR', 'en'] as const) {
  const { words, phrase, title, when } = CASES[language]
  test.describe(language, () => {
    test.use({ language })

    test(`a day and a month in the first steps make a habit that comes back each year on that day (${language})`, async ({ page }) => {
      test.setTimeout(180_000)
      const flow = words.onboarding.flow
      await page.goto('/')
      for (let step = 0; step < 3; step += 1) await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await page.getByRole('textbox', { name: flow.guided.what.question.replaceAll('|', ' '), exact: true }).fill(phrase)
      await page.getByRole('button', { name: flow.continue, exact: true }).click()

      const sentence = page.getByRole('heading', { level: 1 })
      await expect(sentence).toContainText(when)
      await expect(sentence).toContainText(title)
      await expect(sentence).not.toContainText(language === 'pt-BR' ? '30 de janeiro pagar' : 'January 30 renew')
      await page.screenshot({ path: test.info().outputPath(`when-${language}.png`), fullPage: true })

      await page.getByRole('button', { name: flow.sentence.change.replace('{part}', flow.guided.summary.mode).replace('{value}', when), exact: true }).click()
      const interval = page.getByRole('radio', { name: flow.guided.mode.interval, exact: true })
      await expect(interval).toBeChecked()
      await openIntervalWithoutCoveringWords(interval)
      await expect(page.getByRole('radio', { name: flow.when.units.year, exact: true })).toBeChecked()
      await page.screenshot({ path: test.info().outputPath(`interval-${language}.png`), fullPage: true })
      await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await expect(page.getByRole('radio', { name: flow.guided.time.none, exact: true })).toBeVisible()
      await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await expect(sentence).toContainText(when)

      await page.getByRole('button', { name: flow.create, exact: true }).click()
      await expect(page.getByRole('button', { name: flow.continue, exact: true })).toBeVisible({ timeout: 30_000 })

      const response = await page.request.get(`/api/habits?search=${encodeURIComponent(title)}&pageSize=200`)
      expect(response.ok()).toBe(true)
      const { items = [] } = (await response.json()) as { items?: SavedItem[] }
      const item = items.find((saved) => saved.title.toLowerCase() === title.toLowerCase())
      expect(item, `${title} is saved`).toBeDefined()
      const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'))
      expect(item).toMatchObject({ frequencyUnit: 'Year', frequencyQuantity: 1, dueDate: nextJanuary30(today) })
      expect(item?.days ?? []).toEqual([])
    })
  })
}
