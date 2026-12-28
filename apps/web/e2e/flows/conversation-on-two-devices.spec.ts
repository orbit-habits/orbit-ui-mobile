import en from '@orbit/shared/i18n/en.json'
import type { Browser, Page } from '@playwright/test'
import { expect, test } from './support'

const viewport = { width: 1280, height: 800 }
test.use({ viewport })

async function secondDevice(browser: Browser, baseURL: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport, locale: 'en' })
  const page = await context.newPage()
  for (const [path, data] of [['auth/send-code', { email: '' }], ['auth/verify-code', { email: '', code: '424242' }]] as const) {
    const response = await page.request.post(`/api/${path}`, { data: { ...data, email: secondDevice.email, language: 'en' } })
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true)
  }
  const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
  await page.addInitScript((id) => {
    localStorage.setItem(`orbit_trial_expired_seen:${id}`, '1')
    localStorage.setItem(`orbit_tour_sections:v1:${id}`, JSON.stringify({ habits: true, goals: true, chat: true, calendar: true, profile: true }))
  }, userId)
  return page
}
secondDevice.email = ''

async function openConversation(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: en.shell.conversationEntry.open, exact: true }).filter({ visible: true }).first().click()
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  await expect(conversation.locator('[data-composer-input]')).toBeVisible()
  return conversation
}

const said = (conversation: ReturnType<Page['getByRole']>) => conversation.locator('[data-bubble-role="user"]')
const answers = (conversation: ReturnType<Page['getByRole']>) => conversation.locator('[data-bubble-role="ai"]').filter({ hasText: /\S/ })

async function write(conversation: ReturnType<Page['getByRole']>, text: string) {
  const composer = conversation.locator('[data-composer-input]')
  await composer.fill(text)
  // WHY: the composer takes Enter once the conversation finished its first read, and a press before it keeps the text. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    if (await composer.inputValue()) await composer.press('Enter')
    await expect(composer).toHaveValue('', { timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

test('a person who talks to Orbit on two devices sees every turn on both, in one conversation', async ({ page, browser }, testInfo) => {
  test.setTimeout(240_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  secondDevice.email = `web${testInfo.parallelIndex}@orbit.test`
  const other = await secondDevice(browser, String(testInfo.project.use.baseURL))
  const first = await openConversation(page)
  const second = await openConversation(other)
  await expect(said(first)).toHaveCount(0)
  await expect(said(second)).toHaveCount(0)

  await write(first, 'Alpha one')
  await expect(answers(first)).toHaveCount(1, { timeout: 90_000 })
  await expect(said(second).filter({ hasText: 'Alpha one' }), 'the turn shows on the other open device in less than 2 seconds').toHaveCount(1, { timeout: 2_000 })
  await expect(answers(second)).toHaveCount(1, { timeout: 2_000 })

  await write(second, 'Beta two')
  await expect(answers(second)).toHaveCount(2, { timeout: 90_000 })
  await expect(said(second), 'the new message stands after the turn of the other device').toHaveText(['Alpha one', 'Beta two'])
  await expect(said(first)).toHaveText(['Alpha one', 'Beta two'], { timeout: 2_000 })
  await expect(answers(first)).toHaveCount(2, { timeout: 2_000 })

  const firstAgain = await openConversation(page)
  const secondAgain = await openConversation(other)
  for (const conversation of [firstAgain, secondAgain]) {
    await expect(said(conversation), 'a new open shows both first messages: the account holds one conversation').toHaveText(['Alpha one', 'Beta two'])
    await expect(answers(conversation)).toHaveCount(2)
  }

  await firstAgain.getByRole('button', { name: en.common.options, exact: true }).click()
  await page.getByRole('menuitem', { name: en.chat.conversation.delete, exact: true }).click()
  await page.getByRole('button', { name: en.chat.conversation.delete, exact: true }).last().click()
  await expect(said(firstAgain)).toHaveCount(0)
  await expect(said(secondAgain), 'a deleted conversation becomes the empty conversation on the other device').toHaveCount(0, { timeout: 2_000 })
  await other.context().close()
})

test('a message sent on one device while the reply of the other device still streams waits for that reply, then gets its own', async ({ page, browser }, testInfo) => {
  test.setTimeout(240_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  secondDevice.email = `web${testInfo.parallelIndex}@orbit.test`
  const other = await secondDevice(browser, String(testInfo.project.use.baseURL))
  const first = await openConversation(page)
  const second = await openConversation(other)

  const firstStreams = page.waitForResponse((response) => response.url().endsWith('/api/chat/stream'))
  await write(first, 'Take your time and plan my morning')
  expect((await firstStreams).status()).toBe(200)
  await expect(answers(first), 'the reply of the first device still streams').toHaveCount(0)

  const secondStreams = other.waitForResponse((response) => response.url().endsWith('/api/chat/stream'))
  await write(second, 'Beta two')
  await secondStreams
  await expect(answers(second), 'the second device gets its answer after the reply of the first device ends').toHaveCount(2, { timeout: 90_000 })
  await expect(second.getByText(en.chat.sendError)).toHaveCount(0)
  await expect(second.locator('[data-composer-input]'), 'the sent text does not come back to the composer').toHaveValue('')
  await expect(said(second)).toHaveText(['Take your time and plan my morning', 'Beta two'])
  await expect(answers(first)).toHaveCount(2, { timeout: 10_000 })
  await expect(said(first)).toHaveText(['Take your time and plan my morning', 'Beta two'], { timeout: 2_000 })
  await other.context().close()
})
