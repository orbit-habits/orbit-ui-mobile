import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { desktopAuthPage } from '@/lib/desktop-auth-page'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const cases = [320, 360, 384, 412, 1280].flatMap(width =>
  (['en', 'pt-BR'] as const).flatMap(locale =>
    (['light', 'dark'] as const).flatMap(mode => [false, true].map(failed => ({ width, locale, mode, failed }))),
  ),
)

describe('desktop completion page geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(['light', 'dark'] as const)('follows system %s before standalone completion content paints', async mode => {
    const result = await desktopAuthPage(new URL('org.useorbit.desktop://auth/callback?error=authentication_failed'), 'en', null)
    const page = await browser.newPage({ colorScheme: mode })
    try {
      await page.setContent(await new Response(result.body).text())
      const theme = await page.evaluate(() => ({
        lightSystem: window.matchMedia('(prefers-color-scheme: light)').matches,
        mode: document.documentElement.style.colorScheme,
        canvas: getComputedStyle(document.body).backgroundColor,
        meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
      }))
      expect(theme.lightSystem).toBe(mode === 'light')
      expect(theme.mode).toBe(mode)
      expect(theme.canvas).toBe(mode === 'light' ? 'rgb(250, 250, 250)' : 'rgb(9, 9, 11)')
      expect(theme.meta).toBe(mode === 'light' ? '#FAFAFA' : '#09090B')
    } finally { await page.close() }
  })

  it.each([false, true])('opens the rendered action automatically after load, failure %s', async failed => {
    const result = await desktopAuthPage(new URL(`org.useorbit.desktop://auth/callback?state=${'a'.repeat(64)}&${failed ? 'error=authentication_failed' : `code=${'c'.repeat(64)}`}`), 'en', 'dark', 'proxy-nonce')
    const document = new DOMParser().parseFromString(await new Response(result.body).text(), 'text/html')
    const interceptedDestination = `https://native.invalid/${failed ? 'failure' : 'success'}`
    document.querySelector('a')!.href = interceptedDestination
    const page = await browser.newPage()
    try {
      await page.route('**/*', route => route.fulfill({ status: 200, body: '' }))
      const navigation = page.waitForRequest(interceptedDestination)
      await page.setContent(document.documentElement.outerHTML, { waitUntil: 'domcontentloaded' })
      expect((await navigation).url()).toBe(interceptedDestination)
    } finally { await page.close() }
  })
})
