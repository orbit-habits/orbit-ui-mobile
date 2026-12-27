import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.use({ person: 'signed-out', viewport: { width: 360, height: 640 } })

test('the calendar and habits import prompts that a person dismissed do not open after the onboarding flush', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const flow = en.onboarding.flow
  const wizard = en.onboarding.wizard
  const email = `web${testInfo.parallelIndex}-pro@orbit.test`
  const request = page.context().request
  expect((await request.post('/api/auth/send-code', { data: { email, language: 'en' } })).ok()).toBe(true)
  expect((await request.post('/api/auth/verify-code', { data: { email, code: '424242', language: 'en' } })).ok()).toBe(true)
  expect((await request.post('/api/profile/reset')).ok()).toBe(true)
  expect((await request.put('/api/profile/language', { data: { language: 'en' } })).ok()).toBe(true)
  expect((await request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await request.put('/api/profile/import-prompt/dismiss')).ok()).toBe(true)
  await page.context().clearCookies()

  await page.goto('/')
  for (let step = 0; step < 3; step += 1) await page.getByRole('button', { name: flow.continue, exact: true }).click()
  await page.getByRole('button', { name: flow.what.starterLabels.water }).click()
  await page.getByRole('button', { name: flow.create, exact: true }).click()
  await page.getByRole('button', { name: flow.continue, exact: true }).click()
  await page.getByRole('button', { name: flow.done.signIn, exact: true }).click()
  await page.getByPlaceholder(en.auth.emailPlaceholder).fill(email)
  await page.getByRole('button', { name: en.auth.onboarding.continue, exact: true }).click()
  await page.getByRole('textbox', { name: en.auth.verificationCode }).fill('424242')

  const steps = page.getByRole('list', { name: en.habits.sectionLabel, exact: true })
  await expect(steps.getByRole('button', { name: `${en.today.setupChecklist.items.tryAi}`, exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(async () => {
    const profile = (await (await page.request.get('/api/profile')).json()) as Record<string, boolean>
    expect(profile).toMatchObject({ hasCompletedOnboarding: true, hasImportedCalendar: true, hasSeenImportPrompt: true })
  }).toPass({ timeout: 30_000 })
  await page.waitForTimeout(4_000)
  const dialog = page.getByRole('dialog')
  await expect(dialog.filter({ hasText: wizard.calendarQuestion })).toHaveCount(0)
  await expect(dialog.filter({ hasText: wizard.importTitle })).toHaveCount(0)
})
