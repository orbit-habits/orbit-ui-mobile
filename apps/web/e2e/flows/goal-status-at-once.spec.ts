import type { Page, Route } from '@playwright/test'
import { expect, test, WORDS } from './support'

const words = WORDS.en

async function holdWritesOnTheirWayToTheApi(page: Page, path: RegExp) {
  const held: Route[] = []
  await page.route(path, async (route) => {
    if (route.request().method() === 'PUT') held.push(route)
    else await route.continue()
  })
  return {
    async next() {
      await expect.poll(() => held.length).toBeGreaterThan(0)
      return held.shift()!
    },
  }
}

async function openGoal(page: Page, title: string) {
  await page.goto('/progress/goals')
  await page.getByText(title).first().click()
  await expect(page.getByRole('heading', { name: new RegExp(title) })).toBeVisible()
}

async function choose(page: Page, item: string) {
  await page.getByRole('button', { name: words.habits.actions.more, exact: true }).first().click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}

test.use({ viewport: { width: 390, height: 844 } })

test('Mark abandoned and Reopen change the goal at once, and the notice waits for the server', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/goals', { data: { title: 'Read 12 books', targetValue: 12, unit: 'books' } })
  expect(created.ok()).toBe(true)
  const writes = await holdWritesOnTheirWayToTheApi(page, /\/api\/goals\/[^/]+\/status$/)
  await openGoal(page, 'Read 12 books')
  const updateProgress = page.getByRole('button', { name: words.goals.updateProgress, exact: true })
  const abandonedLead = page.getByText(words.goals.status.abandoned, { exact: true })
  const abandonedNotice = page.getByText(words.result.goal.abandoned.replace('{title}', 'Read 12 books'), { exact: true })
  const reactivatedNotice = page.getByText(words.result.goal.reactivated.replace('{title}', 'Read 12 books'), { exact: true })
  await expect(updateProgress).toBeVisible()

  await choose(page, words.goals.detail.markAbandoned)
  const abandon = await writes.next()
  await expect(abandonedLead).toBeVisible()
  await expect(updateProgress).toHaveCount(0)
  await expect(abandonedNotice).toHaveCount(0)
  await abandon.continue()
  await expect(abandonedNotice.last()).toBeVisible()
  await expect(abandonedLead).toBeVisible()
  await page.getByRole('region', { name: 'Alerts' }).getByRole('button', { name: words.common.close, exact: true }).click()
  await expect(abandonedNotice).toHaveCount(0)

  await choose(page, words.goals.detail.reactivate)
  const reopen = await writes.next()
  await expect(updateProgress).toBeVisible()
  await expect(abandonedLead).toHaveCount(0)
  await expect(reactivatedNotice).toHaveCount(0)
  await reopen.continue()
  await expect(reactivatedNotice.last()).toBeVisible()

  await page.getByRole('button', { name: words.common.back, exact: true }).or(page.getByRole('button', { name: words.progressScreen.back, exact: true })).first().click()
  await expect(page).toHaveURL(/\/progress\/goals$/)
  await expect(page.getByText('Read 12 books').first()).toBeVisible()
})

test('when the server refuses Mark abandoned, the goal goes back to active and the error shows', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/goals', { data: { title: 'Swim 20 km', targetValue: 20, unit: 'km' } })
  expect(created.ok()).toBe(true)
  const writes = await holdWritesOnTheirWayToTheApi(page, /\/api\/goals\/[^/]+\/status$/)
  await openGoal(page, 'Swim 20 km')
  const updateProgress = page.getByRole('button', { name: words.goals.updateProgress, exact: true })
  const abandonedLead = page.getByText(words.goals.status.abandoned, { exact: true })

  await choose(page, words.goals.detail.markAbandoned)
  const abandon = await writes.next()
  await expect(abandonedLead).toBeVisible()
  await abandon.fulfill({ status: 400, contentType: 'application/json', body: '{}' })
  await expect(updateProgress).toBeVisible()
  await expect(abandonedLead).toHaveCount(0)
  await expect(page.getByText(words.result.goal.abandoned.replace('{title}', 'Swim 20 km'), { exact: true })).toHaveCount(0)
  const alerts = page.getByRole('region', { name: 'Alerts' })
  await expect(alerts.getByText(words.goals.errors.update, { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/goal-status-refused.png' })

  await choose(page, words.goals.detail.markAbandoned)
  const lost = await writes.next()
  await expect(abandonedLead).toBeVisible()
  await lost.abort('connectionfailed')
  await expect(updateProgress).toBeVisible()
  await expect(abandonedLead).toHaveCount(0)
  await expect(alerts.getByText(words.errors.offlineChange, { exact: true })).toBeVisible()
})

test('Complete goal shows the goal as completed at once, and the celebration waits for the server', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/goals', { data: { title: 'Plant 5 trees', targetValue: 5, unit: 'trees' } })
  expect(created.ok()).toBe(true)
  const writes = await holdWritesOnTheirWayToTheApi(page, /\/api\/goals\/[^/]+\/status$/)
  await openGoal(page, 'Plant 5 trees')
  const updateProgress = page.getByRole('button', { name: words.goals.updateProgress, exact: true })
  const completedLead = page.getByText(words.goals.status.completed, { exact: true })
  const closeCelebration = page.getByRole('button', { name: words.celebration.close, exact: true })

  await choose(page, words.goals.detail.markCompleted)
  const complete = await writes.next()
  await expect(completedLead).toBeVisible()
  await expect(updateProgress).toHaveCount(0)
  await expect(closeCelebration).toHaveCount(0)
  await complete.continue()
  await expect(closeCelebration.first()).toBeVisible()
})

test('a saved edit shows the new name on the goal at once, before the goal is read again', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/goals', { data: { title: 'Walk 50 km', targetValue: 50, unit: 'km' } })
  expect(created.ok()).toBe(true)
  const reads: Route[] = []
  let holdReads = false
  await page.route(/\/api\/goals(\/[^/]+)?(\?.*)?$/, async (route) => {
    const method = route.request().method()
    if (method === 'PUT') reads.push(route)
    else if (method === 'GET' && holdReads) reads.push(route)
    else await route.continue()
  })
  await openGoal(page, 'Walk 50 km')

  await choose(page, words.goals.detail.edit)
  await page.getByRole('button', { name: words.goalSentence.change.replace('{part}', words.goals.flow.summary.what).replace('{value}', 'Walk 50 km'), exact: true }).click()
  await page.locator('input[name="goal-title"]').fill('Walk 80 km')
  const saveButton = page.getByRole('button', { name: words.common.save, exact: true })
  const next = page.getByRole('button', { name: words.habits.flow.continue, exact: true })
  for (let turn = 0; turn < 6 && !(await saveButton.isVisible()); turn += 1) {
    await expect(saveButton.or(next).first()).toBeVisible()
    if (await next.isVisible()) await next.click()
  }
  await saveButton.click()
  await expect.poll(() => reads.length).toBeGreaterThan(0)
  const save = reads.shift()!
  holdReads = true
  await save.continue()
  await page.getByRole('button', { name: words.result.goal.open, exact: true }).click()
  await expect(page.getByRole('heading', { name: /^Walk 80 km/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Walk 50 km/ })).toHaveCount(0)
  holdReads = false
  for (const read of reads.splice(0)) await read.continue()
  await page.goto('/progress/goals')
  await expect(page.getByText('Walk 80 km').first()).toBeVisible()
})
