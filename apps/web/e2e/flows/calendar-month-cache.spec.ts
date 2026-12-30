import { addMonths, endOfMonth, startOfMonth, subDays } from 'date-fns'
import { formatAPIDate } from '@orbit/shared/utils/dates'
import { expect, test } from './support'

test.use({ viewport: { width: 390, height: 844 }, person: 'pro' })

test('Calendar reuses the adjacent months and shares a Week check with Month and Agenda', async ({ page }) => {
  test.setTimeout(180_000)
  const today = new Date()
  const dueDate = formatAPIDate(subDays(today, 40))
  for (const [index, title] of ['Read', 'Walk', 'Cook', 'Write'].entries()) {
    const created = await page.request.post('/api/habits', { data: { title, dueDate, frequencyUnit: 'Day', frequencyQuantity: 1 } })
    expect(created.ok()).toBe(true)
    const { id } = await created.json()
    if (index < 2) expect((await page.request.post(`/api/habits/${id}/log`, { data: {} })).ok()).toBe(true)
  }

  const navigations: string[] = []
  const reads: string[] = []
  const ready: string[] = []
  const month = (offset: number) => {
    const date = addMonths(today, offset)
    return `dateFrom=${formatAPIDate(startOfMonth(date))}&dateTo=${formatAPIDate(endOfMonth(date))}`
  }
  const bounds = (url: string) => new URL(url).searchParams.toString()
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname === '/calendar' && url.searchParams.has('view')) navigations.push(url.search)
    if (request.url().includes('/calendar-month?')) reads.push(bounds(request.url()))
  })
  page.on('requestfinished', request => {
    if (request.url().includes('/calendar-month?')) ready.push(bounds(request.url()))
  })

  await page.goto('/calendar')
  const todayCell = page.locator(`[data-calendar-date="${formatAPIDate(today)}"]`)
  await expect(todayCell).toBeVisible()
  await expect.poll(() => ready, { timeout: 30_000 }).toEqual(expect.arrayContaining([month(0), month(-1), month(1)]))
  expect(reads[0]).toBe(month(0))
  expect(reads.filter(read => read !== month(0)).sort((a, b) => a.localeCompare(b))).toEqual([month(-1), month(1)])
  const initial = [...reads]
  const view = (name: string) => page.getByRole('radio', { name, exact: true }).click()
  await view('Week')
  await expect(page).toHaveURL(url => url.searchParams.get('view') === 'week')
  await expect(todayCell).toContainText('2/4')
  await expect(page.getByTestId('calendar-strings').getByText(/^[02]\/4$/)).toHaveCount(7)
  await view('Range')
  await expect(page.locator('[data-calendar-view="range"]')).toBeVisible()
  await view('Agenda')
  await expect(page.getByTestId('calendar-agenda-view').getByText('Read').first()).toBeVisible()
  await view('Month')
  await expect(todayCell).toBeVisible()
  expect(reads).toEqual(initial)
  await page.getByRole('button', { name: 'Next month' }).click()
  const nextDay = formatAPIDate(startOfMonth(addMonths(today, 1)))
  await expect(page.locator(`[data-calendar-date="${nextDay}"]`)).toBeVisible()
  await expect.poll(() => ready).toContain(month(2))
  expect(reads).toEqual([...initial, month(2)])
  await expect(page).toHaveURL(url => url.searchParams.get('view') === 'month' && url.searchParams.get('date') === nextDay)
  expect(navigations).toEqual([])
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(todayCell).toBeVisible()
  await view('Week')
  await expect(todayCell).toContainText('2/4')
  await todayCell.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const check = page.getByRole('button', { name: 'Cook', exact: true })
  await check.click()
  await expect(check).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(todayCell).toContainText('3/4')
  await view('Month')
  await expect(todayCell).toHaveAccessibleName(/3 of 4/)
  await view('Agenda')
  await expect(page.getByRole('button', { name: 'Cook, No set time, done', exact: true }).first()).toBeVisible()
})
