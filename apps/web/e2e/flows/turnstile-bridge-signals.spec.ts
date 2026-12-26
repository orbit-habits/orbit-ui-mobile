import type { Frame, Page } from '@playwright/test'
import { expect, test } from './support'

// WHY: Cloudflare's public test site keys https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const ALWAYS_INTERACTIVE_KEY = '3x00000000000000000000FF'
const ALWAYS_PASS_KEY = '1x00000000000000000000AA'

test.use({ person: 'signed-out' })

async function openBridge(page: Page, siteKey: string): Promise<string[]> {
  const posted: string[] = []
  await page.exposeFunction('keepBridgeMessage', (message: string) => posted.push(message))
  await page.addInitScript(() => {
    ;(window as unknown as { ReactNativeWebView: unknown }).ReactNativeWebView = {
      postMessage: (message: string) => (window as unknown as { keepBridgeMessage: (m: string) => void }).keepBridgeMessage(message),
    }
  })
  await page.goto(`/turnstile-bridge?siteKey=${siteKey}&theme=dark&language=en`)
  return posted
}

const isChallenge = (frame: Frame) => URL.canParse(frame.url()) && new URL(frame.url()).hostname === 'challenges.cloudflare.com'

async function cloudflareFrame(page: Page): Promise<{ frame: Frame; widgetId: string }> {
  await expect.poll(() => page.frames().some(isChallenge), { timeout: 20_000 }).toBe(true)
  const frame = page.frames().find(isChallenge)!
  const widgetId = frame.url().match(/\/rch\/([a-z0-9]+)\//)?.[1]
  expect(widgetId, `widget id in ${frame.url()}`).toBeTruthy()
  return { frame, widgetId: widgetId! }
}

async function sendFromChallengeFrame(frame: Frame, widgetId: string, message: Record<string, string>) {
  await frame.evaluate(
    ([id, extra]) => parent.postMessage({ source: 'cloudflare-challenge', widgetId: id, ...(extra as object) }, new URL(document.referrer).origin),
    [widgetId, message] as const,
  )
}

const messages = (posted: string[]) => posted.map((message) => JSON.parse(message) as Record<string, unknown>)

test('a browser that Cloudflare marks unsupported ends the human check at once with kind unsupported', async ({ page }) => {
  const posted = await openBridge(page, ALWAYS_INTERACTIVE_KEY)
  const { frame, widgetId } = await cloudflareFrame(page)
  await expect.poll(() => messages(posted).some((message) => message.state === 'interactive')).toBe(true)

  const startedAt = Date.now()
  await sendFromChallengeFrame(frame, widgetId, { event: 'reject', reason: 'unsupported_browser' })

  await expect.poll(() => messages(posted).some((message) => message.state === 'failed'), { timeout: 5_000 }).toBe(true)
  expect(Date.now() - startedAt, 'no wait of the 60 s run deadline').toBeLessThan(5_000)
  const failures = messages(posted).filter((message) => 'failure' in message)
  expect(failures).toEqual([{ failure: { kind: 'unsupported' } }])
})

test('an interactive challenge that times out is reported as a timeout and leaves the check running', async ({ page }) => {
  const posted = await openBridge(page, ALWAYS_INTERACTIVE_KEY)
  const { frame, widgetId } = await cloudflareFrame(page)
  await expect.poll(() => messages(posted).some((message) => message.state === 'interactive')).toBe(true)

  await sendFromChallengeFrame(frame, widgetId, { event: 'interactiveTimeout' })

  await expect.poll(() => messages(posted).some((message) => message.timeout === true), { timeout: 5_000 }).toBe(true)
  await page.waitForTimeout(1_500)
  expect(messages(posted).filter((message) => 'failure' in message || message.state === 'failed')).toEqual([])
})

test('a check that Cloudflare passes still ends solved with a token', async ({ page }) => {
  const posted = await openBridge(page, ALWAYS_PASS_KEY)
  await expect.poll(() => messages(posted).some((message) => message.state === 'solved'), { timeout: 20_000 }).toBe(true)
  expect(messages(posted).some((message) => typeof message.token === 'string' && message.token.length > 0)).toBe(true)
  expect(messages(posted).filter((message) => 'failure' in message)).toEqual([])
})

test('a check that goes on after the person left the login in the iPhone app throws nothing', async ({ page }) => {
  const thrown: string[] = []
  page.on('pageerror', (error) => thrown.push(error.message))
  const posted = await openBridge(page, ALWAYS_INTERACTIVE_KEY)
  const { frame, widgetId } = await cloudflareFrame(page)
  await expect.poll(() => messages(posted).some((message) => message.state === 'interactive')).toBe(true)

  await page.evaluate(() => {
    const app = window as unknown as { ReactNativeWebView: { postMessage: (message: string) => void }; webkit?: { messageHandlers: Record<string, { postMessage: (m: string) => void }> }; lateMessages: number }
    app.lateMessages = 0
    // WHY: the wrapper that the iPhone app writes in the page, after the app took its handler away https://github.com/react-native-webview/react-native-webview/blob/v14.0.1/apple/RNCWebViewImpl.m#L1796
    app.ReactNativeWebView.postMessage = (message) => {
      app.lateMessages += 1
      app.webkit!.messageHandlers.ReactNativeWebView!.postMessage(message)
    }
  })
  await sendFromChallengeFrame(frame, widgetId, { event: 'reject', reason: 'unsupported_browser' })

  await expect.poll(() => page.evaluate(() => (window as unknown as { lateMessages: number }).lateMessages), { message: 'the failure, the state and the token', timeout: 5_000 }).toBe(3)
  expect(thrown).toEqual([])
})
