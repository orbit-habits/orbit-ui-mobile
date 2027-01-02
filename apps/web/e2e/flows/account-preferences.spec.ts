import type { Page } from '@playwright/test'
import { expect, openConversation, signInFlowAccount, test, WORDS } from './support'

const en = WORDS.en
const pt = WORDS['pt-BR']
const draft = 'Regar as orquídeas da varanda'

type SavedPreferences = { showGeneralOnToday?: boolean | null; themePreference: string | null }

function preference(page: Page, words: typeof en, value: string) {
  return page.getByRole('button', { name: words.profile.sentence.change.replace('{value}', value), exact: true })
}

test('each device follows account preferences without a new document', async ({ page, browser, baseURL }, testInfo) => {
  const { parallelIndex } = testInfo
  test.setTimeout(240_000)
  const second = await browser.newContext({ baseURL, locale: 'en', viewport: { width: 360, height: 640 } })
  let original: SavedPreferences | undefined
  try {
    await signInFlowAccount(second.request, `web${parallelIndex}@orbit.test`, 'en')
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const profile = await page.request.get('/api/profile')
    expect(profile.ok()).toBe(true)
    original = await profile.json() as SavedPreferences
    if (original.showGeneralOnToday != null) {
      expect((await page.request.put('/api/profile/show-general-on-today', { data: { enabled: false } })).ok()).toBe(true)
    }
    expect((await page.request.post('/api/habits', { data: { title: 'Drink water', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
    expect((await page.request.post('/api/habits', { data: { title: 'Call dentist', isGeneral: true } })).ok()).toBe(true)

    const preferences = await second.newPage()
    const today = await page.context().newPage()
    await preferences.goto('/profile/preferences')
    await today.goto('/')
    await today.getByRole('button', { name: en.today.layout.list, exact: true }).click()
    await expect(today.getByText('Drink water', { exact: true }).first()).toBeVisible()
    const generalHabit = today.getByText('Call dentist', { exact: true }).first()
    await expect(generalHabit).toHaveCount(0)
    const progress = (total: number) => today.locator('[data-today-date-row]').getByText(en.habits.rowProgress.replace('{done}', '0').replace('{total}', String(total)), { exact: true })
    await expect(progress(1)).toBeVisible()
    await page.goto('/habits/new')
    await page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true }).fill(draft)

    const before = await page.evaluate(() => performance.timeOrigin)
    const preferencesBefore = await preferences.evaluate(() => performance.timeOrigin)
    await preference(preferences, en, en.profile.sentence.generalOff).click()
    await expect(preference(preferences, en, en.profile.sentence.generalOn)).toBeVisible()
    await expect.configure({ soft: true }).poll(() => generalHabit.isVisible(), {
      message: 'The other device shows the General habit within two seconds',
      timeout: 2_000,
      intervals: [50, 100],
    }).toBe(true)
    await expect.soft(progress(2)).toBeVisible({ timeout: 2_000 })
    const conversation = await openConversation(today)

    await preference(preferences, en, 'English').click()
    await preferences.getByRole('radio', { name: 'Português', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
    await expect(page.getByRole('textbox', { name: pt.habits.flow.what.label, exact: true })).toHaveValue(draft)
    expect.soft(await page.evaluate(() => performance.timeOrigin)).toBe(before)
    await expect(preferences.locator('html')).toHaveAttribute('lang', 'pt-BR')
    expect.soft(await preferences.evaluate(() => performance.timeOrigin)).toBe(preferencesBefore)
    await expect(today.locator('html')).toHaveAttribute('lang', 'pt-BR')
    await expect.soft(conversation).toBeVisible()

    await today.goto('/profile/preferences')
    await expect(preference(today, pt, pt.profile.sentence.generalOn)).toBeVisible()

    for (const theme of ['light', 'dark'] as const) {
      const current = today.locator('html')
      if (!(await current.evaluate((html, mode) => html.classList.contains(mode), theme))) {
        const other = theme === 'dark' ? 'light' : 'dark'
        await preference(today, pt, pt.profile.sentence[other]).click()
      }
      await expect(current).toHaveClass(new RegExp(String.raw`\b${theme}\b`))
      await today.locator('[data-shell-scroller]').evaluate((area) => area.scrollTo(0, area.scrollHeight))
      await today.screenshot({ path: testInfo.outputPath(`preferences-${theme}.png`) })
    }
  } finally {
    await second.close()
    if (original?.showGeneralOnToday !== undefined) {
      await page.request.put('/api/profile/show-general-on-today', { data: { enabled: original.showGeneralOnToday ?? false } })
    }
    if (original) {
      await page.request.put('/api/profile/theme-preference', { data: { themePreference: original.themePreference } })
    }
  }
})
