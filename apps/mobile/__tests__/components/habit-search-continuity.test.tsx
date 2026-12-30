import React from 'react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nextProvider } from 'react-i18next'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { habitListQueryFilters } from '@orbit/shared/utils'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { createHabitViewSearchField } from '@orbit/shared/hooks'
import { createStore } from 'zustand'
import SearchScreen from '@/app/search'
import { HabitList } from '@/components/habit-list'
import { SceneSlot } from '@/components/kit/scene-slot'
import { ListFilter } from '@/components/today/today-top'
import { i18n } from '@/lib/i18n'
import { useUIStore } from '@/stores/ui-store'
import { __emitKeyboardEvent } from '@/test-mocks/react-native'

vi.unmock('react-i18next')
vi.mock('expo-device', () => ({ isDevice: false }))
vi.mock('expo', async (original) => ({ ...await original<typeof import('expo')>(), isRunningInExpoGo: () => true }))

let tree: ReactTestRenderer | undefined
let client: QueryClient

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  onlineManager.setOnline(false)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  await i18n.changeLanguage('en')
})

afterEach(async () => {
  if (tree) await act(() => tree!.unmount())
  client.clear()
  onlineManager.setOnline(true)
  __emitKeyboardEvent('keyboardDidHide')
  useUIStore.getState().setFilters({ frequencyUnit: undefined })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function render(child: React.ReactNode) {
  await act(() => {
    tree = create(<QueryClientProvider client={client}><I18nextProvider i18n={i18n}>{child}</I18nextProvider></QueryClientProvider>)
  })
}

it('keeps the old search rows and their match words until the new answer arrives', async () => {
  const read = createMockHabitScheduleItem({
    title: 'Walk home', searchMatches: [{ field: 'title', value: null }],
  })
  const key = (search: string) => habitKeys.search({ search, page: 1, pageSize: 20 })
  client.setQueryData(key('Walk'), { items: [read], page: 1, pageSize: 20, totalCount: 1, totalPages: 1 })
  await render(<SearchScreen />)
  const input = tree!.root.findAll((node) => String(node.type) === 'TextInput')[0]!
  const type = async (text: string) => {
    await act(() => (input.props.onChangeText as (value: string) => void)(text))
    await act(() => { vi.advanceTimersByTime(300) })
  }
  const row = () => tree!.root.findAll((node) => String(node.type) === 'Pressable' && node.props.testID === 'search-result-row')[0]
  await type('Walk')
  const old = row()?.props.accessibilityLabel
  expect(old).toContain('Walk home')
  await type('Walk home tomorrow')
  expect(row()?.props.accessibilityLabel).toBe(old)
  await act(() => {
    client.setQueryData(key('Walk home tomorrow'), { items: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 1 })
  })
  await act(async () => { await vi.advanceTimersByTimeAsync(10) })
  expect(row()).toBeUndefined()
})

it('hides the home scene while the list keyboard is open and restores it after it closes', async () => {
  const filters = { isGeneral: true }
  client.setQueryData(habitKeys.list(habitListQueryFilters(filters, false)), [
    createMockHabitScheduleItem({ title: 'Walk home', frequencyUnit: null, isGeneral: true }),
  ])
  await render(<HabitList view="general" filters={filters} showCompleted={false} searchQuery="Walk" onCreatePress={() => {}} />)
  const home = () => tree!.root.findAllByType(SceneSlot).some((node) => (node.props.scene as SceneSpec | undefined)?.act === 'home')
  expect(home()).toBe(true)
  await act(() => __emitKeyboardEvent('keyboardDidShow'))
  expect(home()).toBe(false)
  await act(() => __emitKeyboardEvent('keyboardDidHide'))
  expect(home()).toBe(true)
})

it('clears the visible frequency with one press and requests focus for the field', async () => {
  const field = createHabitViewSearchField('all', createStore)
  useUIStore.getState().setFilters({ frequencyUnit: 'Week' })
  await render(<ListFilter field={field} />)
  const weekly = () => tree!.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Clear filter: Weekly')[0]
  expect(weekly()).toBeDefined()
  await act(() => (weekly()!.props.onPress as () => void)())
  expect(weekly()).toBeUndefined()
  expect(useUIStore.getState().activeFilters.frequencyUnit).toBeUndefined()
  expect(field.store.getState().focusRequest).toBe(1)
})
