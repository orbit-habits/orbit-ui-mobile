import type { Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

type Words = (typeof WORDS)['en']

const VIEWPORTS = { en: { width: 390, height: 844 }, 'pt-BR': { width: 1280, height: 800 } } as const
const web = new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100')
const api = `http://localhost:${Number(web.port) + 2000}`

async function laterOnCalendarPrompt(page: Page, words: Words, ready: ReturnType<Page['getByRole']>) {
  const calendarPrompt = page.getByRole('dialog', { name: words.onboarding.wizard.calendarQuestion, exact: true })
  await expect(ready.or(calendarPrompt).first()).toBeVisible()
  if (await calendarPrompt.isVisible()) await calendarPrompt.getByRole('button', { name: words.common.later, exact: true }).click()
}

async function openHabitEdit(page: Page, words: Words, habitId: string) {
  await page.goto(`/habits/${habitId}`)
  const edit = page.getByRole('button', { name: words.habits.editHabit, exact: true })
  await laterOnCalendarPrompt(page, words, edit)
  await edit.click()
  await expect(page.getByRole('button', { name: words.common.save, exact: true })).toBeVisible()
}

async function typeHabitTitle(page: Page, words: Words, from: string, to: string) {
  await page.locator('[data-screen="sentence"] [data-scene="sentence"]').getByRole('button', { name: new RegExp(from, 'i') }).first().click()
  const title = page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })
  await title.fill(to)
  return title
}

async function openGoal(page: Page, words: Words, goalId: string) {
  await page.goto(`/progress/goals/${goalId}`)
  await laterOnCalendarPrompt(page, words, page.getByRole('button', { name: words.goals.updateProgress, exact: true }))
}

const draftBack = (page: Page, words: Words) => page.getByRole('status').filter({ hasText: words.common.draftBack })

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(`edit drafts (${language})`, () => {
    test.use({ language })

    test('the edit of a habit, a goal, a progress and the name keep their words after a reload and a closed tab', async ({ page }) => {
      test.setTimeout(240_000)
      const words = WORDS[language]
      await page.setViewportSize(VIEWPORTS[language])
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const habit = await page.request.post('/api/habits', { data: { title: 'Read pages', frequencyUnit: 'Day', frequencyQuantity: 1 } })
      expect(habit.ok()).toBe(true)
      const { id: habitId } = (await habit.json()) as { id: string }
      const goal = await page.request.post('/api/goals', { data: { title: 'Run 100 km', targetValue: 100, unit: 'km' } })
      expect(goal.ok()).toBe(true)
      const { id: goalId } = (await goal.json()) as { id: string }

      await openHabitEdit(page, words, habitId)
      await typeHabitTitle(page, words, 'read pages', 'Read pages before bed')
      await page.reload()
      await openHabitEdit(page, words, habitId)
      await expect(draftBack(page, words)).toBeVisible()
      await expect(page.locator('[data-screen="sentence"] [data-scene="sentence"]')).toContainText('read pages before bed')

      const closedTab = await page.context().newPage()
      await page.close()
      await closedTab.setViewportSize(VIEWPORTS[language])
      await openHabitEdit(closedTab, words, habitId)
      await expect(draftBack(closedTab, words)).toBeVisible()
      await expect(closedTab.locator('[data-screen="sentence"] [data-scene="sentence"]')).toContainText('read pages before bed')
      await draftBack(closedTab, words).getByRole('button', { name: words.common.discard, exact: true }).click()
      await expect(draftBack(closedTab, words)).toHaveCount(0)
      await expect(closedTab.locator('[data-screen="sentence"] [data-scene="sentence"]')).not.toContainText('before bed')
      await closedTab.reload()
      await openHabitEdit(closedTab, words, habitId)
      await expect(draftBack(closedTab, words)).toHaveCount(0)

      await openGoal(closedTab, words, goalId)
      await closedTab.getByRole('button', { name: words.goals.updateProgress, exact: true }).click()
      const progress = closedTab.getByRole('textbox', { name: words.goals.form.progressQuestion, exact: true })
      await progress.fill('12')
      await closedTab.reload()
      await closedTab.getByRole('button', { name: words.goals.updateProgress, exact: true }).click()
      await expect(draftBack(closedTab, words)).toBeVisible()
      await expect(progress).toHaveValue('12')
      await closedTab.getByRole('button', { name: words.common.save, exact: true }).click()
      await expect(closedTab.getByRole('button', { name: words.goals.updateProgress, exact: true })).toBeVisible()
      await closedTab.getByRole('button', { name: words.goals.updateProgress, exact: true }).click()
      await expect(draftBack(closedTab, words)).toHaveCount(0)
      await expect(progress).toHaveValue('12')
      await closedTab.getByRole('button', { name: words.habits.flow.close, exact: true }).click()

      await closedTab.getByRole('button', { name: words.habits.actions.more, exact: true }).click()
      await closedTab.getByRole('menuitem', { name: words.goals.detail.edit, exact: true }).click()
      await closedTab.getByRole('button', { name: new RegExp(`^${words.goalSentence.change.replace('{part}', words.goals.flow.summary.what).replace('{value}', '')}`) }).first().click()
      await closedTab.getByRole('textbox', { name: words.goals.form.title, exact: true }).fill('Run by the sea')
      await closedTab.reload()
      await closedTab.getByRole('button', { name: words.habits.actions.more, exact: true }).click()
      await closedTab.getByRole('menuitem', { name: words.goals.detail.edit, exact: true }).click()
      await expect(draftBack(closedTab, words)).toBeVisible()
      await expect(closedTab.locator('[data-screen="sentence"] [data-scene="sentence"]')).toContainText('Run by the sea')

      await closedTab.goto('/profile/account')
      const nameRow = closedTab.getByRole('button', { name: new RegExp(words.profile.settingsRows.editName.split(':')[1]!.split(',')[0]!.trim()) })
      await laterOnCalendarPrompt(closedTab, words, nameRow)
      await nameRow.click()
      const name = closedTab.getByRole('textbox', { name: words.profile.editName.label, exact: true })
      await name.fill('Ana Clara')
      const lastTab = await closedTab.context().newPage()
      await closedTab.close()
      await lastTab.setViewportSize(VIEWPORTS[language])
      await lastTab.goto('/profile/account')
      await lastTab.getByRole('button', { name: new RegExp(words.profile.settingsRows.editName.split(':')[1]!.split(',')[0]!.trim()) }).click()
      await expect(draftBack(lastTab, words)).toBeVisible()
      await expect(lastTab.getByRole('textbox', { name: words.profile.editName.label, exact: true })).toHaveValue('Ana Clara')
    })

    test('a save after the session ended elsewhere offers the sign-in and keeps the words', async ({ page, playwright }, { parallelIndex }) => {
      test.setTimeout(180_000)
      const words = WORDS[language]
      await page.setViewportSize(VIEWPORTS[language])
      const email = `web${parallelIndex}@orbit.test`
      await page.context().clearCookies()
      expect((await page.request.post('/api/auth/send-code', { data: { email, language } })).ok()).toBe(true)
      expect((await page.request.post('/api/auth/verify-code', { data: { email, code: '424242', language } })).ok()).toBe(true)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const habit = await page.request.post('/api/habits', { data: { title: 'Read pages', frequencyUnit: 'Day', frequencyQuantity: 1 } })
      expect(habit.ok()).toBe(true)
      const { id: habitId } = (await habit.json()) as { id: string }

      await openHabitEdit(page, words, habitId)
      const title = await typeHabitTitle(page, words, 'read pages', 'Read pages after lunch')
      await title.press('Enter')

      const refreshToken = (await page.context().cookies()).find((cookie) => cookie.name === 'refresh_token')?.value
      expect(refreshToken).toBeTruthy()
      const otherBrowser = await playwright.request.newContext()
      expect((await otherBrowser.post(`${api}/api/auth/logout`, { data: { refreshToken } })).ok()).toBe(true)
      await otherBrowser.dispose()

      await page.getByRole('button', { name: words.common.save, exact: true }).click()
      const notice = page.getByRole('alert').filter({ hasText: words.auth.sessionSignedOut })
      await expect(notice).toBeVisible()
      await page.waitForTimeout(6000)
      await expect(page).toHaveURL(new RegExp(`/habits/${habitId}`))
      await notice.getByRole('button', { name: words.auth.signIn, exact: true }).click()

      await expect(page).toHaveURL(/\/login/)
      await expect(page.getByText(words.auth.sessionSignedOut)).toBeVisible()
      await page.getByRole('textbox', { name: words.auth.email, exact: true }).fill(email)
      await page.getByRole('button', { name: words.auth.sendCode, exact: true }).click()
      await page.getByRole('textbox', { name: words.auth.verificationCode }).first().fill('424242')
      await expect(page).toHaveURL(new RegExp(`/habits/${habitId}`))
      await expect(draftBack(page, words)).toBeVisible()
      await expect(page.locator('[data-screen="sentence"] [data-scene="sentence"]')).toContainText('read pages after lunch')
      await page.getByRole('button', { name: words.common.save, exact: true }).click()
      await expect.poll(async () => ((await (await page.request.get(`/api/habits/${habitId}`)).json()) as { title: string }).title).toBe('Read pages after lunch')
    })

    test('a new habit that the expired session refused shows the reason and keeps every answer after the sign-in', async ({ page, playwright }, { parallelIndex }) => {
      test.setTimeout(180_000)
      const words = WORDS[language]
      await page.setViewportSize({ width: 390, height: 844 })
      const email = `web${parallelIndex}@orbit.test`
      await page.context().clearCookies()
      expect((await page.request.post('/api/auth/send-code', { data: { email, language } })).ok()).toBe(true)
      expect((await page.request.post('/api/auth/verify-code', { data: { email, code: '424242', language } })).ok()).toBe(true)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

      await page.goto('/habits/new')
      const titleInput = page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })
      await titleInput.fill('Morning walk')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.when.everyDay}`) }).click()
      await page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.time.none}`) }).click()
      const create = page.getByRole('button', { name: words.habits.createHabit, exact: true })
      await expect(create).toBeVisible()

      const refreshToken = (await page.context().cookies()).find((cookie) => cookie.name === 'refresh_token')?.value
      expect(refreshToken).toBeTruthy()
      const apiSide = await playwright.request.newContext()
      expect((await apiSide.post(`${api}/api/auth/logout`, { data: { refreshToken } })).ok()).toBe(true)
      await apiSide.dispose()
      await page.context().clearCookies({ name: 'auth_token' })

      await create.click()
      const notice = page.getByRole('alert').filter({ hasText: words.auth.sessionSignedOut })
      await expect(notice).toBeVisible()
      let releaseScripts!: () => void
      const scripts = new Promise<void>((resolve) => { releaseScripts = resolve })
      let signingIn = false
      const sends: string[] = []
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname
        if (request.isNavigationRequest() && path === '/login') signingIn = true
        if (path === '/api/auth/send-code') sends.push(request.postDataJSON().email)
      })
      await page.route(/\/_next\/static\/.*\.js/, async (route) => {
        if (signingIn) await scripts
        await route.continue()
      })
      try {
        await notice.getByRole('button', { name: words.auth.signIn, exact: true }).click({ noWaitAfter: true })
        await page.waitForURL(/\/login/, { waitUntil: 'commit' })
        await expect(page.getByText(words.auth.sessionSignedOut)).toBeVisible()
        const address = page.getByRole('textbox', { name: words.auth.email, exact: true })
        await address.fill(email)
        await expect(address).toHaveValue(email)
        await page.getByRole('button', { name: words.auth.sendCode, exact: true }).click()
      } finally {
        releaseScripts()
      }
      const code = page.getByRole('textbox', { name: words.auth.verificationCode }).first()
      await expect(code).toBeVisible()
      await expect(page.getByText(words.auth.line.codeSent.replace('{email}', email))).toBeVisible()
      expect(sends).toEqual([email])
      await code.fill('424242')
      await expect(page).toHaveURL(/\/habits\/new/)
      await expect(titleInput).toHaveValue('Morning walk')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(create).toBeVisible()
      await create.click()
      await expect(page.getByRole('button', { name: words.result.createAnother, exact: true })).toBeVisible()
    })
  })
}
