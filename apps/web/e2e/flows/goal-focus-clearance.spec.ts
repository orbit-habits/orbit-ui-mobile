import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

for (const theme of ['light', 'dark'] as const) {
  test(`the focused goal value clears its outline in ${theme}`, async ({ page }) => {
    expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: theme } })).ok()).toBe(true)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const created = await page.request.post('/api/goals', { data: { title: 'Read 12 books', targetValue: 12, unit: 'books' } })
    expect(created.ok()).toBe(true)
    const { id } = await created.json()
    expect((await page.request.put(`/api/goals/${id}/progress`, { data: { currentValue: 9 } })).ok()).toBe(true)
    await page.goto('/progress/goals')
    const row = page.locator(`[data-goal-id="${id}"]`)
    await expect(row).toContainText('9 / 12 books')
    await row.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/progress/goals/${id}$`))
    await page.goBack()
    await expect(row).toBeFocused()
    const focusedRow = await row.elementHandle()
    await focusedRow.waitForElementState('stable')
    const clearance = await row.evaluate((element) => {
      const style = getComputedStyle(element)
      const text = element.querySelector('small')!.firstChild!
      const range = document.createRange()
      range.selectNodeContents(text)
      return range.getBoundingClientRect().left - (element.getBoundingClientRect().left - parseFloat(style.outlineOffset))
    })
    expect(clearance).toBeGreaterThanOrEqual(4)
  })
}
