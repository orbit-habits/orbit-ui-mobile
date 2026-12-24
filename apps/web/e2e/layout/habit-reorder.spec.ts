import { expect } from '@playwright/test'
import { showTodayRows } from './today-rows'
import { API } from '@orbit/shared/api'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { profileSchema } from '@orbit/shared/types/profile'
import { reorderHabitsRequestSchema } from '@orbit/shared/types/habit'
import { z } from 'zod'
import { applyReorderPositions } from '../../lib/habit-mutation-helpers'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { test } from './layout-test'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'
import { LAYOUT_API_ORIGIN } from '../support/env'

const titles = (page: import('@playwright/test').Page) => page.getByTestId('habit-row').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-habit-title')))

for (const width of [360, 1280]) {
  test(`A pointer drag in General saves the new order at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 915 })
    const items = Array.from({ length: 5 }, (_, position) => makeHabitScheduleItem({
      id: `root-${position}`, title: `Habit ${position}`, position, isGeneral: true,
      frequencyUnit: null, frequencyQuantity: null, scheduledDates: [], children: [], hasSubHabits: false,
    }))
    const order = [0, 2, 3, 1, 4]
    const reordered = applyReorderPositions(items, order.map((index, position) => ({ habitId: `root-${index}`, position })))
    const profile = profileSchema.parse({ ...profileFixture, language: 'en', timeZone: 'UTC' })
    await setLayoutProfileSession(context, profile)
    const token = await setLayoutFixtureSession(context, [
      { path: API.profile.get, body: profile },
      { path: API.habits.count, body: { count: 5 } },
      { path: API.habits.list, body: { ...emptyHabitsPageFixture, items, totalCount: 5 },
        afterMutation: { method: 'PUT', path: API.habits.reorder, body: { ...emptyHabitsPageFixture, items: reordered, totalCount: 5 } } },
    ])
    await page.goto('/')
    await showTodayRows(page, 'viewGeneral')
    await expect(page.getByTestId('habit-row')).toHaveCount(5)

    const grip = await page.locator('[data-habit-title="Habit 1"] [data-habit-row-body]').boundingBox()
    const target = await page.locator('[data-habit-title="Habit 3"]').boundingBox()
    if (!grip || !target) throw new Error('Missing reorder row')
    await page.mouse.move(grip.x + 12, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + 12, grip.y + grip.height / 2 + 8)
    await page.mouse.move(grip.x + 12, target.y + target.height / 2, { steps: 20 })
    await page.mouse.up()

    const expected = ['Habit 0', 'Habit 2', 'Habit 3', 'Habit 1', 'Habit 4']
    await expect.poll(() => titles(page)).toEqual(expected)
    const journal = async () => {
      const response = await fetch(`${LAYOUT_API_ORIGIN}/_test/habit-mutations`, { headers: { Authorization: `Bearer ${token}` } })
      return z.array(z.object({ method: z.string(), path: z.string(), body: z.unknown() })).parse(await response.json())
        .filter((request) => request.method === 'PUT' && request.path === API.habits.reorder)
    }
    await expect.poll(async () => (await journal()).length).toBe(1)
    expect(reorderHabitsRequestSchema.parse((await journal())[0]!.body).positions.map((position) => position.habitId)).toEqual(order.map((index) => `root-${index}`))
    await page.reload()
    await expect.poll(() => titles(page)).toEqual(expected)
  })
}
