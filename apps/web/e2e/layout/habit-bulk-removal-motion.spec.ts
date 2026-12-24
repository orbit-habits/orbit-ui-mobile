import { expect } from '@playwright/test'
import { showTodayRows } from './today-rows'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { profileSchema } from '@orbit/shared/types/profile'
import { test } from './layout-test'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`bulk skip removes its rows together and releases the scrolled viewport afterward with ${reducedMotion}`, async ({ page, context }) => {
    await page.setViewportSize({ width: 412, height: 915 })
    await page.emulateMedia({ reducedMotion })
    const date = '2026-09-04'
    const items = Array.from({ length: 30 }, (_, index) => makeHabitScheduleItem({
      id: `skip-${index}`, title: `Habit ${index}`, position: index, dueDate: date, scheduledDates: [date],
      children: [], hasSubHabits: false,
    }))
    const profile = profileSchema.parse({ ...profileFixture, language: 'en', timeZone: 'UTC' })
    await setLayoutProfileSession(context, profile)
    await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile },
      { path: API.habits.count, body: { count: items.length } },
      { path: API.habits.list, body: { ...emptyHabitsPageFixture, items, totalCount: items.length },
        afterMutation: { method: 'POST', path: API.habits.bulkSkip, body: emptyHabitsPageFixture } }])
    await page.goto('/')
    await showTodayRows(page)
    const rows = page.locator('[data-testid="habit-row"]')
    await expect(rows).toHaveCount(items.length)
    await rows.first().locator('[data-habit-row-control="menu"]').click()
    await page.getByRole('menuitem', { name: en.common.select, exact: true }).click()
    await page.getByRole('button', { name: en.common.selectAll, exact: true }).click()
    const scroller = page.locator('[data-shell-scroller]')
    await scroller.evaluate((element) => { element.scrollTop = 650 })
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(650)
    const settle = page.locator('[data-list-bulk-settle]')
    await expect(settle).toHaveAttribute('data-list-bulk-settle', '0')
    const observations = scroller.evaluate((element) => new Promise<{ count: number; offset: number }[]>((resolve) => {
      const samples: { count: number; offset: number }[] = []
      const sample = () => {
        const count = element.querySelectorAll('[data-testid="habit-row"]').length
        samples.push({ count, offset: element.scrollTop })
        if (count === 0) resolve(samples)
        else requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }))
    await page.getByRole('button', { name: en.habits.bulkBar.skip, exact: true }).click()
    const observed = await observations
    expect(observed.every(sample => sample.count === 0 || sample.count === items.length), JSON.stringify(observed)).toBe(true)
    expect(observed.filter(sample => sample.count > 0).every(sample => Math.abs(sample.offset - 650) < 1), JSON.stringify(observed)).toBe(true)
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(0)
    await expect(settle).toHaveAttribute('data-list-bulk-settle', '1')
    await expect(rows).toHaveCount(0)
  })
}
