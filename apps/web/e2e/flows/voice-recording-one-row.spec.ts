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

for (const [language, messages] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(`in ${language}`, () => {
  test.use({ language })
  for (const width of [320, 412]) {
    test(`a person dictates on one row at ${width} in ${language}`, async ({ page }) => {
      await giveMicrophone(page)
      await page.setViewportSize({ width, height: 640 })
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.put('/api/profile/ai-summary', { data: { enabled: false } })).ok()).toBe(true)
      await page.goto('/')
      await page.waitForLoadState('networkidle')
      await expect(async () => {
        await getShellConversationEntry(page, width, messages).click({ timeout: 3_000 })
        await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeVisible({ timeout: 5_000 })
      }).toPass({ timeout: 40_000 })
      const conversation = page.getByRole('dialog', { name: 'Orbit' })
      const field = conversation.locator('[data-composer-input-row]')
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
      await expect.poll(async () => (await field.boundingBox())!.height, { timeout: 5_000 }).toBeLessThanOrEqual(64)
      const recording = await geometry()
      expect(recording.fieldBox.height).toBeGreaterThanOrEqual(56)
      expect(recording.rowBox.y + recording.rowBox.height).toBeLessThanOrEqual(recording.fieldBox.y + recording.fieldBox.height)
      expect(recording.stopBox.y).toBeGreaterThanOrEqual(recording.fieldBox.y)
      expect(recording.rowBox.x + recording.rowBox.width).toBeLessThanOrEqual(recording.stopBox.x)
      const above = await page.evaluate((top) => [...document.querySelectorAll<HTMLElement>('p,span,div')]
        .filter((node) => node.children.length === 0 && /Listening|Ouvindo|Transcribing|Transcrevendo/.test(node.textContent) && node.getBoundingClientRect().height > 1 && !node.className.includes('sr-only'))
        .filter((node) => node.getBoundingClientRect().bottom <= top).length, recording.fieldBox.y)
      expect(above).toBe(0)

      const tallest = () => page.evaluate(() => Math.max(...[...document.querySelectorAll<HTMLElement>('[data-voice-bar]')]
        .map((bar) => Number(/scaleY\(([\d.]+)\)/.exec(bar.style.transform)?.[1]))))
      const floor = await tallest()
      expect(floor).toBeLessThan(0.3)
      await page.evaluate(() => { (window as unknown as { __voice: { gain: GainNode } }).__voice.gain.gain.value = 0.5 })
      await expect.poll(tallest, { timeout: 10_000 }).toBeGreaterThan(0.6)

      await page.route('**/api/chat/transcribe', async (route) => { await new Promise((resolve) => setTimeout(resolve, 4_000)); await route.continue() })
      await stop.click()
      const word = conversation.locator('[data-composer-voice-word]')
      await expect(word).toHaveText(messages.shell.composer.voice.transcribing)
      await expect.poll(async () => (await field.boundingBox())!.height, { timeout: 5_000 }).toBeLessThanOrEqual(64)
      const transcribing = await geometry()
      expect(transcribing.fieldBox.height).toBeLessThanOrEqual(64)
      expect(transcribing.fieldBox.height).toBeGreaterThanOrEqual(56)
      await expect(conversation.locator('[data-composer-voice-row]')).toHaveCount(0, { timeout: 60_000 })
    })
  }
  })
}

test.describe('with reduced motion, in the dark', () => {
  test.use({ reducedMotion: 'reduce', colorScheme: 'dark' })
  test('the bars follow the voice with no tween', async ({ page }, testInfo) => {
    await giveMicrophone(page)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    expect((await page.request.put('/api/profile/ai-summary', { data: { enabled: false } })).ok()).toBe(true)
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await expect(async () => {
      await getShellConversationEntry(page, 360, en).click({ timeout: 3_000 })
      await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeVisible({ timeout: 5_000 })
    }).toPass({ timeout: 40_000 })
    const conversation = page.getByRole('dialog', { name: 'Orbit' })
    await conversation.getByRole('button', { name: en.shell.composer.voice.start, exact: true }).click()
    await expect(conversation.locator('[data-composer-waveform]')).toBeVisible()
    await page.evaluate(() => { (window as unknown as { __voice: { gain: GainNode } }).__voice.gain.gain.value = 0.5 })
    const bars = conversation.locator('[data-voice-bar]')
    await expect.poll(() => page.evaluate(() => Math.max(...[...document.querySelectorAll<HTMLElement>('[data-voice-bar]')]
      .map((bar) => Number(/scaleY\(([\d.]+)\)/.exec(bar.style.transform)?.[1])))), { timeout: 10_000 }).toBeGreaterThan(0.6)
    const durations = await bars.evaluateAll((nodes) => nodes.map((node) => parseFloat(getComputedStyle(node).transitionDuration)))
    expect(Math.max(...durations)).toBeLessThan(0.001)
    await page.screenshot({ path: testInfo.outputPath('recording-dark.png') })
  })
})
