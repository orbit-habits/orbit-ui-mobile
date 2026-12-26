import { QueryClient } from '@tanstack/query-core'
import { expect, it } from 'vitest'
import { habitKeys, habitListQueryOptions } from '../query'
import type { HabitScheduleItem } from '../types/habit'
import { createMockHabitScheduleItem } from './factories'

const listOf = (count: number) => Array.from({ length: count }, (_, index) => createMockHabitScheduleItem({ id: `h-${index}`, title: `Habit ${index}`, position: index }))

it('lets a press in while a new answer meets a long list, and keeps each habit that the answer repeats', async () => {
  const client = new QueryClient()
  let task = 0
  const reads = new Map<number, number>()
  const items = listOf(600).map((item) => new Proxy(item, { ownKeys: (target) => { reads.set(task, (reads.get(task) ?? 0) + 1); return Reflect.ownKeys(target) } }))
  const answer = listOf(600)
  answer[500] = { ...answer[500]!, title: 'New' }
  client.setQueryData(habitKeys.list({}), items)
  const press = setInterval(() => { task++ })

  await client.fetchQuery({ ...habitListQueryOptions({}, {}, client, {
    getAccountGeneration: () => 0,
    readPage: () => Promise.resolve({ items: answer, page: 1, pageSize: 600, totalPages: 1, totalCount: 600 }),
  }), staleTime: 0 })
  clearInterval(press)

  const shown = client.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))!
  expect(shown.filter((item, index) => item !== items[index]).map((item) => item.title)).toEqual(['New'])
  expect(reads.size).toBeGreaterThan(1)
  client.clear()
})
