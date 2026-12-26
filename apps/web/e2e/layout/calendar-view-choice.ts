import { expect, type Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

type CalendarWords = typeof en | typeof ptBR

/** The views are words in one line. When the line has no room they fold into one menu button, so a person reaches each view by either way. */
export async function chooseCalendarView(page: Page, words: CalendarWords, view: 'month' | 'week' | 'range' | 'agenda') {
  const radio = page.getByRole('radio', { name: words.calendar.view[view], exact: true })
  const trigger = page.getByRole('button', { name: new RegExp(`^${words.calendar.view.switchLabel}: `) })
  await expect(radio.or(trigger)).toBeVisible()
  const opened = page.locator(`[data-calendar-view="${view}"]`)
  if (await radio.count()) {
    await radio.click()
    await expect(opened).toBeVisible()
    return
  }
  await trigger.click()
  const choices = page.getByRole('menu').or(page.getByRole('dialog'))
  await choices.getByText(words.calendar.view[view], { exact: true }).click()
  await expect(choices).toHaveCount(0)
  await expect(opened).toBeVisible()
}
