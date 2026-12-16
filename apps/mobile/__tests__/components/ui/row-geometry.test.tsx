import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, StyleSheet, View } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BUTTON_SIZES } from '@orbit/shared/theme'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { buildClockFormatOptions, buildWeekStartOptions } from '@orbit/shared/utils'
import { ListRow } from '@/components/ui/list-row'
import { Badge } from '@/components/ui/badge'
import { CheckRow } from '@/components/ui/check-row'
import { DateRow } from '@/components/ui/date-row'
import { RadioRow } from '@/components/ui/select-check'
import { HabitFormFields } from '@/components/habits/habit-form-fields'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import type { TagSelectionState } from '@/hooks/use-tag-selection'
import { HabitDetailFields } from '@/components/habits/habit-detail-fields'
import { ProfileAstraContent } from '@/app/(tabs)/profile/_components/profile-astra-content'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import { QuestionRow } from '@/components/ui/question-row'
import { PickerRow } from '@/components/ui/picker-row'
import { PersonalText } from '@/components/ui/personal-text'
import { SettingsGroup } from '@/components/ui/settings-group'
import { OptionCard } from '@/components/ui/option-card'
import { Chip } from '@/components/ui/chip'
import { PillButton } from '@/components/ui/pill-button'
import { ProBadge } from '@/components/ui/pro-badge'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createTokensV2 } from '@/lib/theme'
import { measureProfileRow } from '../../support/profile-row-geometry'
import { measureInteractionFills } from '../../support/interaction-fill-geometry'

vi.mock('react-i18next', async (importOriginal) => ({ ...await importOriginal<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key === 'common.proBadge' || key === 'habits.detail.proGate' ? 'Pro' : key, i18n: { language: 'en' } }) }))
vi.mock('react-hook-form', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-hook-form')>(),
  useController: () => ({ field: { ref: vi.fn() } }),
  useWatch: ({ control, name }: { control: { values: Record<string, unknown> }; name: string }) => control.values[name],
}))
vi.mock('@/hooks/use-push-notifications', () => ({ usePushNotifications: () => ({ isSupported: true, permissionStatus: 'granted', permissionCanAskAgain: true, requestPermissionOutcome: vi.fn() }) }))
vi.mock('@/components/profile/profile-api-keys', () => ({ ProfileApiKeys: () => null }))
vi.mock('@/components/ui/time-field', () => ({ TimeField: () => null }))
vi.mock('@/components/ui/date-field', () => ({ DateField: () => null }))
vi.mock('@/components/habits/habit-checklist', () => ({ HabitChecklist: () => null }))
vi.mock('expo-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useLocalSearchParams: () => ({}),
}))
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))
vi.mock('@/components/ui/bottom-sheet-app-text-input', () => ({ BottomSheetAppTextInput: () => null }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-profile', () => ({ useHasProAccess: () => false, useProfile: () => ({ profile: createMockProfile() }) }))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn().mockResolvedValue([]) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/hooks/use-tags', () => ({ useSuggestTags: () => ({ isPending: false, mutateAsync: vi.fn() }), useTags: () => ({ tags: [] }), useCreateTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useUpdateTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useDeleteTag: () => ({ isPending: false, mutateAsync: vi.fn() }), useAssignTags: () => ({ isPending: false, mutateAsync: vi.fn() }) }))
vi.mock('@/hooks/use-checklist-templates', () => ({ useChecklistTemplates: () => ({ data: [], isLoading: false }), useCreateChecklistTemplate: () => ({ mutateAsync: vi.fn(), isPending: false }), useDeleteChecklistTemplate: () => ({ mutateAsync: vi.fn(), isPending: false }) }))

type Tree = ReactTestRenderer & { toJSON: () => Parameters<typeof measureProfileRow>[0] }
const matrix = [412, 840].flatMap((width) => [1, 2].map((scale) => ({ width, scale })))
const tokens = createTokensV2()

function assertRow(host: Parameters<typeof measureProfileRow>[0], width: number, scale: number, column = false) {
  const geometry = measureProfileRow(host, width, scale)
  const part = (slot: string) => geometry.parts.find((item) => item.slot === slot)
  const body = part('list-row-body')!
  const content = part('list-row-content')!
  expect(body).toBeDefined()
  const first = part('list-row-icon') ?? part('list-row-title')!
  const last = part('list-row-chevron') ?? part('list-row-trailing') ?? part('list-row-value') ?? part('list-row-title')!
  expect(first.left - body.left).toBeCloseTo(body.style.position === 'absolute' ? 8 : 16, 1)
  expect(body.right - last.right, JSON.stringify({ body, first, last })).toBeCloseTo(body.style.position === 'absolute' ? 8 : 16, 1)
  expect(content.style.gap).toBe(12)
  expect(body.style.paddingVertical).toBe(12)
  expect(body.style.minHeight).toBe(part('list-row-description') ? 68 : 52)
  if (column) { expect(body.left).toBe(-8); expect(body.right).toBe(width + 8) }
  if (scale === 2) expect(geometry.height).toBeGreaterThan(part('list-row-description') ? 68 : 52)
  for (const item of geometry.parts) {
    expect(item.style.paddingHorizontal).not.toBe(0)
    expect(Number(item.style.marginHorizontal ?? 0)).toBeGreaterThanOrEqual(0)
  }
  const title = part('list-row-title')!
  const description = part('list-row-description')
  if (description) expect(description.top - title.bottom).toBeCloseTo(4, 1)
  const chevron = part('list-row-chevron')
  if (chevron) expect(chevron.width).toBe(24)
  const track = part('switch-track')
  if (track) expect(track).toMatchObject({ width: 48, height: 28 })
  return geometry
}


function assertComposition(host: Parameters<typeof measureProfileRow>[0], width: number, scale: number, inset: number) {
  const geometry = measureProfileRow(host, width, scale)
  const bodies = geometry.parts.filter((part) => part.slot === 'list-row-body')
  expect(bodies.length).toBeGreaterThan(0)
  for (const body of bodies) {
    const start = geometry.parts.indexOf(body)
    const end = geometry.parts.findIndex((part, index) => index > start && part.slot === 'list-row-body')
    const parts = geometry.parts.slice(start + 1, end < 0 ? undefined : end)
    const first = parts.find((part) => part.slot === 'list-row-icon') ?? parts.find((part) => part.slot === 'list-row-title')!
    const last = ['list-row-chevron', 'list-row-trailing', 'list-row-value', 'list-row-title'].map((slot) => parts.find((part) => part.slot === slot)).find(Boolean)!
    expect(first.left - body.left).toBeCloseTo(body.style.position === 'absolute' ? 8 : 16, 1)
    expect(body.right - last.right, JSON.stringify({ body, first, last })).toBeCloseTo(body.style.position === 'absolute' ? 8 : 16, 1)
    expect(first.left).toBeGreaterThanOrEqual(inset)
    expect(body.right).toBeLessThanOrEqual(width)
    for (const part of parts) expect(Number(part.style.marginHorizontal ?? 0)).toBeGreaterThanOrEqual(0)
  }
  return geometry
}

afterEach(() => __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 }))

async function mount(element: React.ReactElement) {
  let tree!: Tree
  await act(() => { tree = create(element) as Tree })
  return tree
}

function createFormHelpers(overrides: Record<string, unknown> = {}): HabitFormHelpers {
  const values: Record<string, unknown> = { title: 'Run', emoji: '', frequencyUnit: null, frequencyQuantity: 3, days: [], isFlexible: false, dueDate: '2026-09-02', dueTime: '', dueEndTime: '', endDate: '', description: '', reminderEnabled: false, scheduledReminders: [], checklistItems: [], isBadHabit: false, slipAlertEnabled: false, ...overrides }
  return {
    form: { watch: (field: string) => values[field], register: vi.fn(), resetField: vi.fn(), clearErrors: vi.fn(), control: { values }, getValues: vi.fn((field?: string) => field ? values[field] : values), setValue: vi.fn((field: string, value: unknown) => { values[field] = value }), formState: { errors: {} } } as unknown as HabitFormHelpers['form'],
    isOneTime: true, isGeneral: false, isFlexible: false, isRecurring: false, showDayPicker: false, showEndDate: true,
    daysList: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((value) => ({ value, label: value.slice(0, 3), accessibleLabel: value })),
    chooseItemType: vi.fn(), validationFocusRequest: 0, registerDateValidation: () => () => {}, resetModeDrafts: vi.fn(),
    backendFieldErrors: {}, backendFocusRequest: 0, backendFocusField: undefined, reportBackendErrors: vi.fn(() => false), clearBackendErrors: vi.fn(),
    frequencyUnits: [], setOneTime: vi.fn(), setRecurring: vi.fn(), setFlexible: vi.fn(), setGeneral: vi.fn(), toggleDay: vi.fn(), formatTimeInput: vi.fn(), formatEndTimeInput: vi.fn(), validateAll: vi.fn(() => null),
  }
}

function createTags(): TagSelectionState {
  return { selectedTagIds: [], atTagLimit: false, tagValidationErrorKey: null, toggleTag: vi.fn(), resetTags: vi.fn(), showNewTag: false, setShowNewTag: vi.fn(), newTagName: '', setNewTagName: vi.fn(), newTagColor: '#C4530F', setNewTagColor: vi.fn(), tagColors: [], createAndSelectTag: vi.fn(), acceptSuggestedTag: vi.fn(), editingTagId: null, editTagName: '', setEditTagName: vi.fn(), editTagColor: '#C4530F', setEditTagColor: vi.fn(), startEditTag: vi.fn(), saveEditTag: vi.fn(), cancelEditTag: vi.fn(), deleteTag: vi.fn() }
}

describe('canonical row geometry in Yoga', () => {
  it.each(['Task', 'Tarefa', 'Habit', 'Hábito'])('balances the actual one-line %s choice', async (label) => {
    for (const width of [320, 412, 840]) {
      for (const selected of [false, true]) {
        for (const disabled of [false, true]) {
          const tree = await mount(<RadioRow label={label} wrapLabel selected={selected} {...(disabled ? { disabled: true as const, reasonScope: 'group' as const } : { disabled: false as const })} onSelect={vi.fn()} />)
          try {
            for (const pressed of [false, true]) {
              const parts = measureInteractionFills(tree.toJSON(), width, pressed)
              const row = parts.find((part) => part.host.props['data-slot'] === 'list-row-body')!
              const text = parts.find((part) => part.host.type === 'Text' && part.host.children?.includes(label))!
              const glyph = parts.find((part) => part.host.props['data-slot'] === 'list-row-trailing')!
              expect(row.height).toBe(52)
              expect(Math.abs((text.top - row.top) - (row.bottom - text.bottom))).toBeLessThanOrEqual(1)
              expect(Math.abs((glyph.top + glyph.bottom) / 2 - (text.top + text.bottom) / 2)).toBeLessThanOrEqual(1)
              expect(text.left - row.left).toBeGreaterThanOrEqual(8)
              expect(row.right - glyph.right).toBeGreaterThanOrEqual(8)
            }
          } finally { await act(() => tree.update(<></>)) }
        }
      }
    }
  })

  it.each([320, 412, 840])('keeps a wrapped radio at its first line at %s with doubled text', async (width) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 2 })
    const label = 'A recurring habit with a long readable choice that grows naturally across multiple lines'
    const tree = await mount(<RadioRow label={label} wrapLabel onSelect={vi.fn()} />)
    try {
      const parts = measureInteractionFills(tree.toJSON(), width, false, 2)
      const row = parts.find((part) => part.host.props['data-slot'] === 'list-row-body')!
      const text = parts.find((part) => part.host.type === 'Text' && part.host.children?.includes(label))!
      const glyph = parts.find((part) => part.host.props['data-slot'] === 'list-row-trailing')!
      expect(text.height).toBeGreaterThan(44.8)
      expect(Math.abs((glyph.top + glyph.bottom) / 2 - (text.top + 22.4))).toBeLessThanOrEqual(1)
      expect(row.bottom - text.bottom).toBeGreaterThanOrEqual(8)
      expect(row.right - glyph.right).toBeGreaterThanOrEqual(8)
    } finally { await act(() => tree.update(<></>)) }
  })

  it.each([{ locale: 'en', words: en }, { locale: 'pt-BR', words: ptBR }] as const)('keeps each ListRow title, description and value whole on one line at 320 in $locale', async ({ words }) => {
    __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale: 1 })
    const titles = [words.profile.analytics.title, words.profile.marketingEmails.title, words.trial.expired.calendarSync]
    for (const placement of [undefined, 'column'] as const) {
      for (const title of titles) {
        const tree = await mount(<ListRow textMode="label" title={title} description="Daily" value="12" placement={placement} onClick={vi.fn()} />)
        try {
          const shown = measureProfileRow(tree.toJSON(), 320, 1).texts
          for (const label of [title, 'Daily', '12']) {
            const text = shown.find((item) => item.label === label)!
            expect(text.lines, `${placement ?? 'inset'} ${label}`).toBe(1)
            expect(text.clipped, `${placement ?? 'inset'} ${label}`).toBe(false)
            expect(text.right, `${placement ?? 'inset'} ${label}`).toBeLessThanOrEqual(320)
          }
        } finally { await act(() => tree.update(<></>)) }
      }
    }
  })

  it('measures canonical title and value geometry without instrumentation', async () => {
    for (const props of [{ title: 'Tags', value: '3' }]) {
      const tree = await mount(<ListRow {...props} onClick={vi.fn()} />)
      try {
        const geometry = measureProfileRow(tree.toJSON(), 412, 1)
        const body = geometry.controls[0]!
        expect(body.height).toBe(52)
        if (props.value) expect(body.right - geometry.texts.find((text) => text.label === '3')!.right).toBeCloseTo(52, 1)
      } finally { await act(() => tree.update(<></>)) }
    }
  })

  it.each(matrix)('measures primitive slots at $width and text scale $scale', async ({ width, scale }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: scale })
    for (const props of [
      { title: 'Details', onClick: vi.fn() },
      { title: 'Tags', value: '3', onClick: vi.fn() },
      { title: 'Analytics', description: 'Share anonymous usage', onClick: vi.fn() },
      { title: 'Notifications', toggle: { checked: true, onChange: vi.fn() } },
      { title: 'Upgrade', trailing: <Badge>Pro</Badge>, onClick: vi.fn() },
    ]) {
      const tree = await mount(<ListRow {...props} />)
      try { assertRow(tree.toJSON(), width, scale) }
      finally { await act(() => tree.update(<></>)) }
    }
    const tree = await mount(<CheckRow label="Family calendar" textMode="personal" checked onChange={vi.fn()} onOpenLabel={vi.fn()} />)
    try {
      const measured = measureProfileRow(tree.toJSON(), width, scale)
      const body = measured.parts.find((part) => part.slot === 'list-row-body')!
      const checkbox = measured.parts.find((part) => part.slot === 'checkbox-box')!
      expect(body.style).toMatchObject({ paddingStart: 16, paddingEnd: 4, paddingVertical: 0, minHeight: 52 })
      const fills = measureInteractionFills(tree.toJSON(), width, false, scale).filter((part) => 'data-press-fill' in part.host.props)
      expect(fills[1]!.left - fills[0]!.right).toBe(8)
      expect(checkbox.left - measured.controls[0]!.right).toBe(16)
      expect(measured.texts[0]!.left - body.left).toBe(16)
      expect(body.right - checkbox.right).toBe(20)
      expect(checkbox).toMatchObject({ width: 24, height: 24 })
      const controls = tree.root.findAll((node) => node.type === Pressable)
      expect(controls).toHaveLength(2)
      expect(controls[1]!.props.hitSlop).toBeUndefined()
      expect(measured.controls.find((control) => control.width === 56)?.height).toBe(56)
    } finally { await act(() => tree.update(<></>)) }
    const date = await mount(<DateRow label="Starts" value="September 2" />)
    try { expect(measureProfileRow(date.toJSON(), width, scale).texts[0]!.left).toBe(0) }
    finally { await act(() => date.update(<></>)) }
  })

  it.each([false, true])('keeps the checkbox graphic inside its personal control fill, checked %s', async (checked) => {
    const tree = await mount(<CheckRow label="Family calendar" textMode="personal" checked={checked} onChange={vi.fn()} onOpenLabel={vi.fn()} />)
    try {
      const control = tree.root.findAll((node) => node.type === Pressable && node.props.accessibilityRole === 'checkbox')[0]!
      const fill = control.findAll((node) => node.type === View && node.props['data-press-fill'] === '')[0]!
      expect(fill.findAll((node) => node.type === View && node.props['data-slot'] === 'checkbox-box')).toHaveLength(1)
      expect(control.props.hitSlop).toBeUndefined()
      const geometry = measureProfileRow(tree.toJSON(), 412, 1)
      const body = geometry.parts.find((part) => part.slot === 'list-row-body')!
      const checkbox = geometry.parts.find((part) => part.slot === 'checkbox-box')!
      expect(body.right - checkbox.right).toBe(20)
    } finally { await act(() => tree.update(<></>)) }
  })

  it.each(matrix)('measures the owning habit form, detail fields and profile compositions at $width and scale $scale', async ({ width, scale }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: scale })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const form = await mount(<QueryClientProvider client={queryClient}><View style={{ paddingHorizontal: 16 }}><HabitFormFields defaultExpanded formHelpers={createFormHelpers({ isBadHabit: true })} tags={createTags()} selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={vi.fn()} onUpgrade={vi.fn()} reminderTimes={[]} onReminderTimesChange={vi.fn()} /></View></QueryClientProvider>)
    try {
      const rows = form.root.findAll((node) => node.type === ListRow)
      for (const title of ['fewerDetails', 'habitTypeAvoid', 'tags', 'goals', 'useTemplate', 'slipAlert']) {
        const key = `habits.form.${title}`
        expect(rows.some((row) => row.props.title === key), key).toBe(true)
      }
      expect(rows.some((row) => row.props.title === 'common.upgrade')).toBe(false)
      const geometry = assertComposition(form.toJSON(), width, scale, 16)
      const leading = geometry.parts.filter((part) => part.slot === 'list-row-title')
      expect(leading.find((part) => part.left === 56)).toBeDefined()
      const bodies = geometry.parts.filter((part) => part.slot === 'list-row-body')
      expect(bodies.some((body) => body.left === 32)).toBe(true)
      expect(bodies.some((body) => body.left === 24)).toBe(false)
    } finally { await act(() => form.update(<></>)); queryClient.clear() }
    const habit = createMockHabit({ isBadHabit: true })
    const detail = await mount(<QueryClientProvider client={queryClient}><View style={{ paddingHorizontal: 16 }}><HabitDetailFields habit={habit} summary="Every day" /></View></QueryClientProvider>)
    try {
      const rows = detail.root.findAll((node) => node.type === ListRow)
      expect(rows.some((row) => row.props.title === 'habits.detail.schedule' && row.props.readOnly)).toBe(true)
      assertComposition(detail.toJSON(), width, scale, 16)
    } finally { await act(() => detail.update(<></>)); queryClient.clear() }
    const profile = await mount(<QueryClientProvider client={queryClient}><View><ProfileAstraContent profile={createMockProfile({ hasProAccess: true })} patchProfile={vi.fn()} /><PushDevicesRow tokens={tokens} count={1} max={5} currentDeviceRegistered supported loading={false} error={false} permissionStatus="granted" registrationStatus="idle" onToggle={vi.fn()} onOpenSettings={vi.fn()} onRetry={vi.fn()} /></View></QueryClientProvider>)
    try {
      const rows = profile.root.findAll((node) => node.type === ListRow).filter((row) => row.props.toggle)
      expect(rows).toHaveLength(3)
      assertComposition(profile.toJSON(), width, scale, 16)
    } finally { await act(() => profile.update(<></>)); queryClient.clear() }
  })
})

const LOCALES = { en, 'pt-BR': ptBR } as Record<string, unknown>
const message = (locale: string, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], LOCALES[locale]) as string
const QUESTION_KEYS = ['summary.title', 'summary.type', 'more', 'tags.manage', ...['description', 'checklist', 'subHabits', 'avoid', 'slipAlert', 'tags', 'goals', 'endDate', 'parent'].map((id) => `optional.${id}`)].map((key) => `habits.flow.${key}`)

describe('QuestionRow labels at 320 in Yoga with the real fonts', () => {
  it.each(Object.keys(LOCALES))('keeps every QuestionRow question whole on one line, with or without an answer, in %s', async (locale) => {
    for (const key of QUESTION_KEYS) {
      for (const value of [undefined, 'Water', 'Saúde, Trabalho, Casa, Estudos e Família']) {
        const question = message(locale, key)
        const tree = await mount(<QuestionRow question={question} value={value} onPress={vi.fn()} />)
        try {
          const geometry = measureProfileRow(tree.toJSON(), key === 'habits.flow.summary.title' ? 288 - 108 - 12 : 288, 1)
          const row = geometry.controls[0]!
          const label = geometry.texts.find((text) => text.label === question)!
          expect(label.lines, `${key}: ${question}`).toBe(1)
          expect(label.right, `${key}: ${question}`).toBeLessThanOrEqual(row.right - 16 - 20 - 12)
          if (value) expect(geometry.texts.find((text) => text.label === value)!.lines).toBe(1)
        } finally { await act(() => tree.update(<></>)) }
      }
    }
  })
})

const leaves = (prefix: string) => Object.keys(message('en', prefix) as unknown as Record<string, unknown>).map((leaf) => `${prefix}.${leaf}`)
const OPTION_KEYS = [
  ...['profile.marketingEmails.decline', 'profile.marketingEmails.accept', 'dates.today', 'calendar.monthPickerLastMonth', 'progressScreen.streak.repairFlow.repair', 'progressScreen.streak.repairFlow.notNow',
    'goals.form.typeStandard', 'goals.form.typeStreak', 'habits.useReminderTime', 'habits.form.createGoal', 'orbitMcp.permReadOnly', 'orbitMcp.permReadWrite', 'common.never',
    'onboarding.flow.guided.days.everyDay', 'onboarding.flow.guided.days.weekdays', 'onboarding.flow.guided.time.none', 'onboarding.flow.remind.continue', 'onboarding.flow.guided.remind.allow',
    'onboarding.flow.remind.deny', 'onboarding.flow.retry', 'onboarding.flow.remind.setTime', 'onboarding.flow.remind.setDays', 'habits.flow.tags.none', 'habits.flow.checklist.useTemplate',
    'settings.weekStartDay.monday', 'settings.weekStartDay.sunday', 'settings.clock.hour24', 'settings.clock.hour12', 'common.yes', 'common.no'],
  ...['habits.flow.when.today', 'habits.flow.when.tomorrow', 'habits.flow.when.everyDay', 'habits.flow.when.noDate', 'goals.flow.deadline.none', 'goals.flow.deadline.monthEnd', 'goals.flow.deadline.yearEnd'],
  ...['habits.flow.repeat.everyN', 'habits.flow.repeat.timesIn', 'habits.flow.duration.none', 'habits.flow.optional.yes', 'habits.flow.optional.no', 'habits.flow.optional.none', 'habits.flow.reminderKind.scheduled', 'habits.flow.reminderKind.repeat', 'habits.flow.reminder.yes', 'habits.flow.reminder.no', 'habits.flow.time.none'],
  ...['habits.clarification.quickAction', 'wrapped.periods', 'shareCard.periods', 'onboarding.flow.what.starterLabels', 'onboarding.flow.guided.mode', 'onboarding.flow.when.units']
    .flatMap(leaves).filter((key) => typeof message('en', key) === 'string'),
  ...['problem', 'billing', 'account', 'other'].map((id) => `profile.support.subjects.${id}.option`),
]
const CHAT_BLOCK_COLUMN = 320 - 2 * 16 - 2 * 16
const SHEET_COLUMN = 320 - 2 * 24
const FLOW_COLUMN = 320 - 2 * 16
const OPTION_COLUMNS = [CHAT_BLOCK_COLUMN, SHEET_COLUMN, FLOW_COLUMN]

describe('OptionCard labels at 320 in Yoga with the real fonts', () => {
  it('covers every key the call sites pass to a card without personal', () => {
    expect(OPTION_KEYS.length).toBeGreaterThan(60)
    for (const key of OPTION_KEYS) for (const locale of Object.keys(LOCALES)) expect(typeof message(locale, key), `${locale} ${key}`).toBe('string')
  })

  it('lists every key that a shared option builder or a words object gives a card without personal', () => {
    const asKey = (key: string) => key
    const builderKeys = [...buildWeekStartOptions(asKey), ...buildClockFormatOptions(asKey)].map((option) => option.label)
    const yesNoKeys = ['apps/mobile/components/chat/question-block.tsx', 'apps/web/components/chat/question-block.tsx']
      .map((path) => readFileSync(resolve(__dirname, '../../../../..', path), 'utf8'))
      .flatMap((source) => ['yes', 'no'].map((word) => new RegExp(String.raw`const words: QuestionWords = \{[^\n]*\b${word}: t\('([^']+)'\)`).exec(source)?.[1] ?? `missing ${word}`))
    for (const key of [...builderKeys, ...yesNoKeys]) expect(OPTION_KEYS, key).toContain(key)
  })

  it.each(Object.keys(LOCALES))('holds every app label whole on one line, with no line limit, at each call-site column in %s', async (locale) => {
    for (const width of OPTION_COLUMNS) {
      for (const key of OPTION_KEYS) {
        const label = message(locale, key)
        const tree = await mount(<View style={{ width }}><OptionCard label={label} onSelect={vi.fn()} /></View>)
        try {
          const text = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === label)[0]!
          expect(text.props.numberOfLines, `${locale} ${key}`).toBeUndefined()
          expect(text.props.ellipsizeMode, `${locale} ${key}`).toBeUndefined()
          const geometry = measureProfileRow(tree.toJSON(), width, 1)
          const card = geometry.controls[0]!
          const shown = geometry.texts.find((item) => item.label === label)!
          expect(shown.lines, `${locale} ${key} at ${width}`).toBe(1)
          expect(shown.right, `${locale} ${key} at ${width}`).toBeLessThanOrEqual(card.right - 16)
        } finally { await act(() => tree.update(<></>)) }
      }
    }
  })
})

const CHIP_KEYS = [...leaves('chat.templates.categories'), ...leaves('onboarding.flow.what.starters')].filter((key) => typeof message('en', key) === 'string')

describe('Chip labels at 320 in Yoga with the real fonts', () => {
  it.each(Object.keys(LOCALES))('holds every Chip label whole on one line, never cut, with no line limit, in %s', async (locale) => {
    expect(CHIP_KEYS.length).toBeGreaterThan(5)
    for (const key of CHIP_KEYS) {
      const label = message(locale, key)
      for (const whole of [true, false]) {
        const tree = await mount(<View style={{ width: FLOW_COLUMN, flexDirection: 'row' }}><Chip whole={whole} onPress={vi.fn()}>{label}</Chip></View>)
        try {
          const text = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === label)[0]!
          expect(text.props['data-fit'], `${locale} ${key}`).toBe('label')
          expect(text.props.numberOfLines, `${locale} ${key}`).toBeUndefined()
          expect(text.props.ellipsizeMode, `${locale} ${key}`).toBeUndefined()
          const geometry = measureProfileRow(tree.toJSON(), FLOW_COLUMN, 1)
          const shown = geometry.texts.find((item) => item.label === label)!
          expect(shown.lines, `${locale} ${key}`).toBe(1)
          expect(shown.right, `${locale} ${key}`).toBeLessThanOrEqual(geometry.controls[0]!.right - 16)
        } finally { await act(() => tree.update(<></>)) }
      }
    }
  })
})

describe('PickerRow values in a SettingsGroup at 320 in Yoga with the real fonts', () => {
  it.each(['✓', '100%'])('draws the %s value as one whole app label under a long typed name', async (value) => {
    const row = (name: string) => <PickerRow name={name} selected={false} disabled={false} onToggle={vi.fn()} value={value} />
    const tree = await mount(<View style={{ width: FLOW_COLUMN }}><SettingsGroup>{row('Beber água antes do café da manhã e depois do treino')}{row('Ler')}</SettingsGroup></View>)
    try {
      const shown = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === value)
      expect(shown.map((node) => node.props['data-fit'])).toEqual(['label', 'label'])
      const values = measureProfileRow(tree.toJSON(), FLOW_COLUMN, 1).texts.filter((text) => text.label === value)
      expect(values).toHaveLength(2)
      for (const item of values) {
        expect(item).toMatchObject({ lines: 1, clipped: false })
        expect(item.right).toBeLessThanOrEqual(FLOW_COLUMN - 12)
      }
    } finally { await act(() => tree.update(<></>)) }
  })
})

const ROW_LABEL_KEYS = ['settings.weekStartDay.monday', 'settings.weekStartDay.sunday', 'settings.clock.hour24', 'settings.clock.hour12', 'habits.flow.optional.yes', 'habits.flow.optional.no', 'habits.flow.reminderKind.scheduled', 'habits.flow.reminderKind.repeat', 'habits.flow.repeat.everyN', 'habits.flow.when.noDate', ...['problem', 'billing', 'account', 'other'].map((id) => `profile.support.subjects.${id}.option`)]

describe('CheckRow labels at 320 in Yoga with the real fonts', () => {
  const column = 320 - 2 * 16
  const rendered = (tree: Tree, label: string) => tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === label)

  it.each(Object.keys(LOCALES))('draws each CheckRow label, description and value through Text on one whole line in %s', async (locale) => {
    for (const placement of ['inset', 'column'] as const) {
      for (const key of ROW_LABEL_KEYS) {
        const label = message(locale, key)
        const tree = await mount(<View style={{ width: 320 }}><CheckRow label={label} description="Daily" value="12" placement={placement} checked={false} onChange={vi.fn()} /></View>)
        try {
          expect(rendered(tree, label).map((node) => node.props['data-fit']), `${locale} ${key}`).toEqual(['label'])
          expect(rendered(tree, '12').map((node) => node.props['data-fit'])).toEqual(['label'])
          expect(rendered(tree, 'Daily').map((node) => node.props['data-fit'])).toEqual(['prose'])
          const shown = measureProfileRow(tree.toJSON(), 320, 1).texts.find((item) => item.label === label)!
          expect(shown, `${locale} ${key} ${placement}`).toMatchObject({ lines: 1, clipped: false })
          expect(shown.right, `${locale} ${key} ${placement}`).toBeLessThanOrEqual(column)
        } finally { await act(() => tree.update(<></>)) }
      }
    }
  })

  it('shows an error line in the bad status tone and lets wrapLabel wrap through prose', async () => {
    const tree = await mount(<View style={{ width: 320 }}><CheckRow label="Water" error="Pick one" wrapLabel checked={false} onChange={vi.fn()} /></View>)
    try {
      expect((StyleSheet.flatten(rendered(tree, 'Pick one')[0]!.props.style) as { color?: string }).color).toBe(tokens.statusBadText)
      expect(rendered(tree, 'Water').map((node) => node.props['data-fit'])).toEqual(['prose'])
    } finally { await act(() => tree.update(<></>)) }
  })
})

const PERSONAL_NAMES = ['Beber água antes do café da manhã e depois do treino', 'Saúde, Trabalho, Casa, Estudos e Família', 'Ler', 'nome.muito.longo.sem.espacos@example.com']

describe('PersonalText names at 320 in Yoga with the real fonts', () => {
  const column = 320 - 2 * 16
  const shown = (tree: Tree, name: string) => tree.root.findAll((node) => String(node.type) === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants' && typeof node.props.children === 'string' && name.includes(node.props.children))

  it.each([{ lines: 1 as const }, { lines: 2 as const }])('draws each typed name through Text fit user on $lines line at most, ending in an ellipsis, inside the column', async ({ lines }) => {
    for (const name of PERSONAL_NAMES) {
      const tree = await mount(<View style={{ width: column }}><PersonalText lines={lines} role="body" tone="fg1">{name}</PersonalText></View>)
      try {
        const texts = shown(tree, name)
        expect(texts.length, name).toBeGreaterThan(0)
        expect(texts.length, name).toBeLessThanOrEqual(lines)
        for (const text of texts) expect(text.props, name).toMatchObject({ 'data-fit': 'user', numberOfLines: 1, ellipsizeMode: 'tail' })
        const geometry = measureProfileRow(tree.toJSON(), column, 1)
        for (const item of geometry.texts.filter((text) => name.includes(text.label) && text.label.length > 0)) {
          expect(item.lines, `${name}: ${item.label}`).toBe(1)
          expect(item.right, `${name}: ${item.label}`).toBeLessThanOrEqual(column)
        }
      } finally { await act(() => tree.update(<></>)) }
    }
  })

  it('draws a name that an expanded text shows whole through Text fit user, one line each', async () => {
    const tree = await mount(<View style={{ width: column }}><PersonalText expanded role="body" tone="fg1">{PERSONAL_NAMES[0]!}</PersonalText></View>)
    try {
      const texts = shown(tree, PERSONAL_NAMES[0]!)
      expect(texts.length).toBeGreaterThan(0)
      for (const text of texts) expect(text.props['data-fit']).toBe('user')
    } finally { await act(() => tree.update(<></>)) }
  })
})

const PILL_KEYS = ['common.save', 'common.cancel', 'common.delete', 'common.retry', 'common.continue', 'onboarding.flow.guided.remind.allow', 'auth.signInWithGoogle', 'auth.signInWithApple']
const BADGE_KEYS = ['common.proBadge', 'trial.proBadge']

describe('PillButton and ProBadge labels at 320 in Yoga with the real fonts', () => {
  it.each(Object.keys(LOCALES))('draws every PillButton label as one whole app label with no line limit in %s', async (locale) => {
    for (const key of PILL_KEYS) {
      const label = message(locale, key)
      for (const brand of [undefined, 'google' as const]) {
        const tree = await mount(<View style={{ width: FLOW_COLUMN }}><PillButton brand={brand} onClick={vi.fn()}>{label}</PillButton></View>)
        try {
          const text = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === label)[0]!
          if (!brand) expect(text.props['data-fit'], `${locale} ${key}`).toBe('label')
          expect(text.props.numberOfLines, `${locale} ${key}`).toBeUndefined()
          expect(text.props.ellipsizeMode, `${locale} ${key}`).toBeUndefined()
          const shown = measureProfileRow(tree.toJSON(), FLOW_COLUMN, 1).texts.find((item) => item.label === label)!
          expect(shown, `${locale} ${key}`).toMatchObject({ lines: 1, clipped: false })
        } finally { await act(() => tree.update(<></>)) }
      }
    }
  })

  it.each(Object.keys(LOCALES))('draws every ProBadge label as one whole app label in %s', async (locale) => {
    for (const key of BADGE_KEYS) {
      const label = message(locale, key)
      for (const variant of ['solid', 'outline'] as const) {
        const tree = await mount(<View style={{ width: FLOW_COLUMN }}><ProBadge alwaysVisible label={label} variant={variant} /></View>)
        try {
          const text = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === label)
          expect(text.map((node) => node.props['data-fit']), `${locale} ${key}`).toEqual(['label'])
          expect(text[0]!.props.numberOfLines, `${locale} ${key}`).toBeUndefined()
          const drawn = measureProfileRow(tree.toJSON(), FLOW_COLUMN, 1).texts.filter((item) => item.label === label)
          expect(drawn.map((item) => ({ lines: item.lines, clipped: item.clipped })), `${locale} ${key}`).toEqual([{ lines: 1, clipped: false }])
        } finally { await act(() => tree.update(<></>)) }
      }
    }
  })

  it.each(['sm', 'md'] as const)('sets the %s PillButton label at the font size of its pill', async (size) => {
    const tree = await mount(<PillButton size={size} onClick={vi.fn()}>Save</PillButton>)
    try {
      const text = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === 'Save')[0]!
      expect(StyleSheet.flatten(text.props.style)).toMatchObject({ fontSize: BUTTON_SIZES[size].fontSize, fontFamily: 'Geist_500Medium' })
    } finally { await act(() => tree.update(<></>)) }
  })

  it.each(['solid', 'outline'] as const)('draws the %s ProBadge label in the Badge type, Geist Mono 12 at weight 500 with 0.06em tracking', async (variant) => {
    const tree = await mount(<ProBadge alwaysVisible label="Pro" variant={variant} />)
    try {
      const [outer, inner] = tree.root.findAll((node) => String(node.type) === 'Text')
      expect(StyleSheet.flatten(outer!.props.style)).toMatchObject({ fontFamily: 'GeistMono_500Medium', fontSize: 12, letterSpacing: 0.72 })
      const label = StyleSheet.flatten(inner!.props.style) as { fontSize?: number; letterSpacing?: number }
      expect(label).toMatchObject({ fontFamily: 'GeistMono_500Medium' })
      expect(label.fontSize).toBeUndefined()
      expect(label.letterSpacing).toBeUndefined()
    } finally { await act(() => tree.update(<></>)) }
  })

  it('drops a style a caller forces in and keeps the props that a Radix Slot passes down', async () => {
    const forced: object = { style: { marginLeft: 8 }, nativeID: 'forwarded' }
    const tree = await mount(<PillButton onClick={vi.fn()} {...forced}>Save</PillButton>)
    try {
      const host = tree.root.findAll((node) => String(node.type) === 'Pressable')[0]!
      expect(host.props.nativeID).toBe('forwarded')
      expect(JSON.stringify(StyleSheet.flatten(typeof host.props.style === 'function' ? host.props.style({ pressed: false }) : host.props.style))).not.toContain('marginLeft')
    } finally { await act(() => tree.update(<></>)) }
  })

  it('draws no wrapper for a ProBadge style a caller forces in', async () => {
    const forced: object = { style: { marginLeft: 4 } }
    const badge = await mount(<ProBadge alwaysVisible label="Pro" {...forced} />)
    try { expect(badge.root.findAll((node) => String(node.type) === 'View' && (StyleSheet.flatten(node.props.style) as { marginLeft?: number } | undefined)?.marginLeft === 4)).toHaveLength(0) } finally { await act(() => badge.update(<></>)) }
  })
})
