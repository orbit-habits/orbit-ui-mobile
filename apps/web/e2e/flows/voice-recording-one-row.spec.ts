import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { getShellConversationEntry } from '../layout/shell-conversation-entry'
import type { Page } from '@playwright/test'
import { expect, test } from './support'

async function giveMicrophone(page: Page) {
  await page.addInitScript(() => {
    const voice = { gain: null as GainNode | null }
    ;(window as unknown as { __voice: typeof voice }).__voice = voice
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext()
      const tone = context.createOscillator()
      const gain = context.createGain()
      const destination = context.createMediaStreamDestination()
      gain.gain.value = 0
      tone.connect(gain).connect(destination)
      tone.start()
      await context.resume()
      voice.gain = gain
      return destination.stream
    }
  })
}

async function openHome(page: Page) {
  await expect(async () => { await page.goto('/', { waitUntil: 'domcontentloaded' }) }).toPass({ timeout: 20_000 })
}

async function openConversation(page: Page, width: number, messages: typeof en) {
  const dialog = page.getByRole('dialog', { name: 'Orbit' })
  await expect(async () => {
    if (!(await dialog.isVisible())) await getShellConversationEntry(page, width, messages).click({ timeout: 3_000 })
    await expect(dialog).toBeVisible({ timeout: 8_000 })
  }).toPass({ timeout: 40_000 })
}

const barScales = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-voice-bar]')]
  .map((bar) => Number(/scaleY\(([\d.]+)\)/.exec(bar.style.transform)?.[1])))

async function setVoice(page: Page, gain: number) {
  await page.evaluate((value) => { (window as unknown as { __voice: { gain: GainNode } }).__voice.gain.gain.value = value }, gain)
}

async function dictate(page: Page, width: number, messages: typeof en) {
  await page.setViewportSize({ width, height: 640 })
  await openHome(page)
  await openConversation(page, width, messages)
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  const field = conversation.locator('[data-composer-input-row]')
  const fieldHeight = async () => (await field.boundingBox())!.height
  await expect(field).toBeVisible()

  await conversation.getByRole('button', { name: messages.shell.composer.voice.start, exact: true }).click()
  const voiceRow = conversation.locator('[data-composer-voice-row]')
  await expect(voiceRow).toBeVisible()
  await expect(conversation.locator('[data-composer-waveform]')).toBeVisible()
  await expect(conversation.locator('[data-composer-input]')).toHaveCount(0)
  const stop = conversation.getByRole('button', { name: messages.shell.composer.voice.stop, exact: true })
  await expect(stop).toBeVisible()
  await expect(conversation.getByText(/^\d\d:\d\d$/)).toBeVisible()

  const geometry = async () => {
    const [fieldBox, rowBox, stopBox] = await Promise.all([field.boundingBox(), voiceRow.boundingBox(), stop.boundingBox()])
    return { fieldBox: fieldBox!, rowBox: rowBox!, stopBox: stopBox! }
  }
  await expect.poll(fieldHeight, { timeout: 5_000 }).toBeLessThanOrEqual(64)
  const recording = await geometry()
  expect(recording.fieldBox.height).toBeGreaterThanOrEqual(56)
  expect(recording.rowBox.y + recording.rowBox.height).toBeLessThanOrEqual(recording.fieldBox.y + recording.fieldBox.height)
  expect(recording.stopBox.y).toBeGreaterThanOrEqual(recording.fieldBox.y)
  expect(recording.rowBox.x + recording.rowBox.width).toBeLessThanOrEqual(recording.stopBox.x)
  const wordsAbove = await page.evaluate((top) => [...document.querySelectorAll<HTMLElement>('p,span,div')]
    .filter((node) => node.children.length === 0 && /Listening|Ouvindo|Transcribing|Transcrevendo/.test(node.textContent) && node.getBoundingClientRect().height > 1 && !node.className.includes('sr-only'))
    .filter((node) => node.getBoundingClientRect().bottom <= top).length, recording.fieldBox.y)
  expect(wordsAbove).toBe(0)

  await setVoice(page, 0)
  await expect.poll(async () => Math.max(...(await barScales(page))), { timeout: 5_000 }).toBeLessThan(0.3)
  await setVoice(page, 0.5)
  await expect.poll(async () => Math.max(...(await barScales(page))), { timeout: 10_000 }).toBeGreaterThan(0.6)

  await stop.click()
  await expect(conversation.locator('[data-composer-voice-word]')).toHaveText(messages.shell.composer.voice.transcribing)
  await expect.poll(fieldHeight, { timeout: 5_000 }).toBeLessThanOrEqual(64)
  expect((await geometry()).fieldBox.height).toBeGreaterThanOrEqual(56)
  await expect(conversation.locator('[data-composer-voice-row]')).toHaveCount(0, { timeout: 60_000 })
}

test('a person dictates on one row at 320 and 412, in English and Brazilian Portuguese, with and without reduced motion', async ({ page }) => {
  test.setTimeout(240_000)
  await giveMicrophone(page)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/ai-summary', { data: { enabled: false } })).ok()).toBe(true)
  await page.route('**/api/chat/transcribe', async (route) => { await new Promise((resolve) => setTimeout(resolve, 4_000)); await route.continue() })

  for (const [language, messages] of [['en', en], ['pt-BR', ptBR]] as const) {
    expect((await page.request.put('/api/profile/language', { data: { language } })).ok()).toBe(true)
    for (const width of [320, 412]) await dictate(page, width, messages)
  }

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openHome(page)
  await openConversation(page, 360, ptBR)
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  await conversation.getByRole('button', { name: ptBR.shell.composer.voice.start, exact: true }).click()
  await expect(conversation.locator('[data-composer-waveform]')).toBeVisible()
  await setVoice(page, 0.5)
  await expect.poll(async () => Math.max(...(await barScales(page))), { timeout: 10_000 }).toBeGreaterThan(0.6)
  const durations = await conversation.locator('[data-voice-bar]').evaluateAll((nodes) => nodes.map((node) => parseFloat(getComputedStyle(node).transitionDuration)))
  expect(Math.max(...durations)).toBeLessThan(0.001)
})
