import { expect, test } from './support'

type FirstDonePaint = { first: string; full: string }

test('a person logs a habit and the check is full on the first frame that shows it done', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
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
  await page.reload()
  await page.getByRole('radio', { name: 'All', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Done, Mark incomplete: Read ten pages' })).toBeVisible()
})
