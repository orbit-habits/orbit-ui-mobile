import React from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { ChatComposerProvider } from '@/components/chat/chat-composer-provider'
import { setAccountId } from '@/lib/account-scope'
import { writeShowGeneralOnToday } from '@/lib/show-general-on-today-storage'

const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => {
  const values = new Map<string, string>()
  return {
    values,
    getItem: vi.fn((key: string) => Promise.resolve(values.get(key) ?? null)),
    includeGeneral: [] as (boolean | undefined)[],
  }
})

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: mocks.getItem,
    setItem: (key: string, value: string) => Promise.resolve(void mocks.values.set(key, value)),
  },
}))
vi.mock('@/hooks/use-chat-composer', () => ({
  useChatComposer: ({ includeGeneral }: { includeGeneral?: boolean }) => {
    mocks.includeGeneral.push(includeGeneral)
    return null
  },
}))
vi.mock('@/components/chat/conversation', () => ({ AstraConversation: () => null }))
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))

function provider(pathname: string) {
  return (
    <ChatComposerProvider isOnline offlineTitle="" pathname={pathname} today="2026-04-08" totalHabitCount={1}>
      {null}
    </ChatComposerProvider>
  )
}

async function mount() {
  let tree!: import('react-test-renderer').ReactTestRenderer
  await TestRenderer.act(() => { tree = TestRenderer.create(provider('/')) })
  return tree
}

beforeEach(() => {
  mocks.values.clear()
  mocks.getItem.mockClear()
  mocks.includeGeneral.length = 0
  setAccountId('account-a')
})

it('reads once across 3 route changes and adds no render', async () => {
  const tree = await mount()
  mocks.includeGeneral.length = 0
  for (const pathname of ['/progress', '/calendar', '/']) {
    await TestRenderer.act(() => { tree.update(provider(pathname)) })
  }
  expect(mocks.getItem).toHaveBeenCalledTimes(1)
  expect(mocks.includeGeneral).toHaveLength(3)
  await TestRenderer.act(() => { tree.unmount() })
})

it('gives a changed setting to the composer with no restart', async () => {
  const tree = await mount()
  expect(mocks.includeGeneral.at(-1)).toBe(false)
  await TestRenderer.act(() => writeShowGeneralOnToday(true))
  expect(mocks.includeGeneral.at(-1)).toBe(true)
  await TestRenderer.act(() => { tree.unmount() })
})

it('reads the value of the new account after an account change', async () => {
  mocks.values.set('orbit_show_general_on_today:account-a', 'true')
  const tree = await mount()
  expect(mocks.includeGeneral.at(-1)).toBe(true)
  await TestRenderer.act(() => { setAccountId('account-b') })
  expect(mocks.includeGeneral.at(-1)).toBe(false)
  expect(mocks.getItem).toHaveBeenLastCalledWith('orbit_show_general_on_today:account-b')
  await TestRenderer.act(() => { tree.unmount() })
})
