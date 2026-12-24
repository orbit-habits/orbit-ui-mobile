import { expect, type Locator, type Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

/** Today shows its list of rows only in the views All and General. The day dial stands in the view Today. */
export async function showTodayRows(page: Page, view: 'viewAll' | 'viewGeneral' = 'viewAll') {
  const views = page.getByRole('radiogroup', { name: en.habits.viewsLabel, exact: true }).or(page.getByRole('radiogroup', { name: ptBR.habits.viewsLabel, exact: true }))
  const radio = views.getByRole('radio', { name: en.habits[view], exact: true }).or(views.getByRole('radio', { name: ptBR.habits[view], exact: true }))
  await radio.click()
  await expect(radio).toHaveAttribute('aria-checked', 'true')
}

/** The menu of a row opens on a right click or a long press: the button of the row is hidden. */
export async function openRowMenu(row: Locator) {
  await row.click({ button: 'right' })
}
