import { expect, test } from './support'
import { tapSpansOf } from './tap-spans'

test.use({ person: 'signed-out' })

for (const { name, path, address, secrets } of [
  { name: 'the sign-in link of the email', path: '/login', address: '/login?email=person%40orbit.test&code=135790', secrets: ['person%40orbit.test', 'person@orbit.test', '135790'] },
  { name: 'the Google callback', path: '/auth-callback', address: '/auth-callback?code=private-google-code&state=private-google-state', secrets: ['private-google-code', 'private-google-state'] },
  { name: 'the Notion callback', path: '/auth-callback/notion', address: '/auth-callback/notion?code=private-notion-code&state=private-notion-state', secrets: ['private-notion-code', 'private-notion-state'] },
]) {
  test(`a tap after ${name} opens sends its time to Sentry with no secret of the address`, async ({ page }) => {
    const spans = tapSpansOf(page)
    await page.addInitScript(() => {
      document.addEventListener('click', () => {
        const end = performance.now() + 50
        while (performance.now() < end);
      })
    })
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/*', async (route) => {
      const headers = route.request().headers()
      if (headers['next-action'] || headers.rsc) await held
      await route.continue()
    })
    await page.goto(address)
    await page.mouse.click(180, 320)
    await expect.poll(() => spans.length).toBeGreaterThan(0)
    release()
    for (const { envelope, span } of spans) {
      expect(new URL(span.request?.url ?? '').pathname).toBe(path)
      for (const secret of secrets) expect(envelope).not.toContain(secret)
    }
  })
}
