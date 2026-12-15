import { useRef, useState } from 'react'
import { StyleSheet, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { HabitFormProposal } from '@orbit/shared/utils'
import { HabitFormFields } from '@/components/habits/habit-form-fields'
import { SubHabitEditor } from '@/components/habits/create-habit-modal/sub-habit-editor'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { createTokensV2 } from '@/lib/theme'
import { __focusHost, __getFocusedNativeTag, __getNativeHost, __setTouchMode } from '@/test-mocks/react-native'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: false, openSettings: vi.fn() }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-profile', () => ({
  useHasProAccess: () => true,
  useProfile: () => ({ profile: { timeZone: 'UTC', hasProAccess: true, aiMessagesUsed: 0, aiMessagesLimit: 5 } }),
}))
vi.mock('@/hooks/use-tags', () => ({
  useSuggestTags: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useTags: () => ({ tags: [] }),
  useCreateTag: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateTag: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeleteTag: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock('@/components/habits/checklist-templates', () => ({ ChecklistTemplates: () => null }))
vi.mock('@/components/habits/goal-linking-field', () => ({ GoalLinkingField: () => null }))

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
  it.each(['section', 'granular'] as const)('keeps the sub-habit field mounted and focused with all typed letters when changing a %s proposal', async (mode) => {
    __setTouchMode(false)
    let tree!: ReactTestRenderer
    await act(async () => { tree = create(<SubHabitHarness mode={mode} />); await Promise.resolve() })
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
