import type { Locator, Page, Route } from '@playwright/test'
import { WORDS, expect, test } from './support'
import { openSignIn } from '../support/sign-in-entry'

// WHY: the texts are written out, so the flow fails on a build that shows the old words: https://github.com/orbit-habits/orbit-tickets/issues/3145
const SAYS = {
  en: {
    offline: 'No connection. Reconnect to the internet and try again.',
    rateLimited: 'Too many requests. Wait a few minutes, then try again.',
    sendFailed: 'The code was not sent. Try again.',
    notSaved: 'Change not saved. Try again.',
    notDuplicated: 'The habit was not duplicated. Try again.',
    micBlocked: 'The microphone is blocked. Allow it in your browser settings.',
  },
  'pt-BR': {
    offline: 'Sem conexão. Reconecte-se à internet e tente de novo.',
    rateLimited: 'Foram muitos pedidos. Espere alguns minutos e tente de novo.',
    sendFailed: 'O código não foi enviado. Tente de novo.',
    notSaved: 'Alteração não salva. Tente de novo.',
    notDuplicated: 'O hábito não foi duplicado. Tente de novo.',
    micBlocked: 'O microfone está bloqueado. Libere o acesso nas configurações do navegador.',
  },
} as const

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function expectWhole(message: Locator) {
  await expect(message).toBeVisible()
  const box = await message.evaluate((node) => {
    const style = getComputedStyle(node)
    return { cut: node.scrollWidth > node.clientWidth + 1, ellipsis: style.textOverflow === 'ellipsis' && style.overflow !== 'visible', right: node.getBoundingClientRect().right }
  })
  expect(box.cut, 'the message is cut').toBe(false)
  expect(box.ellipsis, 'the message ends in an ellipsis').toBe(false)
  expect(box.right, 'the message leaves the window').toBeLessThanOrEqual(WIDTH + 1)
}
const WIDTH = 360

async function refuseServerActions(page: Page, path: string) {
  const handler = (route: Route) => route.request().method() === 'POST' && route.request().headers()['next-action']
    ? route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
    : route.fallback()
  await page.route(`**${path}`, handler)
  return () => page.unroute(`**${path}`, handler)
}

for (const language of ['en', 'pt-BR'] as const) {
  const words = WORDS[language]
  const says = SAYS[language]

  test.describe(`a failed action says what went wrong and what to do (${language})`, () => {
    test.use({ language })

    test.describe('signed out', () => {
      test.use({ person: 'signed-out' })

      test('the email step tells a full limit, a lost connection and a server failure apart', async ({ page }) => {
        const answers: [string, (route: Route) => Promise<void>, string][] = [
          ['429', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Too many requests', errorCode: 'RATE_LIMITED' }) }), says.rateLimited],
          ['lost connection', (route) => route.abort('internetdisconnected'), says.offline],
          ['500', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Internal Server Error' }) }), says.sendFailed],
        ]
        await openSignIn(page)
        const seen = new Set<string>()
        for (const [name, answer, sentence] of answers) {
          await page.route('**/api/auth/send-code', answer)
          await page.locator('input[name="email"]').fill(`someone-${name.replace(/\s/g, '-')}@example.com`)
          await page.getByRole('button', { name: words.auth.sendCode, exact: true }).click()
          const message = page.getByText(sentence, { exact: true })
          await expectWhole(message)
          seen.add(sentence)
          await page.unroute('**/api/auth/send-code', answer)
        }
        expect(seen.size).toBe(3)
      })
    })

    test('the name screen with no connection says so at once and keeps the name', async ({ page, context }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/profile/account')
      await page.getByRole('button', { name: new RegExp(escaped(words.profile.editName.title)) }).click()
      const field = page.getByRole('textbox', { name: words.profile.editName.label })
      await field.fill('Ana Clara')
      await context.setOffline(true)
      await page.getByRole('button', { name: words.common.save, exact: true }).click()
      const message = page.getByText(says.offline, { exact: true })
      await expect(message).toBeVisible({ timeout: 1000 })
      await expectWhole(message)
      await expect(field).toHaveValue('Ana Clara')
      await expect(page.getByRole('button', { name: words.common.save, exact: true })).toBeEnabled()
      await context.setOffline(false)
    })

    test('a refused theme goes back with a message, and with no connection the theme stays and says why', async ({ page, context }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/profile/preferences')
      const change = (value: string) => page.getByRole('button', { name: words.profile.sentence.change.replace('{value}', value), exact: true })
      const theme = change(words.profile.sentence.dark).or(change(words.profile.sentence.light))
      await expect(theme).toBeVisible()
      const before = await theme.getAttribute('aria-label')

      const allow = await refuseServerActions(page, '/profile/preferences')
      await theme.click()
      const notSaved = page.getByText(says.notSaved, { exact: true })
      await expectWhole(notSaved)
      await expect(theme).toHaveAttribute('aria-label', before!)
      await allow()

      await context.setOffline(true)
      await theme.click()
      const offline = page.getByText(says.offline, { exact: true })
      await expect(offline).toBeVisible({ timeout: 1000 })
      await expectWhole(offline)
      await expect(theme).toHaveAttribute('aria-label', before!)
      await context.setOffline(false)
    })

    test('a copy of a habit that fails says that the habit was not duplicated', async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const created = await page.request.post('/api/habits', { data: { title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 } })
      const { id } = await created.json() as { id: string }
      await page.route(`**/api/habits/${id}/duplicate`, (route) => route.fulfill({ status: 400, contentType: 'application/json', body: '{}' }))
      await page.goto(`/habits/${id}`)
      await page.getByRole('button', { name: words.habits.actions.more, exact: true }).click()
      await page.getByRole('menuitem', { name: words.habits.actions.duplicate, exact: true }).click()
      await page.getByRole('dialog', { name: words.habits.duplicateConfirmTitle }).getByRole('button', { name: words.habits.duplicateConfirm, exact: true }).click()
      await expectWhole(page.getByText(says.notDuplicated, { exact: true }))
    })

    test('a blocked microphone in the conversation names the browser settings', async ({ page }) => {
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError') }
      })
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/')
      await page.getByRole('button', { name: words.shell.conversationEntry.open, exact: true }).filter({ visible: true }).first().click()
      const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })
      await expect(conversation).toBeVisible()
      await conversation.getByRole('button', { name: words.shell.composer.voice.start, exact: true }).click()
      await expectWhole(conversation.getByText(says.micBlocked, { exact: true }))
    })
  })
}
