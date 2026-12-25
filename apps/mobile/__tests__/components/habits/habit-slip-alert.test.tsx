import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { installHabitHookHarness } from '@/__tests__/support/habit-hook-harness'
import { HabitDetailFields } from '@/components/habits/habit-detail-fields'
import { ListRow } from '@/components/ui/list-row'
import { useAppToastStore } from '@/stores/app-toast-store'

vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => undefined }, useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))

const harness = installHabitHookHarness()
let tree: ReactTestRenderer | undefined
afterEach(async () => { await act(() => tree?.unmount()); tree = undefined })

it('says that the slip alert was not saved', async () => {
  const habit = createMockHabit({ id: 'habit-1', isBadHabit: true, slipAlertEnabled: false })
  harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', hasProAccess: true }))
  harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => Response.json({ error: 'No' }, { status: 500 }))
  await act(() => { tree = create(<QueryClientProvider client={harness.queryClient}><HabitDetailFields habit={habit} onEdit={() => {}} /></QueryClientProvider>) })
  const row = tree!.root.findAllByType(ListRow).find((item) => item.props.title === 'habits.detail.slipAlert')!

  await act(() => { (row.props.toggle as { onChange: (next: boolean) => void }).onChange(true) })

  await vi.waitFor(() => expect(JSON.stringify(useAppToastStore.getState())).toContain('errors.updateHabit'))
  expect(harness.requests.some((request) => request.method === 'PUT')).toBe(true)
})
