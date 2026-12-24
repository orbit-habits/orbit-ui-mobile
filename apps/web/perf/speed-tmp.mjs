import lighthouse from 'lighthouse'
import { launch } from 'chrome-launcher'
import { connect } from 'puppeteer-core'
import { writeFileSync } from 'node:fs'
import warm from './warm-hermetic-auth.cjs'
import { config, startProductionServer } from './run-lighthouse.mjs'
const [name, runs, flags] = [process.argv[2], Number(process.argv[3] ?? 1), (process.argv[4] ?? '').split(' ').filter(Boolean)]
const { server, ready } = startProductionServer()
await ready
const chrome = await launch({ chromeFlags: ['--headless=new', ...flags], logLevel: 'error' })
const browser = await connect({ browserURL: `http://127.0.0.1:${chrome.port}` })
const url = config.urls[0]
await warm(browser, { url })
for (let i = 0; i < runs; i++) {
  const { lhr } = await lighthouse(url, { ...config.settings, port: chrome.port, output: 'json', logLevel: 'error' })
  writeFileSync(`${process.env.OUT}/${name}-${i}.json`, JSON.stringify(lhr))
  const scripts = lhr.audits['network-requests'].details.items.filter((r) => r.resourceType === 'Script')
  console.log('RESULT', name, 'tbt', Math.round(lhr.audits['total-blocking-time'].numericValue), 'script', lhr.audits['resource-summary'].details.items.find((x) => x.resourceType === 'script').transferSize, 'n', scripts.length, 'lcp', Math.round(lhr.audits['largest-contentful-paint'].numericValue))
}
await browser.disconnect(); await chrome.kill(); process.kill(-server.pid, 'SIGTERM'); process.exit(0)
