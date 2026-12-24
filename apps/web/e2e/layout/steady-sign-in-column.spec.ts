import { expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { test } from './layout-test'
import { bundleSignInFixture } from './sign-in-fixture-bundle'

type CheckState = 'none' | 'loading' | 'challenge'
interface LayoutChallenge {
  frame: HTMLIFrameElement
  options: { callback: (token: string) => void; 'before-interactive-callback': () => void; 'after-interactive-callback': () => void }
}

// WHY: Cloudflare sizes the flexible widget at 65px height, and the slot takes that height only while the challenge shows https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
const CHALLENGE_HEIGHT = 65
const FAKE_TURNSTILE = `
  window.turnstile = {
    render(container, options) {
      const frame = document.createElement('iframe');
      frame.title = 'Layout challenge';
      frame.style.cssText = 'display:block;width:100%;height:0;border:0';
      container.appendChild(frame);
      window.layoutChallenge = { frame, options };
      return 'layout-widget';
    },
    reset() {},
    remove() {}
  };
`

let stylesheet: string
let fixtureScript: string

test.use({ storageState: { cookies: [], origins: [] } })
test.beforeAll(async () => {
  const source = resolve('app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  fixtureScript = await bundleSignInFixture('e2e/layout/steady-sign-in-column-fixture.tsx', { steadyFlow: true })
})

async function showCheck(page: Page, check: CheckState, height: number) {
  await page.evaluate(({ check: state, height: frameHeight }) => {
    const { frame, options } = (window as Window & { layoutChallenge?: LayoutChallenge }).layoutChallenge!
    frame.style.height = `${frameHeight}px`
    if (state === 'none') options.callback('layout-token')
    else if (state === 'challenge') options['before-interactive-callback']()
    else options['after-interactive-callback']()
  }, { check, height })
}

async function readSignIn(page: Page) {
  return page.evaluate(() => {
    const { frame } = (window as Window & { layoutChallenge?: LayoutChallenge }).layoutChallenge!
    const check = frame.closest('form > *')!
    const title = document.querySelector('h1')!
    const page = document.querySelector('[data-login]')!.getBoundingClientRect()
    const column = (title.closest('.k-speech') ?? title.closest('.k-mid') ?? title.parentElement!).getBoundingClientRect()
    const screen = title.closest('[data-screen]')!
    const bottoms = [...screen.querySelectorAll('*')].filter((element) => !element.closest('.k-sky, header, canvas, svg') && element.getBoundingClientRect().height > 0).map((element) => element.getBoundingClientRect().bottom)
    return {
      gapAbove: title.getBoundingClientRect().top - page.top,
      gapBelow: page.bottom - Math.max(...bottoms),
      columnAbove: column.top - page.top,
      columnBelow: page.bottom - column.bottom,
      checkSpace: getComputedStyle(check).position === 'absolute' ? 0 : check.getBoundingClientRect().height,
    }
  })
}

async function nextFrames(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
}

for (const viewport of [{ width: 375, height: 667 }, { width: 1440, height: 900 }]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    for (const step of ['email', 'code'] as const) {
      test.describe(`${locale} ${step} sign-in column at ${viewport.width} by ${viewport.height}`, () => {
        test.use({ viewport })
        test('keeps the column centred while the check changes state, and gives the check space only for the challenge', async ({ page }) => {
          // WHY: a setContent page has an opaque origin, where document.cookie throws. https://html.spec.whatwg.org/multipage/dom.html#dom-document-cookie
          const fixtureUrl = 'http://orbit-layout.test/steady-sign-in-column-fixture'
          await page.route(fixtureUrl, route => route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><html lang="${locale}" data-auth-step="${step}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${stylesheet}</style></head><body><div id="steady-sign-in-column-fixture"></div></body></html>`,
          }))
          await page.goto(fixtureUrl)
          await page.addScriptTag({ content: FAKE_TURNSTILE })
          await page.addScriptTag({ content: fixtureScript })
          await expect.poll(() => page.evaluate(() => 'layoutChallenge' in window)).toBe(true)

          await showCheck(page, 'none', 0)
          await expect.poll(async () => (await readSignIn(page)).checkSpace, `${locale} ${step} passed check takes no height`).toBe(0)
          await nextFrames(page)
          const resting = await readSignIn(page)
          expect(resting.gapAbove, `${locale} ${step} column starts inside the page`).toBeGreaterThanOrEqual(0)
          if (viewport.width >= 1024) expect(Math.abs(resting.columnAbove - resting.columnBelow), `${locale} ${step} column is centred with a passed check`).toBeLessThanOrEqual(1.5)

          for (const [check, height] of [['loading', 0], ['challenge', CHALLENGE_HEIGHT], ['loading', 0], ['none', 0]] as const) {
            await showCheck(page, check, height)
            await expect.poll(async () => (await readSignIn(page)).checkSpace, `${locale} ${step} ${check} check slot height`).toBe(check === 'challenge' ? CHALLENGE_HEIGHT : 0)
            await nextFrames(page)
            const shown = await readSignIn(page)
            expect(shown.gapAbove, `${locale} ${step} column starts inside the page with the ${check} check`).toBeGreaterThanOrEqual(0)
            if (viewport.width >= 1024) expect(Math.abs(shown.columnAbove - shown.columnBelow), `${locale} ${step} column is centred with the ${check} check`).toBeLessThanOrEqual(1.5)
          }
        })
      })
    }
  }
}
