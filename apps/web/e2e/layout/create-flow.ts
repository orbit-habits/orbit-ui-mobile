import { expect, type Locator, type Page } from '@playwright/test'
import type en from '@orbit/shared/i18n/en.json'
import type ptBR from '@orbit/shared/i18n/pt-BR.json'

type Words = typeof en | typeof ptBR

/** The create screen of a habit. */
export const createScreen = (page: Page) => page.locator('[data-habit-create-screen]')

/** Types the sentence, goes on and picks "No date": the screen then holds the sentence, "More options" and the create button. */
export async function createUntilSentence(page: Page, words: Words, title = 'Pack the bag'): Promise<Locator> {
  const { flow } = words.habits
  await page.goto('/habits/new')
  const screen = createScreen(page)
  await screen.getByRole('textbox', { name: flow.what.label, exact: true }).fill(title)
  await screen.getByRole('button', { name: flow.continue, exact: true }).click()
  await screen.getByRole('radio', { name: flow.when.noDate, exact: true }).click()
  await expect(screen.getByRole('heading', { name: flow.confirm.question, exact: true })).toBeVisible()
  return screen
}

/** Opens "More options" in a create screen or an edit dialog, then the tile with this name ("Checklist", "Tags"). */
export async function openMoreTile(scope: Locator, words: Words, tile: string | RegExp) {
  const { flow } = words.habits
  const more = scope.getByRole('button', { name: flow.more, exact: true })
  if (await more.count() > 0) await more.click()
  const tiles = scope.getByRole('group', { name: flow.more, exact: true })
  await expect(tiles).toBeVisible()
  await tiles.getByRole('button', { name: tile }).click()
}

/** The tile name, as it reads before it holds a value. */
export const tileName = (name: string) => new RegExp(`^${name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}(,|$)`)

/** A name that starts with this text: an answer reads "Today 4" when it holds a hint. */
export const startsWith = (name: string) => new RegExp(`^${name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
