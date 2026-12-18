import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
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
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/habits/checklist-templates', () => ({ ChecklistTemplates: () => null }))
vi.mock('@/components/habits/goal-linking-field', () => ({ GoalLinkingField: () => null }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const answer = { emoji: '📚', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }
const click = (element: HTMLElement) => act(async () => { fireEvent.click(element) })
const press = (name: string) => click(screen.getByRole('button', { name }))

async function askWithoutRepeat() {
  let release!: (value: typeof answer) => void
  suggest.mockReturnValueOnce(new Promise<typeof answer>((resolve) => { release = resolve }))
  await act(async () => { render(<QueryClientProvider client={new QueryClient()}><CreateHabitModal open onOpenChange={vi.fn()} initialTitle="Read" /></QueryClientProvider>) })
  await click(screen.getByRole('radio', { name: /^habits.form.typeHabit/ }))
  await act(async () => { currentForm.setOneTime() })
  await press('habits.form.askAstra')
  return () => act(async () => { release(answer) })
}

describe('create form against a late answer of Orbit', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('keeps 2 times a week, leaves it unmarked and fills the untouched emoji', async () => {
    const release = await askWithoutRepeat()
    await click(screen.getByRole('radio', { name: 'habits.form.timesPerUnit' }))
    await act(async () => { fireEvent.change(screen.getByRole('spinbutton', { name: 'habits.form.timesCount' }), { target: { value: '2' } }) })
    await release()

    expect(currentForm.form.getValues()).toMatchObject({ isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 2, emoji: '📚' })
    expect(screen.getByRole('spinbutton', { name: 'habits.form.timesCount' }).closest('[data-proposed]')).toBeNull()
    expect(document.querySelector('[data-emoji-well]')).toHaveAttribute('data-proposed')
  })

  it('keeps the emoji picked while the answer is open until the person asks Orbit for one', async () => {
    const release = await askWithoutRepeat()
    await press('habits.form.emojiOpenPicker')
    await click(screen.getAllByRole('option', { name: 'habits.form.emoji: 🏃' })[0]!)
    await release()

    expect(currentForm.form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, emoji: '🏃' })
    expect(document.querySelector('[data-emoji-well]')).not.toHaveAttribute('data-proposed')

    suggest.mockResolvedValueOnce(answer)
    await press('habits.form.suggestEmoji')
    expect(currentForm.form.getValues('emoji')).toBe('📚')
  })
})
