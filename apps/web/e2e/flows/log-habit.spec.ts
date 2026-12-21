import type { Page } from '@playwright/test'
import { expect, test } from './support'

type FirstDonePaint = { first: string; full: string }

type TapSpan = { transaction: string; start_timestamp: number; timestamp: number; contexts: { trace: { data: Record<string, unknown> } } }

function tapSpansOf(page: Page) {
  const sent: { envelope: string; span: TapSpan }[] = []
  page.on('response', (response) => {
    const envelope = response.request().postData() ?? ''
    if (new URL(response.url()).pathname !== '/monitoring' || !response.ok()) return
    for (const line of envelope.split('\n')) {
      if (line.includes('"transaction":"ui.tap.response"') && line.includes('"spans"')) sent.push({ envelope, span: JSON.parse(line) as TapSpan })
    }
  })
  return sent
}

test('a person logs a habit, the check is full on the first frame that shows it done, and Sentry gets the time of the tap', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  const spans = tapSpansOf(page)
  const opened = Date.now()
  await page.goto('/')

  const button = page.getByRole('button', { name: 'Not done, Log Habit: Read ten pages' })
  const watch = await button.locator('[data-habit-check]').evaluateHandle((check) => ({
    paint: new Promise<FirstDonePaint>((resolve) => {
      const observer = new MutationObserver(() => {
        if (check.getAttribute('data-status') !== 'done') return
        observer.disconnect()
        const full = document.createElement('span')
        full.style.background = 'var(--fg-1)'
        check.append(full)
        resolve({ first: getComputedStyle(check).backgroundColor, full: getComputedStyle(full).backgroundColor })
        full.remove()
      })
      observer.observe(check, { attributes: true, attributeFilter: ['data-status'] })
    }),
  }))
  // WHY: the web write is a Server Action, which posts to the page itself https://nextjs.org/docs/app/getting-started/mutating-data
  const logged = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && 'next-action' in request.headers() && (request.postData() ?? '').includes(id)
  })
  await button.click()

  const { first, full } = await watch.evaluate(({ paint }) => paint)
  expect(first).toBe(full)
  expect((await logged).ok()).toBe(true)

  const blockedMs = 400
  const durationOf = ({ span }: (typeof spans)[number]) => Number(span.contexts.trace.data['tap.duration_ms'])
  await page.evaluate((ms) => {
    document.addEventListener('click', () => {
      const end = performance.now() + ms
      while (performance.now() < end);
    })
  }, blockedMs)
  for (const slowTaps of [1, 2]) {
    await page.getByRole('radio', { name: 'All', exact: true }).click()
    await expect.poll(() => spans.filter((sent) => durationOf(sent) >= blockedMs).length).toBeGreaterThanOrEqual(slowTaps)
  }
  expect(spans.filter(({ span }) => span.contexts.trace.data['tap.first'])).toHaveLength(1)
  for (const sent of spans) {
    const { 'tap.first': isFirst, 'tap.slow': isSlow } = sent.span.contexts.trace.data
    expect(isSlow).toBe(durationOf(sent) > 200)
    expect(isFirst || isSlow).toBe(true)
    expect(sent.span.start_timestamp * 1000).toBeGreaterThan(opened)
    expect(sent.span.timestamp * 1000).toBeLessThan(Date.now())
    expect(sent.envelope).not.toContain('Read ten pages')
  }

  await page.reload()
  await page.getByRole('radio', { name: 'All', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Done, Mark incomplete: Read ten pages' })).toBeVisible()
})
