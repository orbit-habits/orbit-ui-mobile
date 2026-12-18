import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'

const suggest = vi.hoisted(() => vi.fn())
const idle = vi.hoisted(() => () => ({ isPending: false, mutateAsync: vi.fn() }))
let currentForm!: import('@/hooks/use-habit-form').HabitFormHelpers

vi.mock('@/components/habits/habit-form-fields', async (original) => {
  const actual = await original<typeof import('@/components/habits/habit-form-fields')>()
  return { HabitFormFields: (props: React.ComponentProps<typeof actual.HabitFormFields>) => { currentForm = props.formHelpers; return <actual.HabitFormFields {...props} /> } }
})
vi.mock('@/hooks/use-create-habit', () => ({ useCreateHabit: idle }))
vi.mock('@/hooks/use-create-sub-habit', () => ({ useCreateSubHabit: idle }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ isPending: false, mutateAsync: suggest }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: idle }))
vi.mock('@/hooks/use-profile', () => ({ useHasProAccess: () => true, useProfile: () => ({ profile: { hasProAccess: true, timeZone: 'UTC', weekStartDay: 1 } }) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { limits: { maxHabitDepth: 5 }, features: {} } }) }))
vi.mock('@/hooks/use-tags', () => ({ useTags: () => ({ tags: [] }), useSuggestTags: idle, useCreateTag: idle, useUpdateTag: idle, useDeleteTag: idle, useAssignTags: idle }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: () => ({ toggleReminder: vi.fn(), showNotice: false, openSettings: vi.fn() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-checklist-templates', () => ({ useChecklistTemplates: () => ({ data: [] }), useCreateChecklistTemplate: idle, useDeleteChecklistTemplate: idle }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn().mockResolvedValue([]) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('expo-router', () => ({ useIsFocused: () => true, useFocusEffect: () => {}, usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))
const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')

const answer = { emoji: '📚', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }
let tree: ReactTestRenderer

const control = (label: string, type = 'Pressable'): ReactTestInstance => tree.root.findAll((node) => String(node.type) === type && String(node.props.accessibilityLabel).split(', ')[0] === label)[0]!
const settle = (change: () => void) => act(() => { change(); return Promise.resolve() })
const press = (label: string) => settle(() => { (control(label).props.onPress as () => void)() })
const emojiWellProposed = () => tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'habit-emoji-well')[0]!.props['data-proposed']

async function askWithoutRepeat() {
  let release!: (value: typeof answer) => void
  suggest.mockReturnValueOnce(new Promise<typeof answer>((resolve) => { release = resolve }))
  await settle(() => { tree = create(<QueryClientProvider client={new QueryClient()}><CreateHabitModal open onClose={vi.fn()} initialTitle="Read" /></QueryClientProvider>) })
  await press('habits.form.typeHabit')
  await settle(() => { currentForm.setOneTime() })
  await press('habits.form.askAstra')
  return () => settle(() => { release(answer) })
}

describe('create form against a late answer of Orbit', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('keeps 2 times a week, leaves it unmarked and fills the untouched emoji', async () => {
    const release = await askWithoutRepeat()
    await press('habits.form.timesPerUnit')
    await settle(() => { (control('habits.form.timesCount', 'TextInput').props.onChangeText as (value: string) => void)('2') })
    await release()

    expect(currentForm.form.getValues()).toMatchObject({ isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 2, emoji: '📚' })
    expect(control('habits.form.timesPerUnit').props.accessibilityState).toEqual(expect.objectContaining({ checked: true }))
    expect(tree.root.findAll((node) => String(node.type) === 'View' && String(node.props.testID).startsWith('proposed-'))).toHaveLength(0)
    expect(emojiWellProposed()).toBe(true)
  })

  it('keeps the emoji picked while the answer is open until the person asks Orbit for one', async () => {
    const release = await askWithoutRepeat()
    await press('habits.form.emojiOpenPicker')
    await press('habits.form.emoji: 🏃')
    await release()

    expect(currentForm.form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, emoji: '🏃' })
    expect(emojiWellProposed()).toBeUndefined()

    suggest.mockResolvedValueOnce(answer)
    await press('habits.form.suggestEmoji')
    expect(currentForm.form.getValues('emoji')).toBe('📚')
  })
})
