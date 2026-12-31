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
  await expect(conversation.locator('[data-composer-input-row]')).toBeVisible()

  await conversation.getByRole('button', { name: messages.shell.composer.voice.start, exact: true }).click()
  const voice = conversation.locator('[data-conversation-voice]')
  await expect(voice).toBeVisible()
  await expect(conversation.getByRole('heading', { level: 1 })).toHaveAccessibleName(messages.chat.title)
  const title = voice.getByRole('heading', { level: 2, name: messages.shell.composer.voice.recording, exact: true })
  await expect(title).toBeVisible()
  await expect(voice.locator('[data-composer-waveform]')).toBeVisible()
  await expect(conversation.locator('[data-composer-input]')).toHaveCount(0)
  await expect(conversation.locator('[data-composer-input-row]')).toHaveCount(0)
  const stop = conversation.getByRole('button', { name: messages.shell.composer.voice.stop, exact: true })
  await expect(stop).toBeVisible()
  await expect(stop).toBeEnabled()

  const inside = async (heading = title) => {
    const [titleBox, waveBox, stopBox] = await Promise.all([heading.boundingBox(), voice.locator('[data-composer-waveform]').boundingBox(), stop.boundingBox()])
    return { titleBox: titleBox!, waveBox: waveBox!, stopBox: stopBox! }
  }
  const recording = await inside()
  for (const box of [recording.titleBox, recording.waveBox, recording.stopBox]) {
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(640)
  }
  expect(recording.stopBox.height).toBeGreaterThanOrEqual(44)
  expect(recording.titleBox.y + recording.titleBox.height).toBeLessThanOrEqual(recording.waveBox.y)
  expect(recording.waveBox.y + recording.waveBox.height).toBeLessThanOrEqual(recording.stopBox.y)
  expect(await conversation.getByText(messages.shell.composer.voice.recording, { exact: true }).evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 1 && !node.closest('[aria-live]')).length)).toBe(1)

  await setVoice(page, 0)
  await expect.poll(async () => Math.max(...(await barScales(page))), { timeout: 5_000 }).toBeLessThan(0.3)
  await setVoice(page, 0.5)
  await expect.poll(async () => Math.max(...(await barScales(page))), { timeout: 10_000 }).toBeGreaterThan(0.6)

  await stop.click()
  const waiting = voice.getByRole('heading', { level: 2, name: messages.shell.composer.voice.transcribing, exact: true })
  await expect(waiting).toBeVisible()
  await expect(stop).toBeDisabled()
  const transcribing = await inside(waiting)
  expect(transcribing.stopBox.x + transcribing.stopBox.width).toBeLessThanOrEqual(width)
  expect(transcribing.stopBox.y + transcribing.stopBox.height).toBeLessThanOrEqual(640)
  await expect(voice).toHaveCount(0, { timeout: 60_000 })
  await expect(conversation.locator('[data-composer-input]')).toBeVisible()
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
  await expect(conversation.locator('[data-conversation-voice] [data-composer-waveform]')).toBeVisible()
  await setVoice(page, 0.5)
  await expect.poll(async () => Math.max(...(await barScales(page))), { timeout: 10_000 }).toBeGreaterThan(0.6)
  const durations = await conversation.locator('[data-voice-bar]').evaluateAll((nodes) => nodes.map((node) => parseFloat(getComputedStyle(node).transitionDuration)))
  expect(Math.max(...durations)).toBeLessThan(0.001)
})
