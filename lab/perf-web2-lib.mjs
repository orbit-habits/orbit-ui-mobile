// The lab form of perf-web2-lib.mjs: one sign-in for each account, one page with the CPU slowdown, one recorder.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { psql } from '../factory/app.mjs'
const { chromium } = createRequire(new URL('../apps/web/package.json', import.meta.url))('@playwright/test')
export const WEB = process.env.WEB
const version = process.env.VERSION
export const EMAIL = { big: `lab-big-${version}@orbit.test`, small: `lab-small-${version}@orbit.test`, fresh: `lab-new-${version}@orbit.test` }
export async function open({ who = 'big', rate = 4, small = false } = {}) {
  psql('DELETE FROM "DistributedRateLimitBuckets"', 'orbit_factory_0')
  const browser = await chromium.launch()
  const file = join(process.env.RUNNER_TEMP, `sign-in-${version}-${who}.json`)
  const options = { viewport: small ? { width: 390, height: 844 } : { width: 1336, height: 746 }, hasTouch: small, isMobile: small, locale: 'pt-BR', colorScheme: 'light' }
  if (!existsSync(file)) {
    const c = await browser.newContext(options)
    for (const [path, data] of [['send-code', { email: EMAIL[who], language: 'pt-BR' }], ['verify-code', { email: EMAIL[who], code: '424242', language: 'pt-BR' }]]) {
      const r = await c.request.post(WEB + '/api/auth/' + path, { data })
      if (!r.ok()) throw new Error(path + ': ' + r.status())
    }
    await c.storageState({ path: file }); await c.close()
  }
  const context = await browser.newContext({ ...options, storageState: file })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  await page.addInitScript(() => {
    window.__commits = 0
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), inject: () => 1, onCommitFiberRoot() { window.__commits += 1 }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {} }
  })
  return { browser, context, page, cdp, rate, close: async () => { await context.storageState({ path: file }).catch(() => null); await browser.close() } }
}
