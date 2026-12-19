import React, { Profiler } from 'react'
import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { asyncStorageMap, installHabitHookHarness, makeHabitPage } from '@/__tests__/support/habit-hook-harness'
// WHY: the harness registers the storage double, so this import must follow it https://vitest.dev/api/vi.html#vi-mock
import AsyncStorage from '@react-native-async-storage/async-storage'
import { ChatComposerProvider } from '@/components/chat/chat-composer-provider'
import { setAccountId } from '@/lib/account-scope'
import { writeShowGeneralOnToday } from '@/lib/show-general-on-today-storage'

vi.hoisted(() => {
  const { expo } = globalThis as unknown as { expo: { modules: Record<string, object> } }
  expo.modules = new Proxy(expo.modules, { get: (modules, name: string) => modules[name] ?? (modules[name] = {}) })
})
vi.mock('@siteed/audio-studio', () => ({ AudioStudioModule: {}, useAudioRecorder: () => ({ isRecording: false, stopRecording: vi.fn(), startRecording: vi.fn() }) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('react-native-marked', () => ({ default: () => null, Renderer: class {}, MarkedTokenizer: class {} }))
vi.mock('expo/fetch', () => ({ fetch: (url: string, init: RequestInit) => fetch(url, init) }))

const PREFERENCE_KEY = 'orbit_show_general_on_today'
const harness = installHabitHookHarness()

async function mount() {
  harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage([])))
  const onRender = vi.fn()
  const provider = (pathname: string) => (
    <QueryClientProvider client={harness.queryClient}>
      <Profiler id="composer" onRender={onRender}>
        <ChatComposerProvider isOnline offlineTitle="" pathname={pathname} today="2026-09-12" totalHabitCount={1}>
          {null}
        </ChatComposerProvider>
      </Profiler>
    </QueryClientProvider>
  )
  let tree!: ReturnType<typeof create>
  await act(() => { tree = create(provider('/')) })
  await settle()
  return { onRender, goTo: (pathname: string) => act(() => { tree.update(provider(pathname)) }), unmount: () => act(() => { tree.unmount() }) }
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
const habitSearches = () => harness.requests.filter((request) => request.path === API.habits.list).map((request) => request.search)

it('reads once across 3 route changes and adds no render', async () => {
  const getItem = vi.spyOn(AsyncStorage, 'getItem')
  const composer = await mount()
  composer.onRender.mockClear()
  for (const pathname of ['/support', '/preferences', '/about']) await composer.goTo(pathname)
  await settle()
  expect(getItem.mock.calls.filter(([key]) => key.startsWith(PREFERENCE_KEY))).toHaveLength(1)
  expect(composer.onRender).toHaveBeenCalledTimes(3)
  getItem.mockRestore()
  await composer.unmount()
})

it('gives a changed setting to the composer with no restart', async () => {
  const composer = await mount()
  expect(habitSearches().join()).not.toContain('includeGeneral')
  await act(() => writeShowGeneralOnToday(true))
  await settle()
  expect(habitSearches().at(-1)).toContain('includeGeneral=true')
  await composer.unmount()
})

it('reads the value of the new account after an account change', async () => {
  asyncStorageMap.set(`${PREFERENCE_KEY}:user-1`, 'true')
  const getItem = vi.spyOn(AsyncStorage, 'getItem')
  const composer = await mount()
  expect(habitSearches().at(-1)).toContain('includeGeneral=true')
  harness.queryClient.clear()
  await act(() => { setAccountId('user-2') })
  await composer.goTo('/support')
  await settle()
  expect(habitSearches().at(-1)).not.toContain('includeGeneral')
  expect(getItem.mock.calls.map(([key]) => key).filter((key) => key.startsWith(PREFERENCE_KEY)).at(-1)).toBe(`${PREFERENCE_KEY}:user-2`)
  getItem.mockRestore()
  await composer.unmount()
})

it('gives false to the composer when the read of the current account fails', async () => {
  asyncStorageMap.set(`${PREFERENCE_KEY}:user-1`, 'true')
  const read = AsyncStorage.getItem
  const getItem = vi.spyOn(AsyncStorage, 'getItem').mockImplementation((key) =>
    key === `${PREFERENCE_KEY}:user-1` ? Promise.reject(new Error('storage unavailable')) : read(key))
  const unhandled = vi.fn()
  process.on('unhandledRejection', unhandled)
  const composer = await mount()
  expect(habitSearches().length).toBeGreaterThan(0)
  expect(habitSearches().join()).not.toContain('includeGeneral')
  expect(unhandled).not.toHaveBeenCalled()
  process.off('unhandledRejection', unhandled)
  getItem.mockRestore()
  await composer.unmount()
})
