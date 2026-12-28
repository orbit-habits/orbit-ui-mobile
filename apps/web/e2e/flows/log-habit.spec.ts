import { expect, test } from './support'
import { tapSpansOf } from './tap-spans'

type FirstDonePaint = { first: string; full: string }

test('a person logs a habit, the check is full on the first frame that shows it done, and Sentry gets the time of the tap', async ({ page, today }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  const spans = tapSpansOf(page)
  const opened = Date.now()
  await page.goto('/')

  const button = today.log('Read ten pages')
  const watch = await button.evaluateHandle((check) => ({
    paint: new Promise<FirstDonePaint>((resolve) => {
      const observer = new MutationObserver(() => {
        if (check.getAttribute('aria-pressed') !== 'true') return
        observer.disconnect()
        const full = document.createElement('span')
        full.style.background = 'var(--fg-1)'
        check.append(full)
        resolve({ first: getComputedStyle(check.querySelector('i')!).backgroundColor, full: getComputedStyle(full).backgroundColor })
        full.remove()
      })
      observer.observe(check, { attributes: true, attributeFilter: ['aria-pressed'] })
    }),
  }))
  // WHY: the web sends a check to its API route with a time limit, so one check with no answer holds no other, https://github.com/orbit-habits/orbit-tickets/issues/3167
  const logged = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && new URL(request.url()).pathname === `/api/habits/${id}/log`
  })
  await button.click()

  const { first, full } = await watch.evaluate(({ paint }) => paint)
  expect(first).toBe(full)
  expect((await logged).ok()).toBe(true)

  await today.seeDay()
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
  await expect(page.getByRole('heading', { name: today.words.dates.tomorrow, exact: true })).toBeVisible()
  await expect(today.unlog('Read ten pages')).toHaveCount(0)
  await page.getByRole('button', { name: today.words.habits.listOptions, exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: today.words.habits.showCompletedMenu, exact: true }).click()
  await expect(today.unlog('Read ten pages')).toBeVisible()
})
