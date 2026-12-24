import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, finishCreate, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const CASES = [
  { language: 'en', words: en, weekdays: 'every Monday, Wednesday and Friday' },
  { language: 'pt-BR', words: ptBR, weekdays: 'às segundas, quartas e sextas' },
] as const

for (const { language, words, weekdays } of CASES) {
  test.describe(language, () => {
    test.use({ language })

    test(`the proposed dashed outline wraps the field box below its label (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/habits/new')

      const what = page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })
      await expect(what).toBeVisible()
      await what.fill('Musculacao')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()

      await expect(page.getByRole('heading', { name: words.habits.flow.when.question, exact: true })).toBeVisible()
      const whenProposed = page.getByRole('group', { name: words.habits.detail.proposed, exact: true })
      await expect(whenProposed).toBeAttached({ timeout: 15_000 })
      await whenProposed.scrollIntoViewIfNeeded()

      const whenInput = page.getByRole('textbox', { name: words.habits.flow.when.freeLabel, exact: true })
      await expect(whenInput).toHaveValue(weekdays)
      const whenGeometry = await whenInput.evaluate((input) => {
        const proposed = input.closest('[data-proposed]')!
        const root = input.closest('[data-input-root]')!
        const label = root.querySelector('label')!
        const probe = document.createElement('span')
        probe.style.color = 'var(--fg-3)'
        input.parentElement!.append(probe)
        const fg3 = getComputedStyle(probe).color
        probe.remove()
        const proposedBox = proposed.getBoundingClientRect()
        const labelBox = label.getBoundingClientRect()
        const perim = root.querySelector('[data-focus-perimeter]')!
        return {
          containsLabel: proposed.contains(label),
          clearance: proposedBox.top - labelBox.bottom,
          inputColor: getComputedStyle(input).color,
          fg3,
          proposedOutlineStyle: getComputedStyle(proposed, '::after').outlineStyle,
          restingShadow: getComputedStyle(perim, '::after').boxShadow,
        }
      })
      expect(whenGeometry.containsLabel).toBe(false)
      expect(whenGeometry.clearance).toBeGreaterThanOrEqual(4)
      expect(whenGeometry.inputColor).toBe(whenGeometry.fg3)
      expect(whenGeometry.proposedOutlineStyle).toBe('dashed')
      expect(whenGeometry.restingShadow).toBe('none')

      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(page.getByRole('heading', { name: words.habits.flow.time.question, exact: true })).toBeVisible()
      await expect(page.getByRole('group', { name: words.habits.detail.proposed, exact: true })).toHaveCount(0)
      await expect(page.getByText(/^0?7:30( AM)?$/).first()).toBeVisible()
      await expect(page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.time.none}`) })).toBeVisible()

      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await finishCreate(page, words, words.habits.createHabit)
      await page.getByRole('button', { name: words.habits.createHabit, exact: true }).click()
      await expect(page.getByRole('heading', { name: words.result.title, exact: true })).toBeVisible()
      await page.getByRole('button', { name: words.result.seeToday, exact: true })
        .or(page.getByRole('button', { name: words.result.seeCalendar, exact: true })).click()
      await page.goto('/')
      await page.getByRole('radio', { name: words.habits.viewAll, exact: true }).click()
      await expect(page.getByText('Musculacao', { exact: true }).first()).toBeVisible()
    })
  })
}
