import { expect, test } from './support'

test.use({ person: 'pro' })

test('a new account that logs its first habit does not earn Comeback', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Stretch', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  await page.goto('/')

  const logged = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && 'next-action' in request.headers()
  })
  await page.getByRole('button', { name: 'Not done, Log Habit: Stretch' }).click()
  expect((await logged).ok()).toBe(true)
  await expect(page.getByText('You did it')).toBeVisible()

  const earnedNow = async () => {
    const profile = (await (await page.request.get('/api/gamification/profile')).json()) as {
      userAchievements: { achievementId: string }[]
    }
    return profile.userAchievements.map((achievement) => achievement.achievementId)
  }
  await expect.poll(earnedNow).toContain('liftoff')
  expect(await earnedNow()).not.toContain('comeback')
})
