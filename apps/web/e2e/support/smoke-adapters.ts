import { expect, type Locator, type Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

function localizedRole(root: Page | Locator, role: Parameters<Page['getByRole']>[0], english: string | RegExp, portuguese: string | RegExp): Locator {
  return root.getByRole(role, { name: english, exact: true })
    .or(root.getByRole(role, { name: portuguese, exact: true }))
}

function titleName(text: string): string {
  return text.replace('|', ' ')
}

function describedTypeName(label: string, hint: string): RegExp {
  const parts = [label, hint].map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${parts.join('\\s*')}$`)
}

async function handleSmokePrompts(page: Page): Promise<void> {
  const trial = localizedRole(page, 'dialog', titleName(en.pro.trial.title), titleName(ptBR.pro.trial.title))
  await page.addLocatorHandler(trial, async (dialog) => {
    await localizedRole(dialog, 'button', en.trial.expired.continueFree, ptBR.trial.expired.continueFree).click()
  })
  const calendar = localizedRole(page, 'dialog', en.onboarding.wizard.calendarTitle, ptBR.onboarding.wizard.calendarTitle)
    .or(localizedRole(page, 'dialog', en.onboarding.wizard.calendarQuestion, ptBR.onboarding.wizard.calendarQuestion))
  await page.addLocatorHandler(calendar, async (dialog) => {
    await localizedRole(dialog, 'button', en.common.later, ptBR.common.later).click()
  })
  const consent = localizedRole(page, 'dialog', en.marketingConsent.prompt.title, ptBR.marketingConsent.prompt.title)
  await page.addLocatorHandler(consent, async (dialog) => {
    await localizedRole(dialog, 'button', en.marketingConsent.prompt.decline, ptBR.marketingConsent.prompt.decline).click()
  })
  const habitImport = localizedRole(page, 'dialog', en.onboarding.wizard.importTitle, ptBR.onboarding.wizard.importTitle)
  await page.addLocatorHandler(habitImport, async (dialog) => {
    await localizedRole(dialog, 'button', en.onboarding.wizard.importNotNow, ptBR.onboarding.wizard.importNotNow).click()
  })
  const referral = page.getByRole('dialog').filter({
    has: localizedRole(page, 'button', en.referral.prompt.cta, ptBR.referral.prompt.cta),
  })
  await page.addLocatorHandler(referral, async (dialog) => {
    await localizedRole(dialog, 'button', en.referral.prompt.later, ptBR.referral.prompt.later).click()
  })
  const milestoneShare = localizedRole(page, 'dialog', en.milestoneShare.title, ptBR.milestoneShare.title)
  await page.addLocatorHandler(milestoneShare, async (dialog) => {
    await localizedRole(dialog, 'button', en.milestoneShare.later, ptBR.milestoneShare.later).click()
  })
}

export async function expectAppNavigation(page: Page): Promise<void> {
  await handleSmokePrompts(page)
  await expect(localizedRole(page, 'navigation', en.nav.mainNavigation, ptBR.nav.mainNavigation)).toBeVisible()
}

type SmokeItemType = 'task' | 'habit'

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function guidedAnswers(page: Page, itemType: SmokeItemType) {
  const when = itemType === 'task'
    ? { en: en.habits.flow.when.today, pt: ptBR.habits.flow.when.today }
    : { en: en.habits.flow.when.everyDay, pt: ptBR.habits.flow.when.everyDay }
  const question = (english: string | RegExp, portuguese: string | RegExp, answerEnglish: string, answerPortuguese: string, multiple = false) => {
    const group = localizedRole(page, multiple ? 'group' : 'radiogroup', english, portuguese)
    const startsWith = (text: string) => new RegExp(`^${escapeRegExp(text)}`)
    return { group, option: localizedRole(group, multiple ? 'checkbox' : 'radio', startsWith(answerEnglish), startsWith(answerPortuguese)) }
  }
  return [
    question(en.habits.flow.when.question, ptBR.habits.flow.when.question, when.en, when.pt),
    question(en.habits.flow.time.question, ptBR.habits.flow.time.question, en.habits.flow.time.none, ptBR.habits.flow.time.none),
    question(en.habits.sentence.reminderChoices, ptBR.habits.sentence.reminderChoices,
      en.habits.flow.reminder.no, ptBR.habits.flow.reminder.no, true),
  ]
}

function typeRadio(page: Page, itemType: SmokeItemType): Locator {
  const label = itemType === 'task' ? 'typeTask' : 'typeHabit'
  const hint = itemType === 'task' ? 'typeTaskHint' : 'typeHabitHint'
  return localizedRole(page, 'radio',
    describedTypeName(en.habits.form[label], en.habits.form[hint]),
    describedTypeName(ptBR.habits.form[label], ptBR.habits.form[hint]))
}

function createLabel(page: Page, itemType: SmokeItemType): Locator {
  return localizedRole(page, 'button',
    itemType === 'task' ? en.habits.createTask : en.habits.createHabit,
    itemType === 'task' ? ptBR.habits.createTask : ptBR.habits.createHabit)
}

function summaryRow(page: Page, english: string, portuguese: string): Locator {
  return localizedRole(page, 'button', new RegExp(`^${escapeRegExp(english)}`), new RegExp(`^${escapeRegExp(portuguese)}`))
}

async function restoreRequestedType(page: Page, itemType: SmokeItemType): Promise<void> {
  await summaryRow(page, en.habits.flow.summary.type, ptBR.habits.flow.summary.type).click()
  await typeRadio(page, itemType).click()
  if (itemType === 'task') await summaryRow(page, en.habits.flow.summary.when, ptBR.habits.flow.summary.when).click()
}

async function expectLeftCreateRoute(page: Page): Promise<void> {
  await expect(page).not.toHaveURL(/\/habits\/new(?:[?#]|$)/)
}

export async function createGuidedHabit(page: Page, title: string, itemType: SmokeItemType, titleInput: Locator): Promise<void> {
  await titleInput.fill(title)
  await localizedRole(page, 'button', en.habits.flow.continue, ptBR.habits.flow.continue).click()
  const submit = createLabel(page, itemType)
  const otherSubmit = createLabel(page, itemType === 'task' ? 'habit' : 'task')
  const answers = guidedAnswers(page, itemType)
  const anyStep = answers.reduce((steps, answer) => steps.or(answer.group), submit.or(otherSubmit))
  for (let turn = 0; turn <= answers.length + 2; turn += 1) {
    await expect(anyStep.first()).toBeVisible({ timeout: 30_000 })
    if (await submit.isVisible()) break
    if (await otherSubmit.isVisible()) { await restoreRequestedType(page, itemType); continue }
    for (const answer of answers) {
      if (!await answer.group.isVisible()) continue
      await answer.option.click()
      await expect(answer.group).toBeHidden()
      break
    }
  }
  await expect(submit).toBeEnabled()
  await submit.click()
  const result = localizedRole(page, 'dialog', en.result.title, ptBR.result.title)
  await expect(result).toBeVisible({ timeout: 30_000 })
  await localizedRole(result, 'button', en.result.seeToday, ptBR.result.seeToday)
    .or(localizedRole(result, 'button', en.result.seeCalendar, ptBR.result.seeCalendar)).first().click()
  await expect(result).toBeHidden()
  await expectLeftCreateRoute(page)
}

/** Creates one habit through the guided create flow, the only flow a person sees: it asks for the words first, then each open question, then the summary. */
export async function createSmokeHabit(page: Page, title: string, itemType: SmokeItemType = 'task'): Promise<void> {
  await handleSmokePrompts(page)
  const create = localizedRole(page, 'button', en.nav.createHabit, ptBR.nav.createHabit)
  const emptyCreate = localizedRole(page, 'button', en.habits.createManually, ptBR.habits.createManually)
  await expect(create.or(emptyCreate).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 })
  // WHY: when Orbit waits on the create button, the middle of the button opens the conversation and the plus at its right creates, so the press goes where the plus is in both looks. https://github.com/orbit-habits/orbit-tickets/issues/3043
  if (await create.filter({ visible: true }).count()) await create.filter({ visible: true }).first().click({ position: { x: 48, y: 25 } })
  else await emptyCreate.filter({ visible: true }).first().click()
  await page.waitForURL(/\/habits\/new/)
  const guidedTitle = localizedRole(page, 'textbox', en.habits.flow.what.label, ptBR.habits.flow.what.label)
  await expect(guidedTitle).toBeVisible({ timeout: 30_000 })
  await createGuidedHabit(page, title, itemType, guidedTitle)
}

function habitEntry(page: Page, title: string): Locator {
  const list = localizedRole(page, 'list', en.habits.sectionLabel, ptBR.habits.sectionLabel)
  return list.getByRole('button', { name: new RegExp(`^${escapeRegExp(title)}(,|$)`) })
}

function dialCheck(page: Page, title: string, done: boolean): Locator {
  const key = done ? 'unlog' : 'logHabit'
  const name = (messages: typeof en) => `${key === 'unlog' ? messages.habits.actions.unlog : messages.habits.logHabit}: ${title}`
  return localizedRole(page, 'button', name(en), name(ptBR))
}

async function bringToFront(page: Page, title: string): Promise<void> {
  await habitEntry(page, title).dispatchEvent('click')
}

async function showDoneHabits(page: Page): Promise<void> {
  const seeDay = localizedRole(page, 'button', en.today.return.seeDay, ptBR.today.return.seeDay)
  const options = localizedRole(page, 'button', en.habits.listOptions, ptBR.habits.listOptions)
  await expect(seeDay.or(options).filter({ visible: true }).first()).toBeAttached()
  if (await seeDay.isVisible()) { await seeDay.dispatchEvent('click'); return }
  await options.filter({ visible: true }).click()
  const completed = localizedRole(page, 'menuitemcheckbox', en.habits.showCompletedMenu, ptBR.habits.showCompletedMenu)
  await expect(completed).toBeVisible()
  await completed.click()
}

/** Waits until the habit stands in the Today dial. */
export async function expectSmokeHabitListed(page: Page, title: string): Promise<void> {
  await expect(habitEntry(page, title)).toBeAttached({ timeout: 10_000 })
}

export async function logSmokeHabit(page: Page, title: string): Promise<void> {
  await handleSmokePrompts(page)
  await bringToFront(page, title)
  const check = dialCheck(page, title, false)
  await expect(check).toBeEnabled()
  await expect(check).toHaveAttribute('aria-pressed', 'false')
  const habitId = await page.locator('[role="listitem"][data-habit-id]').filter({ has: check }).getAttribute('data-habit-id')
  expect(habitId).toBeTruthy()
  const logged = page.waitForResponse(
    (response) => response.request().method() === 'POST' &&
      'next-action' in response.request().headers() &&
      response.request().postData()?.startsWith(`[${JSON.stringify(habitId)},`) === true &&
      /^\["[^"]+",\{"date":"\d{4}-\d{2}-\d{2}"\},/.test(response.request().postData() ?? ''),
    { timeout: 30_000 },
  )
  await check.click()
  const logResponse = await logged
  expect(logResponse.ok()).toBeTruthy()
  await expect(check).toBeHidden()
  await page.reload()
  await showDoneHabits(page)
  await bringToFront(page, title)
  await expect(dialCheck(page, title, true)).toHaveAttribute('aria-pressed', 'true')
}

export async function expectCheckout(page: Page): Promise<void> {
  await handleSmokePrompts(page)
  const checkout = localizedRole(page, 'button',
    en.upgrade.plans.checkoutLabelRecommended.replace('{interval}', en.upgrade.plans.yearly.name),
    ptBR.upgrade.plans.checkoutLabelRecommended.replace('{interval}', ptBR.upgrade.plans.yearly.name))
  const lifetimeProPlan = localizedRole(page, 'heading', titleName(en.pro.life.title), titleName(ptBR.pro.life.title))
  await expect(checkout.or(lifetimeProPlan)).toBeVisible()
  if (await lifetimeProPlan.isVisible()) {
    await expect(checkout).toBeHidden()
    return
  }
  await expect(checkout).toBeEnabled()
}

/** Sends one message to Orbit from the conversation and returns the conversation. */
export async function askOrbit(page: Page, message: string): Promise<Locator> {
  await handleSmokePrompts(page)
  // WHY: the first steps hold an item with the same name as the button of Orbit, and the item only comes to the front. https://playwright.dev/docs/api/class-locator#locator-and
  await localizedRole(page, 'button', en.shell.astraButton.open, ptBR.shell.astraButton.open)
    .and(page.locator('button:not([role="listitem"] *, li *)')).filter({ visible: true }).first().click()
  const conversation = localizedRole(page, 'dialog', en.chat.title, ptBR.chat.title)
  await conversation.locator('[data-composer-input]').fill(message)
  await localizedRole(conversation, 'button', en.shell.composer.send, ptBR.shell.composer.send).click()
  return conversation
}

/** The button of a preview card that saves a change of one habit. A change list counts its habits in the name. */
export function updateHabitButton(conversation: Locator): Locator {
  return localizedRole(conversation, 'button', /^Update (1 )?habit$/, /^(Atualizar|Alterar 1) hábito$/)
}
