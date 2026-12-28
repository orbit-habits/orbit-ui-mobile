import { expect, test } from './support'

// WHY: both tests must use the same account in order, so the second one sees what the first one left. https://playwright.dev/docs/api/class-test#test-describe-configure
test.describe.configure({ mode: 'serial' })

test('a person turns the motion of Orbit off in Preferences', async ({ page, today }) => {
  const words = today.words.profile.sentence
  const change = (value: string) => page.getByRole('button', { name: words.change.replace('{value}', value), exact: true })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/profile/preferences')
  await change(words.motionOn).click()
  await expect(change(words.motionOff)).toBeVisible()
  await page.reload()
  await expect(change(words.motionOff)).toBeVisible()
})

test('the next flow on the same account starts with the motion of Orbit on', async ({ page, today }) => {
  const words = today.words.profile.sentence
  const change = (value: string) => page.getByRole('button', { name: words.change.replace('{value}', value), exact: true })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/profile/preferences')
  await expect(change(words.motionOn)).toBeVisible()
  await expect(change(words.motionOff)).toHaveCount(0)
})
