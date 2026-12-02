import React from 'react'
import { StyleSheet, View, type TextStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { testI18n } from '@/__tests__/support/i18n'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'

const mocks = vi.hoisted((): { language: 'pt-BR' | 'en' } => ({ language: 'pt-BR' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/motion')>()), usePrefersReducedMotion: () => true }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: vi.fn() }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC', uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5 } }), useHasProAccess: () => true }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: false }) }))
vi.mock('@/components/habits/goal-linking-field', () => ({ useLinkableGoals: () => ({ data: [], isSuccess: true, isLoading: false, isError: false, refetch: vi.fn() }) }))
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))
vi.mock('@/hooks/use-checklist-templates', () => ({ useChecklistTemplates: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }), useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }), useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }) }))
vi.mock('@/hooks/use-tags', () => ({ useTags: () => ({ tags: [] }), useSuggestTags: () => ({ mutateAsync: vi.fn(), isPending: false }), useCreateTag: () => ({ mutateAsync: vi.fn(), isPending: false }), useUpdateTag: () => ({ mutateAsync: vi.fn(), isPending: false }), useDeleteTag: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({ data: undefined }) }))
vi.mock('@/hooks/use-astra-allowance-copy', () => ({ useAstraAllowanceCopy: () => (key: string) => key }))

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

type Tree = ReactTestRenderer & { toJSON: () => Parameters<typeof measureProfileRow>[0] }
const HEIGHT = 915
const LONG_HABIT = 'Beber dois litros de água antes do almoço'
const wordCount = (label: string) => label.trim().split(/\s+/).length
let tree: Tree | null = null

afterEach(async () => {
  if (tree) await act(() => tree!.unmount())
  tree = null
  __setWindowDimensions({ width: 412, height: HEIGHT, scale: 1, fontScale: 1 })
})

function SummaryFlow({ title, itemType, createLabel }: Readonly<{ title: string; itemType: 'task' | 'habit'; createLabel: string }>) {
  const task = itemType === 'task'
  const formHelpers = useHabitForm({
    initialData: {
      title, itemType, frequencyUnit: task ? null : 'Day', frequencyQuantity: task ? null : 1,
      dueDate: '2026-12-01', dueTime: '08:00', dueEndTime: task ? '' : '09:00', reminderEnabled: !task,
    },
  })
  const tags = useTagSelection()
  const fields: GuidedHabitFields = { tags, selectedGoalIds: [], atGoalLimit: false, onToggleGoal: vi.fn(), reminderTimes: [0, 15], onReminderTimesChange: vi.fn(), onUpgrade: vi.fn() }
  return <GuidedHabitFlow mode="edit" formHelpers={formHelpers} fields={fields} lockedGeneral={null} fromConversation={false} pending={false} saveError={null} createLabel={createLabel} onSubmit={vi.fn()} onClose={vi.fn()} />
}

async function measureSummary(width: number, title: string, itemType: 'task' | 'habit', createLabel: string) {
  __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
  await act(() => { tree = create(<View style={{ width, height: HEIGHT }}><SummaryFlow title={title} itemType={itemType} createLabel={createLabel} /></View>) as Tree })
  const natural = measureProfileRow(tree!.toJSON(), 4000, 1)
  for (const node of tree!.root.findAll((item) => (String(item.type) === 'Text' || String(item.type) === 'View') && typeof item.props.onLayout === 'function')) {
    const measured = String(node.type) === 'Text' ? natural.texts.find((text) => text.label === String(node.props.children))?.width ?? 0 : 16
    await act(() => { (node.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: measured, height: 20 } } }) })
  }
  const fonts = tree!.root.findAll((node) => String(node.type) === 'Text').map((node) => String((StyleSheet.flatten(node.props.style) as TextStyle | undefined)?.fontFamily ?? ''))
  return { fonts, ...measureProfileRow(tree!.toJSON(), width, 1) }
}

describe.each(['pt-BR', 'en'] as const)('guided habit summary geometry in Yoga (%s)', (locale) => {
  const copy = locale === 'en' ? en : ptBR
  const flow = copy.habits.flow

  it.each([
    [320, 't', 'task'],
    [320, LONG_HABIT, 'habit'],
    [412, 't', 'task'],
    [412, LONG_HABIT, 'habit'],
  ] as const)('keeps every icon chip on one line, zero labels wrapped and the title at full card width at %i dp (%s)', async (width, title, itemType) => {
    mocks.language = locale
    for (const label of [flow.summary.title, flow.summary.type, flow.summary.when, flow.summary.time, flow.summary.duration, flow.summary.reminder, flow.summary.emoji, flow.more]) {
      expect(wordCount(label), label).toBeLessThanOrEqual(2)
    }
    const geometry = await measureSummary(width, title, itemType, flow.continue)
    expect(geometry.fonts.filter((font) => /mono/i.test(font))).toEqual([])
    expect(geometry.boxes.filter((box) => box.testID === 'question-row')).toEqual([])
    expect(geometry.parts.filter((part) => part.slot.startsWith('list-row-'))).toEqual([])

    const card = geometry.boxes.find((box) => box.testID === 'summary-card')!
    expect(card).toBeDefined()
    const cardInnerLeft = card.left + 16
    const cardInnerRight = card.right - 16
    const cardInnerWidth = card.width - 32

    const titleControl = geometry.controls.find((control) => control.accessibilityLabel === `${flow.summary.title}, ${title}`)!
    expect(titleControl).toMatchObject({ left: cardInnerLeft, right: cardInnerRight, width: cardInnerWidth })
    const cardControls = geometry.controls.filter((control) => control.top >= card.top && control.bottom <= card.bottom && control !== titleControl)
    expect(cardControls.filter((control) => control.bottom > titleControl.top && control.top < titleControl.bottom)).toEqual([])

    const titleText = geometry.texts.find((text) => text.label === title && text.top >= titleControl.top && text.bottom <= titleControl.bottom)!
    expect(titleText).toMatchObject({ width: cardInnerWidth, clipped: false })
    if (title === LONG_HABIT && width === 320) expect(titleText.lines).toBeGreaterThan(1)

    const chips = cardControls.filter((control) => control.top >= titleControl.bottom)
    expect(chips).toHaveLength(5)
    for (const chip of chips) {
      expect(wordCount((chip.accessibilityLabel ?? '').split(', ')[0] ?? '')).toBeLessThanOrEqual(2)
      expect(chip.height).toBe(TOUCH_TARGET_MIN)
      expect(chip.left).toBeGreaterThanOrEqual(cardInnerLeft)
      expect(chip.right).toBeLessThanOrEqual(cardInnerRight)
      const chipText = geometry.texts.find((text) => text.top >= chip.top && text.bottom <= chip.bottom && text.left >= chip.left && text.right <= chip.right)!
      expect(chipText, chip.accessibilityLabel).toMatchObject({ lines: 1, clipped: false })
      expect(chipText.left - chip.left, chip.accessibilityLabel).toBeGreaterThanOrEqual(40)
      expect(chip.right - chipText.right, chip.accessibilityLabel).toBeGreaterThanOrEqual(16)
    }

    const appLabels = geometry.texts.filter((text) => text.label.length > 0 && text.label !== title && text.label !== flow.confirm.line)
    for (const label of appLabels) expect(label, label.label).toMatchObject({ lines: 1, clipped: false })
  })
})
