import { expect, type Locator } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { test } from './layout-test'
import { bundleSignInFixture } from './sign-in-fixture-bundle'

let stylesheet: string
let fixtureScript: string

test.use({ storageState: { cookies: [], origins: [] } })
test.beforeAll(async () => {
  const source = resolve('app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  fixtureScript = await bundleSignInFixture('e2e/layout/sign-in-gap-fixture.tsx')
})

async function measureGap(form: Locator) {
  return form.evaluate(element => {
    const screen = element.closest('section[data-auth-step]')!
    const field = element.firstElementChild!.getBoundingClientRect()
    const button = screen.querySelector('button[type="submit"]')!.getBoundingClientRect()
    return { distance: Math.round(button.top - field.bottom), gap: Number.parseFloat(getComputedStyle(element).rowGap) }
  })
}

async function measureChallenge(challenge: Locator) {
  return challenge.evaluate(frame => {
    const form = frame.closest('form')!
    const widget = frame.closest('form > *')!
    const frameBox = frame.getBoundingClientRect()
    const field = form.firstElementChild!.getBoundingClientRect()
    const button = form.closest('section[data-auth-step]')!.querySelector('button[type="submit"]')!.getBoundingClientRect()
    return { before: frameBox.top - field.bottom, after: Math.round(button.top - widget.getBoundingClientRect().bottom), widthShortfall: field.width - frameBox.width }
  })
}

// WHY: Cloudflare sizes the flexible widget at 65px height, and the slot takes that height only while the challenge shows https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
const CHALLENGE_HEIGHT = 65
const GAP = 12

for (const width of [320, 1440]) {
  for (const locale of ['en', 'pt-BR']) {
    test.describe(`sign-in field spacing in ${locale} at ${width}px`, () => {
      test.use({ viewport: { width, height: 915 } })
      test('keeps one gap on each side of the open check slot, and one gap while the check loads and after it passes', async ({ page }) => {
        // WHY: a setContent page has an opaque origin, where document.cookie throws. https://html.spec.whatwg.org/multipage/dom.html#dom-document-cookie
        const fixtureUrl = 'http://orbit-layout.test/sign-in-gap-fixture'
        await page.route(fixtureUrl, route => route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><html lang="${locale}"><head><style>${stylesheet}</style></head><body><main id="sign-in-gap-fixture"></main></body></html>`,
        }))
        await page.goto(fixtureUrl)
        await page.addScriptTag({ content: `
          window.turnstile = {
            render(container, options) {
              const frame = document.createElement('iframe');
              frame.title = 'Layout challenge';
              frame.style.cssText = 'display:block;width:0;height:0;border:0';
              container.appendChild(frame);
              container.showChallenge = () => options['before-interactive-callback']();
              container.solveChallenge = () => options.callback('layout-token');
              return 'layout-widget';
            },
            reset() {},
            remove() {}
          };
        ` })
        await page.addScriptTag({ content: fixtureScript })
        await expect(page.locator('section[data-auth-step]')).toHaveCount(4)
        for (const section of await page.locator('section[data-auth-step]').all()) {
          const form = section.locator('form')
          const challenge = form.locator('iframe')
          await expect(challenge).toHaveCount(1)
          const rest = (await measureGap(form)).distance
          const withSlot = { distance: rest + GAP + CHALLENGE_HEIGHT, gap: GAP }
          const closed = { distance: rest, gap: GAP }
          await expect.poll(() => measureGap(form)).toEqual(closed)
          await challenge.evaluate(frame => {
            frame.style.height = '65px'
            frame.style.width = '100%'
            ;(frame.parentElement as HTMLElement & { showChallenge: () => void }).showChallenge()
          })
          await expect.poll(() => measureGap(form)).toEqual(withSlot)
          await expect.poll(() => measureChallenge(challenge)).toEqual({ before: GAP, after: rest, widthShortfall: 0 })
          await challenge.evaluate(frame => (frame.parentElement as HTMLElement & { solveChallenge: () => void }).solveChallenge())
          await expect.poll(() => measureGap(form)).toEqual(closed)
          await challenge.evaluate(frame => { frame.style.height = '65px'; frame.style.width = '100%' })
          await expect.poll(() => measureGap(form)).toEqual(closed)
        }
      })
    })
  }
}
