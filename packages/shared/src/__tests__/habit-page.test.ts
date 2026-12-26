import { expect, it } from 'vitest'
import { readHabitPage } from '../query'
import { createMockHabitScheduleItem } from './factories'

const answerOf = (items: unknown[]) => ({ items, page: 1, pageSize: 200, totalCount: items.length, totalPages: 1 })

it('checks a full page of habits in short tasks, and gives each habit in its order', async () => {
  const checked = new Map<number, number>()
  let task = 0
  const press = setInterval(() => { task++ })
  const items = Array.from({ length: 200 }, (_, index) => {
    const item = createMockHabitScheduleItem({ id: `h-${index}`, title: `Habit ${index}` })
    return Object.defineProperty({ ...item }, 'title', { enumerable: true, get: () => { checked.set(task, (checked.get(task) ?? 0) + 1); return item.title } })
  })
  const page = await readHabitPage(answerOf(items))
  clearInterval(press)
  expect(page.items.map((item) => item.id)).toEqual(items.map((item) => item.id))
  expect(page).toMatchObject({ page: 1, pageSize: 200, totalCount: 200, totalPages: 1 })
  expect(checked.size).toBeGreaterThan(1)
})

it('refuses a page with a wrong habit near its end, and takes an empty page', async () => {
  const items = Array.from({ length: 90 }, (_, index) => createMockHabitScheduleItem({ id: `h-${index}` }))
  await expect(readHabitPage(answerOf([...items, { id: 7 }]))).rejects.toThrow()
  await expect(readHabitPage(answerOf([]))).resolves.toMatchObject({ items: [] })
})
