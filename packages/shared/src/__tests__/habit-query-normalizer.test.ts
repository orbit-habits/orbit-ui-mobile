import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/query-core'
import { habitListQueryOptions } from '../query/habit-list'
import type { HabitScheduleItem } from '../types/habit'
import { createHabitQueryNormalizer } from '../utils/habit-normalization'
import { optimisticMoveHabitParent } from '../utils/habit-parent-optimistic'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from './factories'

afterEach(() => { vi.useRealTimers() })

it('settles nested optimistic selections before the query observer commits a cached key', () => {
  const client = new QueryClient()
  const initial = [createMockHabitScheduleItem({ children: [createMockHabitScheduleChild({ id: 'child', title: 'Before' })] })]
  const next = [{ ...initial[0]!, children: [{ ...initial[0]!.children[0]!, title: 'After' }] }]
  client.setQueryData(['initial'], initial)
  client.setQueryData(['next'], next)
  const select = createHabitQueryNormalizer()
  const observer = new QueryObserver(client, { queryKey: ['initial'], select })
  const options = client.defaultQueryOptions({ queryKey: ['next'], select })
  try {
    const first = observer.getOptimisticResult(options).data!
    const repeated = observer.getOptimisticResult(options).data!
    expect(first.habitsById.get('child')!.title).toBe('After')
    expect(repeated.habitsById.get('child')).toBe(first.habitsById.get('child'))
    expect(select(initial).habitsById.get('child')!.title).toBe('Before')
    expect(select([]).topLevelHabits).toEqual([])
  } finally {
    observer.destroy()
    client.clear()
  }
})

function makeList(): HabitScheduleItem[] {
  return ['first', 'second', 'third'].map((id, position) => createMockHabitScheduleItem({
    id,
    position,
    hasSubHabits: true,
    children: ['a', 'b'].map((suffix) => createMockHabitScheduleChild({ id: `${id}-${suffix}` })),
  }))
}

const answer = (items: HabitScheduleItem[]) => structuredClone(items)

async function observeList(server = makeList()) {
  const client = new QueryClient()
  const options = habitListQueryOptions({}, {}, client, {
    getAccountGeneration: () => 0,
    readPage: async () => ({ items: answer(server), page: 1, pageSize: 200, totalCount: server.length, totalPages: 1 }),
  })
  const observer = new QueryObserver(client, { ...options, select: createHabitQueryNormalizer() })
  const unsubscribe = observer.subscribe(() => {})
  await observer.refetch()
  const read = () => observer.getCurrentResult().data!
  return {
    read,
    async refetch(change: (items: HabitScheduleItem[]) => HabitScheduleItem[] = (items) => items) {
      server = change(answer(server))
      await observer.refetch()
      return read()
    },
    write(change: (items: HabitScheduleItem[]) => HabitScheduleItem[]) {
      client.setQueryData<HabitScheduleItem[]>(options.queryKey, (items) => change(answer(items!)))
      return read()
    },
    patch(change: (items: HabitScheduleItem[]) => HabitScheduleItem[]) {
      client.setQueryData<HabitScheduleItem[]>(options.queryKey, (items) => change(items!))
      return read()
    },
    close() {
      unsubscribe()
      client.clear()
    },
  }
}

type Data = ReturnType<ReturnType<typeof createHabitQueryNormalizer>>

const rebuilt = (before: Data, after: Data) =>
  [...after.habitsById].filter(([id, habit]) => before.habitsById.get(id) !== habit).map(([id]) => id)

const renameChild = (items: HabitScheduleItem[]) => {
  items[1]!.children[0]!.title = 'Renamed'
  return items
}

describe('habit identity through a real query client', () => {
  it('returns the same data object after an equal refetch and an equal write', async () => {
    const list = await observeList()
    const before = list.read()
    expect(await list.refetch()).toBe(before)
    expect(list.write((items) => items)).toBe(before)
    list.close()
  })

  it.each(['refetch', 'write'] as const)('rebuilds only the changed child after a %s', async (path) => {
    const list = await observeList()
    const before = list.read()
    const after = await list[path](renameChild)

    expect(rebuilt(before, after)).toEqual(['second-a'])
    expect(after.habitsById.get('second-a')!.title).toBe('Renamed')
    expect(after.topLevelHabits).toBe(before.topLevelHabits)
    expect(after.childrenByParent).toBe(before.childrenByParent)
    list.close()
  })

  it('rebuilds a habit that an optimistic write moves under a parent', async () => {
    const list = await observeList(['first', 'second'].map((id, position) =>
      createMockHabitScheduleItem({ id, position, searchMatches: null, relativeReminders: null })))
    const after = list.patch((items) => optimisticMoveHabitParent(items, 'first', 'second'))

    expect(after.habitsById.get('first')!.parentId).toBe('second')
    expect(after.childrenByParent.get('second')).toEqual(['first'])
    list.close()
  })

  it.each([
    ['removed habit', (items: HabitScheduleItem[]) => items.slice(1), []],
    ['removed child', (items: HabitScheduleItem[]) => {
      items[1]!.children.shift()
      return items
    }, []],
    ['reorder', (items: HabitScheduleItem[]) => {
      items[0]!.position = 9
      return [items[1]!, items[2]!, items[0]!]
    }, ['first']],
    ['new creation date', (items: HabitScheduleItem[]) => {
      items[0]!.createdAtUtc = '2026-02-01T00:00:00Z'
      return items
    }, ['first', 'first-a', 'first-b']],
  ])('keeps every other habit after a %s', async (_case, change, expected) => {
    const list = await observeList()
    const before = list.read()
    const after = await list.refetch(change)

    expect(rebuilt(before, after)).toEqual(expected)
    for (const habit of after.topLevelHabits) expect(habit).toBe(after.habitsById.get(habit.id))
    expect(after.childrenByParent.get('third')).toBe(before.childrenByParent.get('third'))
    list.close()
  })

})

it('rebuilds only a child without a server overdue flag when the day changes', () => {
  vi.useFakeTimers({ now: new Date('2026-03-10T12:00:00Z') })
  const select = createHabitQueryNormalizer()
  const items = [createMockHabitScheduleItem({ id: 'parent', children: [
    createMockHabitScheduleChild({ id: 'flagged', isOverdue: false }),
    createMockHabitScheduleChild({ id: 'unflagged', isOverdue: undefined, frequencyUnit: null, dueDate: '2026-03-10' }),
  ] })]
  const before = select(items)
  expect(before.habitsById.get('unflagged')!.isOverdue).toBe(false)

  vi.setSystemTime(new Date('2026-03-11T12:00:00Z'))
  const after = select(items)

  expect(rebuilt(before, after)).toEqual(['unflagged'])
  expect(after.habitsById.get('unflagged')!.isOverdue).toBe(true)
})

describe('readers of the same habit list', () => {
  it.each([10, 1000])('a screen that opens builds no habit again with %i habits', (count) => {
    const reads = { count: 0 }
    const items = Array.from({ length: count }, (_, position) => {
      const item = createMockHabitScheduleItem({ id: `habit-${position}`, position })
      return new Proxy(item, { ownKeys: (target) => { reads.count += 1; return Reflect.ownKeys(target) } })
    })
    const first = createHabitQueryNormalizer()(items)
    reads.count = 0
    expect(createHabitQueryNormalizer()(items)).toBe(first)
    expect(reads.count).toBe(0)
  })

  it('each reader keeps the object of a habit that did not change', () => {
    const before = makeList()
    const after = [{ ...before[0]!, title: 'After' }, before[1]!, before[2]!]
    const [first, second] = [createHabitQueryNormalizer(), createHabitQueryNormalizer()]
    const kept = first(before).habitsById.get('second')
    expect(second(before).habitsById.get('second')).toBe(kept)
    expect(first(after)).toBe(second(after))
    expect(second(after).habitsById.get('second')).toBe(kept)
    expect(second(after).habitsById.get('first')!.title).toBe('After')
  })

  it('a reader with other data before keeps its own objects', () => {
    const list = makeList()
    const copy = answer(list)
    const [first, second] = [createHabitQueryNormalizer(), createHabitQueryNormalizer()]
    first(list)
    const kept = second(copy).habitsById.get('third')
    const next = [{ ...copy[0]!, title: 'After' }, copy[1]!, copy[2]!]
    first(next)
    expect(second(next).habitsById.get('third')).toBe(kept)
  })
})
