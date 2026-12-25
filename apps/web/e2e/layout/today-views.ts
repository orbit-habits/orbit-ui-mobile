import { expect, type Page } from '@playwright/test'
import type en from '@orbit/shared/i18n/en.json'
import type ptBR from '@orbit/shared/i18n/pt-BR.json'

/** Today shows the day dial first. The rows of the habit list stand in the views "All" and "General" and in a search. */
export async function openTodayView(page: Page, words: typeof en | typeof ptBR, view: 'all' | 'general') {
  const label = view === 'all' ? words.habits.viewAll : words.habits.viewGeneral
  const radio = page.getByRole('radiogroup', { name: words.habits.viewsLabel }).getByRole('radio', { name: label, exact: true })
  await radio.click()
  await expect(radio).toHaveAttribute('aria-checked', 'true')
}
