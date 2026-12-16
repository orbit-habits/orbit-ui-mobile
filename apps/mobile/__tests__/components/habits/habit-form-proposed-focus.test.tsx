import { useRef, useState } from 'react'
import { StyleSheet, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { HabitFormProposal } from '@orbit/shared/utils'
import { HabitFormFields } from '@/components/habits/habit-form-fields'
import { SubHabitEditor } from '@/components/habits/create-habit-modal/sub-habit-editor'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { createTokensV2 } from '@/lib/theme'
import { __focusHost, __getFocusedNativeTag, __getNativeHost, __setTouchMode } from '@/test-mocks/react-native'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const routes: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile({ hasProAccess: true, timeZone: 'UTC' }),
  [API.tags.list]: () => [],
}

function stubApi() {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const respond = routes[path]
    return respond ? Promise.resolve(Response.json(respond())) : Promise.reject(new Error(`Unexpected request: ${path}`))
  })
}

const SUB_HABIT_PROPOSAL: HabitFormProposal = { setup: false, checklist: false, subHabits: true, checklistItems: 0, subHabitItems: 1 }
const emptyStyles = { subHabitsSection: {}, subHabitsList: {}, subHabitRow: {}, subHabitIndex: {}, subHabitInput: {}, subHabitRemoveButton: {}, addSubHabitButton: {}, addSubHabitText: {} }

function SubHabitHarness({ mode }: Readonly<{ mode: 'section' | 'granular' }>) {
  const helpers = useHabitForm({ initialData: { itemType: 'habit', title: 'Build routine', dueDate: '2026-09-02' } })
  const tags = useTagSelection()
  const [value, setValue] = useState('Proposed step')
  const resolveRef = useRef(() => {})
  const editor = (count: number) => (
    <SubHabitEditor
      subHabits={[{ id: 'sub-1', value }]}
      proposedItemCount={count}
      onUpdateSubHabit={(_id, next) => { resolveRef.current(); setValue(next) }}
      onRemoveSubHabit={vi.fn()}
      onAddSubHabit={vi.fn()}
      tokens={createTokensV2('purple', 'dark')}
      styles={emptyStyles}
    />
  )
  return (
    <HabitFormFields
      formHelpers={helpers}
      tags={tags}
      selectedGoalIds={[]}
      atGoalLimit={false}
      onToggleGoal={vi.fn()}
      onUpgrade={vi.fn()}
      reminderTimes={[]}
      onReminderTimesChange={vi.fn()}
      onSuggestSetup={() => SUB_HABIT_PROPOSAL}
      onResolveSubHabitProposalReady={(resolve) => { resolveRef.current = resolve }}
      defaultExpanded
    >
      {mode === 'granular' ? editor : editor(0)}
    </HabitFormFields>
  )
}

describe('HabitFormFields proposed sub-habit focus on mobile', () => {
  beforeEach(stubApi)

  it.each(['section', 'granular'] as const)('keeps the sub-habit field mounted and focused with all typed letters when changing a %s proposal', async (mode) => {
    __setTouchMode(false)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let tree!: ReactTestRenderer
    await act(async () => { tree = create(<QueryClientProvider client={queryClient}><SubHabitHarness mode={mode} /></QueryClientProvider>); await Promise.resolve() })
    try {
      const ask = tree.root.findAll((node) => (node.type as string) === 'Pressable' && typeof node.props.onPress === 'function' && node.findAll((child) => child.props.testID === 'orbit-mascot').length > 0)[0]!
      await act(async () => { (ask.props.onPress as () => void)(); await Promise.resolve() })
      const wrapper = tree.root.findAll((node) => node.props.testID === (mode === 'granular' ? 'proposed-row' : 'proposed-field'))[0]!
      expect(StyleSheet.flatten(wrapper.props.style)).toMatchObject({ borderStyle: 'dashed', borderWidth: 1 })
      const findSubInput = () => tree.root.findAll((node) => (node.type as string) === 'TextInput' && node.props.maxLength === 200 && !node.props.multiline)[0]!
      const input = findSubInput()
      const nativeTag = input.props.__nativeTag as number
      void act(() => { __focusHost(nativeTag); (input.props.onFocus as (() => void) | undefined)?.() })
      let typed = ''
      for (const letter of 'sexta') {
        const focused = __getFocusedNativeTag()
        const host = focused === null ? undefined : __getNativeHost(focused)
        if (!host?.props.onChangeText) break
        typed += letter
        await act(async () => { (host.props.onChangeText as (v: string) => void)(typed); await Promise.resolve() })
      }
      const inputAfter = findSubInput()
      expect([inputAfter === input, __getFocusedNativeTag() === nativeTag, inputAfter.props.value, wrapper.props.testID, StyleSheet.flatten(wrapper.props.style as ViewStyle).borderStyle]).toEqual([true, true, 'sexta', undefined, undefined])
    } finally {
      await act(() => tree.unmount())
      __setTouchMode(true)
    }
  })
})
