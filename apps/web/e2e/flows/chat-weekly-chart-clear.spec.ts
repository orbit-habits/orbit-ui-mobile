import { openShellConversation } from '../layout/shell-conversation-entry'
import { expect, test, WORDS } from './support'

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test.use({ person: 'pro', language: 'en', viewport: { width: 360, height: 640 }, reducedMotion: 'reduce' })

    test('Orbit stays clear of the weekly chart in a narrow conversation', async ({ page }) => {
      test.setTimeout(240_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: theme } })).ok()).toBe(true)
      const habit = await page.request.post('/api/habits', { data: { title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 } })
      expect(habit.ok()).toBe(true)
      const { id } = await habit.json() as { id: string }
      expect((await page.request.post(`/api/habits/${id}/log`, { data: {} })).ok()).toBe(true)
      await page.goto('/progress')
      await openShellConversation(page, 360, WORDS.en)
      const chat = page.getByRole('dialog', { name: 'Orbit' })
      await chat.locator('[data-composer-input]').fill('Show my streak')
      await chat.locator('[data-composer-input]').press('Enter')
      await expect(chat.getByText('Logs a week', { exact: true })).toBeVisible({ timeout: 60_000 })
      const feed = chat.getByRole('feed')
      await expect(feed).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
      const bars = chat.locator('.cv-bars')
      await bars.scrollIntoViewIfNeeded()
      await feed.evaluate((el) => { const chart = el.querySelector('.cv-bars')!; el.scrollTop += chart.getBoundingClientRect().top - el.getBoundingClientRect().top - 4 })
      const box = await bars.boundingBox()
      const feedBox = await feed.boundingBox()
      expect(box).not.toBeNull()
      expect(feedBox).not.toBeNull()
      const clip = { x: box!.x, y: Math.max(box!.y, feedBox!.y), width: box!.width, height: Math.min(box!.y + box!.height, feedBox!.y + feedBox!.height) - Math.max(box!.y, feedBox!.y) }
      expect(clip.height).toBeGreaterThan(100)
      const sky = await chat.locator('.cv-sky').boundingBox()
      expect(sky).not.toBeNull()
      const skyClip = { x: sky!.x, y: sky!.y, width: sky!.width, height: sky!.height }
      const skyWithOrbit = await page.screenshot({ clip: skyClip, animations: 'disabled' })
      const withOrbit = await page.screenshot({ clip, animations: 'disabled' })
      await page.locator('[data-scene-layer]').evaluateAll((layers) => layers.forEach((layer) => { (layer as HTMLElement).style.visibility = 'hidden' }))
      const withoutOrbit = await page.screenshot({ clip, animations: 'disabled' })
      const skyWithoutOrbit = await page.screenshot({ clip: skyClip, animations: 'disabled' })
      expect(skyWithOrbit.equals(skyWithoutOrbit), 'Orbit is visible above the conversation').toBe(false)
      expect(withOrbit.equals(withoutOrbit), 'Orbit does not cover the bars or labels').toBe(true)
    })
  })
}
