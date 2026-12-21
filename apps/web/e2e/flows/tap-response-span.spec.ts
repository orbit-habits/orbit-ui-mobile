import { buildSync } from 'esbuild'
import { resolve } from 'node:path'
import { expect, test } from './support'

interface RecordedSpan {
  name: string
  op: string
  attributes: Record<string, string | number | boolean>
  durationMs: number
}

const SPAN_SINK_SOURCE = `
  import { observeTapResponse } from ${JSON.stringify(resolve(process.cwd(), '../../packages/shared/src/utils/tap-response.ts'))}
  window.__tapSpans = []
  window.__spinMs = 0
  document.addEventListener('click', () => { const end = performance.now() + window.__spinMs; while (performance.now() < end); })
  observeTapResponse({
    createObserver: (callback) => new PerformanceObserver((list) => callback(list)),
    startSpan: (options) => ({ end: (endTime) => window.__tapSpans.push({ name: options.name, op: options.op, attributes: options.attributes, durationMs: Math.round((endTime - options.startTime) * 1000) }) }),
    timeOrigin: performance.timeOrigin,
    platform: 'web',
  })
`

test('the first tap of an app start and each tap above 200 ms become one ui.tap.response span with no page text', async ({ page }) => {
  const observer = buildSync({ stdin: { contents: SPAN_SINK_SOURCE, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser' })
  await page.goto('/')
  await expect(page.getByRole('heading').first()).toBeVisible()
  await page.addScriptTag({ content: observer.outputFiles[0]?.text ?? '' })

  const spans = () => page.evaluate(() => (window as unknown as { __tapSpans: RecordedSpan[] }).__tapSpans)
  const tap = async (spinMs: number) => {
    await page.evaluate((ms) => { (window as unknown as { __spinMs: number }).__spinMs = ms }, spinMs)
    await page.locator('body').click({ position: { x: 4, y: 4 } })
    await page.waitForTimeout(400)
  }

  await page.waitForLoadState('networkidle')
  await tap(40)
  const [first = null, ...rest] = await spans()
  expect(first).not.toBeNull()
  expect(first).toMatchObject({ name: 'ui.tap.response', op: 'ui.interaction', attributes: { 'ui.tap.first': true, 'ui.platform': 'web' } })
  expect(first?.attributes['ui.tap.slow']).toBe((first?.durationMs ?? 0) > 200)
  expect(rest).toHaveLength(0)

  for (let count = 0; count < 3; count += 1) await tap(0)
  const afterFast = await spans()
  expect(afterFast.slice(1).every((span) => span.durationMs > 200 && span.attributes['ui.tap.slow'] === true)).toBe(true)
  expect(afterFast.slice(1).every((span) => span.attributes['ui.tap.first'] === false)).toBe(true)

  await tap(600)
  const afterSlow = await spans()
  expect(afterSlow).toHaveLength(afterFast.length + 1)
  const slow = afterSlow.at(-1) as RecordedSpan
  expect(slow.attributes).toMatchObject({ 'ui.tap.first': false, 'ui.tap.slow': true })
  expect(slow.durationMs).toBeGreaterThanOrEqual(550)
  expect(Object.keys(slow.attributes).sort((a, b) => a.localeCompare(b))).toEqual(['ui.platform', 'ui.tap.duration_ms', 'ui.tap.event', 'ui.tap.first', 'ui.tap.slow'])
})
