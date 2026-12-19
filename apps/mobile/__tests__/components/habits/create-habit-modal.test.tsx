import { habitSuggestionDraftFixture } from '@orbit/shared/test-support/chat-fixtures'
import { appConfigSchema } from '@orbit/shared/types/config'
import type { ActiveView } from '@orbit/shared/stores'
import en from '@orbit/shared/i18n/en.json'
import React from 'react'
import { StyleSheet } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockConfigResponse, createMockHabit } from '@orbit/shared/__tests__/factories'
import type { HabitFormProposal } from '@orbit/shared/utils'
import type { HabitSetupSuggestion } from '@orbit/shared/types/habit'
import { ApiClientError, applyHabitPhraseRead, readHabitPhrase } from '@orbit/shared/utils'

import { NotificationBell } from '@/components/navigation/notification-bell'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { HabitFormFields } from '@/components/habits/habit-form-fields'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { PillButton } from '@/components/ui/pill-button'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { SubHabitEditor } from '@/components/habits/create-habit-modal/sub-habit-editor'
import { measureSafeArea, type GeometryHost } from '@/__tests__/support/safe-area-geometry'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { expectSmallSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'

const TestRenderer = require('react-test-renderer')

const useWatchMock = vi.fn()
const mockSuggestMutateAsync = vi.fn()
const mockFormReset = vi.fn()
const mockSetValue = vi.fn()
const mockGetValues = vi.fn((..._args: unknown[]): unknown => ({}))
const mockSetFlexible = vi.fn()
const mockSetGeneral = vi.fn()
const mockView = vi.hoisted((): { value: ActiveView } => ({ value: 'today' }))
const mockCreateMutateAsync = vi.fn()
const mockCreateSubMutateAsync = vi.fn()
const mockShowError = vi.fn()
const mockShowSuccess = vi.fn()
const mockShowInfo = vi.fn()
const mockValidateAll = vi.fn((): string | null => null)
const mockPush = vi.fn()
const mockReplace = vi.fn()
const mockBuildCreateHabitRequest = vi.hoisted(() => vi.fn(
  (_form: unknown, _reminders: unknown, _tags: unknown, _goals: unknown, _subHabits: unknown) => ({}),
))
const mockFormStatus = vi.hoisted((): { dirty: boolean; itemType: 'task' | 'habit' } => ({ dirty: false, itemType: 'task' }))
const mockProfileState = vi.hoisted(() => ({ hasProAccess: true }))
const mockLocale = vi.hoisted(() => ({ value: 'en' }))
const mockFocus = vi.hoisted(() => ({ value: true }))
const mockGuided = vi.hoisted(() => ({ value: false }))
const mockGuidedFlow = vi.hoisted((): { props: { onSubmit: (completion: { stepCount: number; usedAiRead: boolean }) => void } | null } => ({ props: null }))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
    i18n: { language: mockLocale.value },
  }),
}))

vi.mock('react-hook-form', () => ({
  useWatch: (args: { control: { values: Record<string, unknown> }; name: string }) =>
    useWatchMock(args),
}))

vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: vi.fn() }))

vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('expo-router', () => ({
  usePathname: () => '/',
  useIsFocused: () => mockFocus.value,
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: vi.fn(),
  }),
}))

vi.mock('@/hooks/use-habits', () => ({
  useCreateHabit: () => ({ mutateAsync: mockCreateMutateAsync, isPending: false }),
  useCreateSubHabit: () => ({ mutateAsync: mockCreateSubMutateAsync, isPending: false }),
}))

vi.mock('@/hooks/use-create-habit', () => {

return { useCreateHabit: () => ({ mutateAsync: mockCreateMutateAsync, isPending: false }) }
})

vi.mock('@/hooks/use-create-sub-habit', () => {

return { useCreateSubHabit: () => ({ mutateAsync: mockCreateSubMutateAsync, isPending: false }) }
})

vi.mock('@orbit/shared/validation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/validation')>()
  return {
    ...actual,
    habitFormSchema: { parse: (value: unknown) => value },
  }
})

vi.mock('@/hooks/use-habit-suggestion', () => ({
  useHabitSuggestion: () => ({ mutateAsync: mockSuggestMutateAsync, isPending: false }),
}))

vi.mock('@/hooks/use-profile', () => ({
  useHasProAccess: () => mockProfileState.hasProAccess,
  useProfile: () => ({ profile: { hasProAccess: mockProfileState.hasProAccess } }),
}))

vi.mock('@/hooks/use-config', () => ({
  useConfig: () => ({ config: appConfigSchema.parse(createMockConfigResponse({ sub_habits: { enabled: true, planRequirement: 'Pro' } })) }),
}))

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({
    showError: mockShowError,
    showSuccess: mockShowSuccess,
    showInfo: mockShowInfo,
  }),
}))

vi.mock('@/stores/ui-store', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/stores/ui-store')>()
  return {
    ...original,
    useUIStore: Object.assign(() => mockView.value, { getState: original.useUIStore.getState }),
  }
})

vi.mock('@/hooks/use-habit-form', () => ({
  useHabitForm: () => ({
    resetModeDrafts: vi.fn(),
    chooseItemType: vi.fn(),
    validationFocusRequest: 0,
    registerDateValidation: () => () => {},
    reportBackendErrors: vi.fn(() => false),
    form: {
      control: { values: {} },
      reset: mockFormReset,
      watch: (field: string) => field === 'itemType' ? mockFormStatus.itemType : undefined,
      setValue: mockSetValue,
      getValues: (field?: string) => {
        if (field === 'itemType') return mockFormStatus.itemType
        const values = mockGetValues(field)
        if (field && values && typeof values === 'object' && !Array.isArray(values)) return (values as Record<string, unknown>)[field]
        return values
      },
      trigger: vi.fn().mockResolvedValue(true),
      getFieldState: () => ({ invalid: false, isDirty: false, isTouched: false, isValidating: false, error: undefined }),
      formState: { get isDirty() { return mockFormStatus.dirty }, errors: {} },
    },
    isOneTime: false,
    isGeneral: false,
    isFlexible: false,
    isRecurring: true,
    showDayPicker: false,
    showEndDate: false,
    daysList: [],
    frequencyUnits: [],
    setOneTime: vi.fn(),
    setRecurring: vi.fn(),
    setFlexible: mockSetFlexible,
    setGeneral: mockSetGeneral,
    toggleDay: vi.fn(),
    formatTimeInput: (value: string) => value,
    formatEndTimeInput: (value: string) => value,
    validateAll: mockValidateAll,
    clearBackendErrors: vi.fn(),
  }),
}))

vi.mock('@/hooks/use-tag-selection', () => ({
  useTagSelection: () => ({
    selectedTagIds: [],
    atTagLimit: false,
    tagValidationErrorKey: null,
    toggleTag: vi.fn(),
    resetTags: vi.fn(),
    showNewTag: false,
    setShowNewTag: vi.fn(),
    newTagName: '',
    setNewTagName: vi.fn(),
    newTagColor: '#C4530F',
    setNewTagColor: vi.fn(),
    tagColors: ['#C4530F'] as readonly string[],
    createAndSelectTag: vi.fn(),
    editingTagId: null,
    editTagName: '',
    setEditTagName: vi.fn(),
    editTagColor: '#C4530F',
    setEditTagColor: vi.fn(),
    startEditTag: vi.fn(),
    saveEditTag: vi.fn(),
    cancelEditTag: vi.fn(),
    deleteTag: vi.fn(),
  }),
}))

vi.mock('@/lib/habit-request-builders', () => ({
  buildCreateHabitRequest: mockBuildCreateHabitRequest,
  buildSubHabitRequest: vi.fn(() => ({})),
}))

vi.mock('@orbit/shared/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/utils')>()
  return {
    ...actual,
    formatAPIDate: () => '2025-01-01',
  }
})

vi.mock('@/hooks/use-flag', () => ({ useFlag: () => mockGuided.value }))
vi.mock('@/hooks/use-habit-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-habit-queries')>(),
  useHabitDetail: () => ({ data: null }),
}))
vi.mock('@/components/habits/guided/guided-habit-flow', () => ({
  GuidedHabitFlow: (props: { onSubmit: (completion: { stepCount: number; usedAiRead: boolean }) => void }) => {
    mockGuidedFlow.props = props
    return null
  },
}))
vi.mock('@/components/habits/habit-form-fields', () => ({
  HabitFormFields: (props: { children?: React.ReactNode | ((proposedItems: number) => React.ReactNode); onPhraseOwnershipChange?: (ownership: { cadence: boolean; dueTime: boolean }) => void }) =>
    React.createElement(
      'HabitFormFields',
      props,
      typeof props.children === 'function' ? props.children(0) : props.children,
    ),
}))

vi.mock('@/components/ui/bottom-sheet-app-text-input', () => ({
  BottomSheetAppTextInput: (props: Record<string, unknown>) =>
    React.createElement('TextInput', props),
}))

vi.mock('@/components/ui/sheet', async () =>
  await import('@/__tests__/support/sheet-double'),
)

function renderModal(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  let tree: {
    root: { findAll: (predicate: (node: any) => boolean) => any[] }
    toJSON: () => GeometryHost
    update: (nextUi: React.ReactElement) => void
    unmount: () => void
  }
  TestRenderer.act(() => {
    tree = TestRenderer.create(
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    )
  })
  const updateModal = (nextUi: React.ReactElement) => {
    TestRenderer.act(() => {
      tree.update(
        <QueryClientProvider client={queryClient}>{nextUi}</QueryClientProvider>,
      )
    })
  }
  const unmount = () => {
    TestRenderer.act(() => {
      tree.unmount()
    })
  }
  return { root: tree!.root, toJSON: () => tree.toJSON(), updateModal, unmount }
}

function hasText(root: { findAll: (predicate: (node: any) => boolean) => any[] }, value: string) {
  return (
    root.findAll(
      (node: any) => node.type === 'Text' && node.props.children === value,
    ).length > 0
  )
}

describe('CreateHabitModal (mobile)', () => {
  it.each(['today', 'all', 'general'] as const)('uses the production create default in %s', async (view) => {
    mockView.value = view
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={vi.fn()} />)
    await TestRenderer.act(async () => { await Promise.resolve() })
    expect(mockSetGeneral).toHaveBeenCalledTimes(view === 'general' ? 1 : 0)
    tree.unmount()
  })

  it('opens a suggestion with its complete type, schedule and checklist prefilled', async () => {
    const tree = renderModal(<CreateHabitModal open initialSuggestion={habitSuggestionDraftFixture} onClose={vi.fn()} />)
    await TestRenderer.act(async () => { await Promise.resolve() })
    expect(mockFormReset).toHaveBeenCalledWith(expect.objectContaining({ title: 'Read', itemType: 'habit', emoji: '📖', dueTime: '22:00', dueEndTime: '22:15', checklistItems: [{ text: 'Choose a book', isChecked: false }, { text: 'Read a page', isChecked: false }] }))
    tree.unmount()
  })

  it('shows the deferred screen before its form mounts', async () => {
    const tree = renderModal(<CreateHabitModal open presentation="screen" deferFields onClose={vi.fn()} />)
    expect(tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'common.back')).toHaveLength(1)
    expect(tree.root.findAll((node) => node.type === HabitFormFields)).toHaveLength(0)
    await vi.waitFor(async () => {
      await TestRenderer.act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
      expect(tree.root.findAll((node) => node.type === HabitFormFields)).toHaveLength(1)
    })
    tree.unmount()
  })

  it('renders the pushed creation header and back control', () => {
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={vi.fn()} />)
    expect(tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'common.back')).toHaveLength(1)
    expect(tree.root.findAll((node) => node.props.testID === 'sheet-body')).toHaveLength(0)
    tree.unmount()
  })

  it('uses the sub-habit row as its single focus border', async () => {
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    await TestRenderer.act(async () => { await Promise.resolve() })
    TestRenderer.act(() => {
      tree.root.findAll((node: any) => node.type === SubHabitEditor)[0].props.onAddSubHabit()
    })
    const input = tree.root.findAll((node: any) => node.type === 'TextInput' && node.props.focusBorder === false)[0]
    expect(input).toBeDefined()
    expect(StyleSheet.flatten(input.props.style)).toMatchObject({ fontSize: 14 })
    let row = input.parent
    while (row && StyleSheet.flatten(row.props.style)?.borderWidth !== 1) row = row.parent
    if (!row) throw new Error('Expected a bordered sub-habit row')
    expect(StyleSheet.flatten(row.props.style).borderWidth).toBe(1)
    TestRenderer.act(() => input.props.onFocus())
    expect(StyleSheet.flatten(row.props.style).borderWidth).toBe(2)
    TestRenderer.act(() => input.props.onBlur())
    expect(StyleSheet.flatten(row.props.style).borderWidth).toBe(1)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockView.value = 'today'
    mockFocus.value = true
    mockFormStatus.dirty = false
    mockFormStatus.itemType = 'task'
    mockGuided.value = false
    mockGuidedFlow.props = null
    mockProfileState.hasProAccess = true
    mockLocale.value = 'en'
    mockCreateMutateAsync.mockReset()
    mockCreateMutateAsync.mockResolvedValue({})
    mockCreateSubMutateAsync.mockReset()
    mockCreateSubMutateAsync.mockResolvedValue({})
    mockSuggestMutateAsync.mockReset()
    mockValidateAll.mockReset()
    mockValidateAll.mockReturnValue(null)
    mockGetValues.mockReset()
    mockGetValues.mockImplementation((..._args: unknown[]): unknown => ({ title: 'Test Habit' }))
    useWatchMock.mockImplementation(({ name }: { name: string }) => {
      switch (name) {
        case 'title':
          return ''
        case 'dueTime':
          return ''
        case 'reminderEnabled':
          return false
        case 'scheduledReminders':
          return []
        default:
          return undefined
      }
    })
  })

  afterEach(() => {
    sheetTestControls.defer(false)
  })

  it('returns on clean screen Back without a discard sheet', async () => {
    const close = vi.fn()
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={close} />)
    const back = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'common.back')[0]
    await TestRenderer.act(async () => { back.props.onPress(); await Promise.resolve() })
    expect(close).toHaveBeenCalledOnce()
    expect(tree.root.findAll((node) => node.type === DiscardChangesSheet)[0].props.open).toBe(false)
    tree.unmount()
  })

  it('guards Android Back, keeps editing, then leaves only after discard', async () => {
    mockFormStatus.dirty = true
    const close = vi.fn()
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={close} />)
    TestRenderer.act(() => { expect(dismissTopOverlay('system-back')).toBe(true) })
    expect(close).not.toHaveBeenCalled()
    const discard = () => tree.root.findAll((node) => node.type === DiscardChangesSheet)[0]
    expect(discard().props.open).toBe(true)
    TestRenderer.act(() => discard().props.onKeepEditing())
    expect(discard().props.open).toBe(false)
    TestRenderer.act(() => { dismissTopOverlay('system-back') })
    await TestRenderer.act(async () => { discard().props.onDiscard(); await Promise.resolve() })
    expect(close).toHaveBeenCalledOnce()
    tree.unmount()
  })

  it.each(['en', 'pt-BR'])('replays Android Back during Keep editing exit in %s', async (locale) => {
    mockLocale.value = locale
    mockFormStatus.dirty = true
    const close = vi.fn()
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={close} />)
    const press = (label: string) => {
      const button = tree.root.findAll((node) => node.type === PillButton && (node.props.label ?? node.props.children) === label)[0]
      TestRenderer.act(() => button.props.onClick())
    }
    TestRenderer.act(() => { dismissTopOverlay('system-back') })
    sheetTestControls.defer(true)
    press('common.keepEditing')
    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(1)
    TestRenderer.act(() => { dismissTopOverlay('system-back') })
    expect(close).not.toHaveBeenCalled()
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAll((node) => node.type === PillButton && (node.props.label ?? node.props.children) === 'common.keepEditing')).toHaveLength(1)
    expect(tree.root.findAll((node) => node.type === 'Sheet' && node.props.open)).toHaveLength(1)
    expect(mockFormStatus.dirty).toBe(true)
    expect(close).not.toHaveBeenCalled()
    press('common.keepEditing')
    TestRenderer.act(() => sheetTestControls.completeDismissal())
    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(0)
    TestRenderer.act(() => { dismissTopOverlay('system-back') })
    press('common.discardChangesAction')
    await TestRenderer.act(async () => { sheetTestControls.completeDismissal(); await Promise.resolve() })
    expect(close).toHaveBeenCalledOnce()
    tree.unmount()
  })

  it.each(['cancel', 'close', 'confirm'] as const)('guards a mounted Android bell and handles %s without leaving a draft in history', async (choice) => {
    mockFormStatus.dirty = true
    const close = vi.fn()
    const tree = renderModal(<><CreateHabitModal open presentation="screen" onClose={close} /><NotificationBell /></>)
    const bell = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'notifications.bell')[0]
    const discard = () => tree.root.findAll((node) => node.type === DiscardChangesSheet)[0]
    TestRenderer.act(() => bell.props.onPress())
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()
    expect(discard().props.open).toBe(true)
    if (choice !== 'confirm') {
      const keepEditing = tree.root.findAll((node) => node.type === PillButton && (node.props.label ?? node.props.children) === 'common.keepEditing')[0]
      const closeControl = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'attempt-dismiss')[0]
      TestRenderer.act(() => choice === 'close' ? closeControl.props.onPress() : keepEditing.props.onClick())
      expect(discard().props.open).toBe(false)
      expect(mockFormStatus.dirty).toBe(true)
      expect(mockReplace).not.toHaveBeenCalled()
      TestRenderer.act(() => { dismissTopOverlay('system-back') })
      await TestRenderer.act(async () => { discard().props.onDiscard(); await Promise.resolve() })
      expect(close).toHaveBeenCalledOnce()
      expect(mockReplace).not.toHaveBeenCalled()
    } else {
      await TestRenderer.act(async () => { discard().props.onDiscard(); await Promise.resolve() })
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/notifications')
      expect(close).not.toHaveBeenCalled()
    }
    expect(mockPush).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('renders nothing when closed', () => {
    const tree = renderModal(<CreateHabitModal open={false} onClose={vi.fn()} />)
    expect(
      tree.root.findAll((node: any) => node.type === 'Sheet'),
    ).toHaveLength(0)
  })

  it('renders the default Task sheet title when open', () => {
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    expect(
      tree.root.findAll((node: any) => node.type === 'Sheet'),
    ).toHaveLength(1)
    expect(tree.root.findAll((node: { type: unknown }) => node.type === 'Sheet')[0].props.title).toBe('habits.form.newTask')
  })

  it('shows orphan recovery context when supplied', () => {
    const tree = renderModal(
      <CreateHabitModal open onClose={vi.fn()} recoveryMessage="Create Morning walk" />,
    )

    const recoveryCopy = tree.root.findAll(
      (node: any) =>
        node.type === 'Text' &&
        Array.isArray(node.props.children) &&
        node.props.children.join('') === 'Create Morning walk common.syncOrphanedDetail',
    )
    expect(recoveryCopy).toHaveLength(1)
  })

  it('uses the sub-habit title and hides the sub-habit section in sub-habit mode', () => {
    const parentHabit = createMockHabit({ id: 'parent-1', title: 'Parent' })
    const tree = renderModal(
      <CreateHabitModal open onClose={vi.fn()} parentHabit={parentHabit} />,
    )
    expect(hasText(tree.root, 'habits.createSubHabit')).toBe(true)
    expect(hasText(tree.root, 'habits.form.subHabitsQuestion')).toBe(false)
  })

  it('shows the ungated sub-habit editor in habit mode', () => {
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    expect(tree.root.findAll((node: any) => node.type === SubHabitEditor)).toHaveLength(1)
    expect(
      tree.root.findAll((node: any) => node.props?.testID === 'pro-badge'),
    ).toHaveLength(0)
  })

  const findSubmit = (root: {
    findAll: (predicate: (node: any) => boolean) => any[]
  }) =>
    root.findAll(
      (node: any) =>
        node.type === 'Pressable' &&
        node.props.accessibilityRole === 'button' &&
        node.findAll(
          (child: any) =>
            child.type === 'Text' &&
            ['common.create', 'habits.createTask'].includes(child.props.children),
        ).length > 0,
    )[0]

  it.each([
    ['habit', undefined],
    ['sub-habit', createMockHabit({ id: 'parent-1', title: 'Parent' })],
  ])('pins Cancel and Create in the %s sheet footer, never in the scrolling body', (_mode, parentHabit) => {
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} parentHabit={parentHabit} />)

    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['common.cancel', parentHabit ? 'common.create' : 'habits.createTask'])
    expectSmallSheetActions(tree.root)
    expect(sheetSlotButtons(tree.root, 'SheetBody')).not.toContain('common.cancel')
    expect(sheetSlotButtons(tree.root, 'SheetBody')).not.toContain(parentHabit ? 'common.create' : 'habits.createTask')
  })

  it('names the default Task and keeps its empty submit action available', () => {
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    expect(findSubmit(tree.root).props.disabled).not.toBe(true)
    expect(tree.root.findAll((node: { type: unknown }) => node.type === 'Sheet')[0].props.title).toBe('habits.form.newTask')
    expect(hasText(tree.root, 'habits.form.taskCreateWhy')).toBe(true)
    expect(hasText(tree.root, 'habits.form.createDescription')).toBe(false)
  })

  it('enables the submit button once the title has content', () => {
    useWatchMock.mockImplementation(({ name }: { name: string }) => {
      switch (name) {
        case 'title':
          return 'Drink water'
        case 'dueTime':
          return ''
        case 'reminderEnabled':
          return false
        case 'scheduledReminders':
          return []
        default:
          return undefined
      }
    })
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    expect(findSubmit(tree.root).props.disabled).toBe(false)
  })

  it.each(['', '   '])('does not request an emoji for an empty title %j', async (title) => {
    mockGetValues.mockImplementation((field: unknown) => field === 'title' ? title : undefined)
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    mockSetValue.mockClear()
    await TestRenderer.act(async () => { await tree.root.findAll((node: { type: unknown }) => node.type === 'HabitFormFields')[0]!.props.onSuggestEmoji!() })
    expect(mockSuggestMutateAsync).not.toHaveBeenCalled()
    expect(mockSetValue).not.toHaveBeenCalled()
  })

  it.each([
    [new Error('offline'), 'habits.form.aiSuggestError'],
    [{ data: { errorCode: 'PAY_GATE' } }, 'habits.form.aiSuggestLimitReached'],
  ])('reports an emoji request failure and preserves the draft', async (failure, message) => {
    mockGetValues.mockImplementation((field: unknown) => field === 'title' ? 'Swim' : undefined)
    mockSuggestMutateAsync.mockRejectedValue(failure)
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    mockSetValue.mockClear()
    await TestRenderer.act(async () => { await tree.root.findAll((node: { type: unknown }) => node.type === 'HabitFormFields')[0]!.props.onSuggestEmoji!() })
    expect(mockShowError).toHaveBeenCalledWith(message)
    expect(mockSetValue).not.toHaveBeenCalled()
  })

  it.each(['🏊', null])('requests only an emoji and preserves every other entered habit field: %s', async (emoji) => {
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      return {}
    })
    mockSuggestMutateAsync.mockResolvedValue({
      emoji,
      frequencyUnit: 'Week',
      frequencyQuantity: 1,
      days: [],
      isFlexible: true,
      flexibleTarget: 3,
      dueTime: '07:00',
      subHabits: [],
      checklistItems: ['Towel', 'Goggles'],
    })

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll(
      (node: { type: unknown }) => node.type === 'HabitFormFields',
    )[0]

    mockSetValue.mockClear()
    mockSetFlexible.mockClear()
    let proposal: HabitFormProposal | undefined
    await TestRenderer.act(async () => {
      proposal = await formFields.props.onSuggestEmoji()
    })
    expect(proposal?.setup).toBe(Boolean(emoji))

    expect(mockSetValue.mock.calls).toEqual(emoji ? [['emoji', emoji, { shouldDirty: true }]] : [])
    expect(mockSetFlexible).not.toHaveBeenCalled()
  })

  it('applies due time, flexible cadence, and a checklist from an AI suggestion', async () => {
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      return {}
    })
    mockSuggestMutateAsync.mockResolvedValue({
      emoji: '🏊',
      frequencyUnit: 'Week',
      frequencyQuantity: 1,
      days: [],
      isFlexible: true,
      flexibleTarget: 3,
      dueTime: '07:00',
      subHabits: [],
      checklistItems: ['Towel', 'Goggles'],
    })

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    mockFormStatus.itemType = 'habit'
    const formFields = tree.root.findAll(
      (node: any) => node.type === 'HabitFormFields',
    )[0]

    let proposal: HabitFormProposal | undefined
    await TestRenderer.act(async () => {
      proposal = await formFields.props.onSuggestSetup()
    })

    expect(mockSetFlexible).toHaveBeenCalled()
    expect(mockSetValue).toHaveBeenCalledWith('dueTime', '07:00', {
      shouldDirty: true,
    })
    expect(mockSetValue).toHaveBeenCalledWith(
      'checklistItems',
      [
        { text: 'Towel', isChecked: false },
        { text: 'Goggles', isChecked: false },
      ],
      { shouldDirty: true },
    )
    expect(proposal).toEqual({ setup: true, checklist: true, subHabits: false, checklistItems: 2, subHabitItems: 0 })
  })

  it('does not attribute a pre-existing checklist when Astra changes only setup', async () => {
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return 'Run'
      if (field === 'checklistItems') return [{ text: 'Shoes', isChecked: false }]
      return undefined
    })
    mockSuggestMutateAsync.mockResolvedValue({
      emoji: '🏃',
      frequencyUnit: null,
      frequencyQuantity: null,
      days: [],
      isFlexible: false,
      flexibleTarget: null,
      dueTime: null,
      subHabits: [],
      checklistItems: [],
    })

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll((node: any) => node.type === 'HabitFormFields')[0]
    let proposal: HabitFormProposal | undefined
    await TestRenderer.act(async () => {
      proposal = await formFields.props.onSuggestSetup()
    })

    expect(proposal).toEqual({ setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 })
    expect(mockSetValue).not.toHaveBeenCalledWith('checklistItems', expect.anything(), expect.anything())
  })

  it('preserves a sub-habit edit made while an Astra suggestion is pending', async () => {
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return 'Run'
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    await TestRenderer.act(async () => { await Promise.resolve() })
    TestRenderer.act(() => {
      tree.root.findAll((node: any) => node.type === SubHabitEditor)[0].props.onAddSubHabit()
    })
    const formFields = tree.root.findAll((node: any) => node.type === 'HabitFormFields')[0]
    let proposalPromise!: Promise<HabitFormProposal>
    TestRenderer.act(() => {
      proposalPromise = formFields.props.onSuggestSetup()
    })
    const editor = tree.root.findAll((node: any) => node.type === SubHabitEditor)[0]
    TestRenderer.act(() => {
      editor.props.onUpdateSubHabit(editor.props.subHabits[0].id, 'Edited while pending')
    })

    let proposal: HabitFormProposal | undefined
    await TestRenderer.act(async () => {
      resolveSuggestion({
        emoji: null,
        frequencyUnit: null,
        frequencyQuantity: null,
        days: [],
        isFlexible: false,
        flexibleTarget: null,
        dueTime: null,
        subHabits: ['Suggested stretch'],
        checklistItems: [],
      })
      proposal = await proposalPromise
    })

    const latestEditor = tree.root.findAll((node: any) => node.type === SubHabitEditor)[0]
    expect(latestEditor.props.subHabits.map((subHabit: { value: string }) => subHabit.value))
      .toEqual(['Edited while pending', 'Suggested stretch'])
    expect(proposal).toEqual({ setup: false, checklist: false, subHabits: true, checklistItems: 0, subHabitItems: 1 })
  })

  it('writes no emoji, repeat or time over what the person chose when a proposal arrives', async () => {
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockResolvedValue({ emoji: '🏊', frequencyUnit: 'Week', frequencyQuantity: 1, days: [], isFlexible: true, flexibleTarget: 3, dueTime: '07:00', subHabits: [], checklistItems: [] })
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll((node: { type: unknown }) => node.type === 'HabitFormFields')[0]
    TestRenderer.act(() => formFields.props.onPhraseOwnershipChange({ cadence: false, dueTime: false, chose: { cadence: true, dueTime: true, emoji: true } }))
    mockSetValue.mockClear()
    mockSetFlexible.mockClear()
    await TestRenderer.act(async () => { await formFields.props.onSuggestSetup() })
    await TestRenderer.act(async () => { await formFields.props.onSuggestEmoji() })
    expect(mockSuggestMutateAsync).toHaveBeenCalledTimes(2)
    expect(mockSetValue).not.toHaveBeenCalled()
    expect(mockSetFlexible).not.toHaveBeenCalled()
  })

  it('ignores a pending emoji suggestion after the title changes', async () => {
    let title = 'Run'
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return title
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll((node: { type: unknown }) => node.type === 'HabitFormFields')[0]
    let proposalPromise!: Promise<HabitFormProposal | null>
    TestRenderer.act(() => {
      proposalPromise = formFields.props.onSuggestEmoji()
    })
    expect(mockSuggestMutateAsync).toHaveBeenCalledOnce()
    mockSetValue.mockClear()
    mockSetFlexible.mockClear()

    title = 'Walk'
    TestRenderer.act(() => formFields.props.onSuggestionContextChange())

    let proposal: HabitFormProposal | null | undefined
    await TestRenderer.act(async () => {
      resolveSuggestion({
        emoji: '🏃',
        frequencyUnit: 'Week',
        frequencyQuantity: 2,
        days: [],
        isFlexible: true,
        flexibleTarget: 2,
        dueTime: '07:00',
        subHabits: ['Old step'],
        checklistItems: ['Old checklist'],
      })
      proposal = await proposalPromise
    })

    expect(proposal).toBeNull()
    expect(mockSetFlexible).not.toHaveBeenCalled()
    expect(mockSetValue).not.toHaveBeenCalled()
    const editor = tree.root.findAll((node: { type: unknown }) => node.type === SubHabitEditor)[0]
    expect(editor.props.subHabits).toEqual([])
  })

  it('ignores a pending Astra suggestion after the title changes', async () => {
    let title = 'Run'
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return title
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll((node: any) => node.type === 'HabitFormFields')[0]
    let proposalPromise!: Promise<HabitFormProposal | null>
    TestRenderer.act(() => {
      proposalPromise = formFields.props.onSuggestSetup()
    })
    expect(mockSuggestMutateAsync).toHaveBeenCalledOnce()
    mockSetValue.mockClear()
    mockSetFlexible.mockClear()

    title = 'Walk'
    TestRenderer.act(() => formFields.props.onSuggestionContextChange())

    let proposal: HabitFormProposal | null | undefined
    await TestRenderer.act(async () => {
      resolveSuggestion({
        emoji: '🏃',
        frequencyUnit: 'Week',
        frequencyQuantity: 2,
        days: [],
        isFlexible: true,
        flexibleTarget: 2,
        dueTime: '07:00',
        subHabits: ['Old step'],
        checklistItems: ['Old checklist'],
      })
      proposal = await proposalPromise
    })

    expect(proposal).toBeNull()
    expect(mockSetFlexible).not.toHaveBeenCalled()
    expect(mockSetValue).not.toHaveBeenCalled()
    const editor = tree.root.findAll((node: any) => node.type === SubHabitEditor)[0]
    expect(editor.props.subHabits).toEqual([])
  })

  it('creates the habit and closes on a successful submit', async () => {
    const onClose = vi.fn()
    const onCreated = vi.fn()
    const tree = renderModal(<CreateHabitModal open onClose={onClose} onCreated={onCreated} />)

    await TestRenderer.act(async () => {
await Promise.resolve()
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })

    expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1)
    expect(onCreated).toHaveBeenCalledOnce()
    expect(mockSuggestMutateAsync).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mockShowError).not.toHaveBeenCalled()
  })

  it('keeps the create screen action waiting from the request start until the screen has left', async () => {
    let releaseCreate!: (value: object) => void
    mockCreateMutateAsync.mockImplementationOnce(() => new Promise((resolve) => { releaseCreate = resolve }))
    const onClose = vi.fn()
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={onClose} />)
    expect(findSubmit(tree.root).props.accessibilityState.busy).toBe(false)
    await TestRenderer.act(async () => {
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })
    expect(findSubmit(tree.root).props.accessibilityState).toMatchObject({ busy: true, disabled: true })
    expect(findSubmit(tree.root).findAll((node: any) => node.type === 'View' && node.props.testID === 'skeleton-face')).toHaveLength(1)
    await TestRenderer.act(async () => { releaseCreate({}); await Promise.resolve() })
    expect(onClose).toHaveBeenCalledOnce()
    expect(findSubmit(tree.root).props.accessibilityState.busy).toBe(true)
    await TestRenderer.act(async () => { findSubmit(tree.root).props.onPress?.(); await Promise.resolve() })
    expect(mockCreateMutateAsync).toHaveBeenCalledOnce()
    tree.unmount()
  })

  it('ends the create screen waiting state when the request fails', async () => {
    mockCreateMutateAsync.mockRejectedValueOnce(new Error('offline'))
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={vi.fn()} />)
    await TestRenderer.act(async () => {
      findSubmit(tree.root).props.onPress()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(mockShowError).toHaveBeenCalled()
    expect(findSubmit(tree.root).props.accessibilityState).toMatchObject({ busy: false, disabled: false })
    tree.unmount()
  })

  it('releases the native screen removal guard before the successful create exits', async () => {
    let removalBlocked = true
    function LeaveGuard({ leaving }: Readonly<{ leaving: boolean; requestLeave: () => void }>) {
      removalBlocked = !leaving
      return null
    }
    const onClose = vi.fn(() => expect(removalBlocked).toBe(false))
    const onCreated = vi.fn()
    const tree = renderModal(<CreateHabitModal open presentation="screen" leaveGuard={LeaveGuard} onClose={onClose} onCreated={onCreated} />)
    await TestRenderer.act(async () => { await Promise.resolve() })
    expect(removalBlocked).toBe(true)
    await TestRenderer.act(async () => {
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })
    expect(mockCreateMutateAsync).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
    expect(onCreated).toHaveBeenCalledOnce()
    expect(hasText(tree.root, 'common.discardChangesTitle')).toBe(false)
    expect(mockShowError).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('sends a title without the schedule applied from a Portuguese phrase', async () => {
    const phrase = 'Alongar 3 vezes por semana'
    mockLocale.value = 'pt-BR'
    mockGetValues.mockReturnValue({
      title: phrase,
      frequencyUnit: 'Week',
      frequencyQuantity: 3,
      isFlexible: true,
      dueTime: '',
    })
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)

    TestRenderer.act(() => {
      tree.root.findAll((node: any) => node.type === 'HabitFormFields')[0]?.props.onPhraseOwnershipChange?.({ cadence: true, dueTime: false })
    })

    await TestRenderer.act(async () => {
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })

    expect(mockBuildCreateHabitRequest.mock.calls[0]?.[0]).toMatchObject({ title: 'Alongar' })
  })

  it('keeps an unapplied interval in a one-time habit title', async () => {
    const phrase = 'Run every 2 weeks'
    mockGetValues.mockReturnValue({ title: phrase, frequencyUnit: null, frequencyQuantity: null, dueTime: '' })
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const setOneTime = vi.fn()
    const target = {
      setOneTime,
      setRecurring: vi.fn(),
      setFlexible: vi.fn(),
      setGeneral: vi.fn(),
      setField: vi.fn(),
    }
    const initial = applyHabitPhraseRead(true, readHabitPhrase('Run Monday every 2 weeks', 'en'), false,
      { cadence: false, dueTime: false }, target)
    const ownership = applyHabitPhraseRead(true, readHabitPhrase(phrase, 'en'), false, initial, target)
    TestRenderer.act(() => {
      tree.root.findAll((node: any) => node.type === 'HabitFormFields')[0]?.props.onPhraseOwnershipChange?.(ownership)
    })
    expect(setOneTime).toHaveBeenCalledOnce()

    await TestRenderer.act(async () => {
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })

    expect(mockBuildCreateHabitRequest.mock.calls[0]?.[0]).toMatchObject({ title: phrase })
  })

  it('preserves nested sub-habits after a downgrade', async () => {
    mockGetValues.mockImplementation((field?: unknown) => field === 'title' ? 'Run' : field === 'checklistItems' ? [] : { title: 'Run' })
    mockSuggestMutateAsync.mockResolvedValue({
      emoji: null,
      frequencyUnit: null,
      frequencyQuantity: null,
      days: [],
      isFlexible: false,
      flexibleTarget: null,
      dueTime: null,
      subHabits: ['Warm up'],
      checklistItems: [],
    })
    const modal = <CreateHabitModal open onClose={vi.fn()} />
    const tree = renderModal(modal)
    const formFields = tree.root.findAll((node: any) => node.type === 'HabitFormFields')[0]

    await TestRenderer.act(async () => {
      await formFields.props.onSuggestSetup()
    })
    mockProfileState.hasProAccess = false
    tree.updateModal(<CreateHabitModal open onClose={vi.fn()} />)

    await TestRenderer.act(async () => {
      await Promise.resolve()
      findSubmit(tree.root).props.onPress()
    })

    expect(mockBuildCreateHabitRequest.mock.calls[0]?.[4]).toEqual(['Warm up'])
  })

  it.each([['en', false], ['en', true], ['pt-BR', false], ['pt-BR', true]] as const)('keeps habit creation beneath Upgrade and resumes its Back guard in %s (dirty=%s)', async (locale, dirty) => {
    mockLocale.value = locale
    mockProfileState.hasProAccess = false
    mockFormStatus.dirty = dirty
    const onClose = vi.fn()
    const modal = <CreateHabitModal open presentation="screen" onClose={onClose}
      parentHabit={createMockHabit({ id: 'parent-1' })} />
    const tree = renderModal(modal)
    await TestRenderer.act(async () => {
      tree.root.findAll((node) => node.type === 'HabitFormFields')[0].props.onUpgrade()
      await Promise.resolve()
    })
    if (dirty) {
      expect(mockPush).not.toHaveBeenCalled()
      await TestRenderer.act(async () => {
        tree.root.findAll((node) => node.type === DiscardChangesSheet)[0].props.onDiscard()
        await Promise.resolve()
      })
    }
    expect(mockPush).toHaveBeenCalledExactlyOnceWith('/upgrade')
    expect(mockReplace).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    mockFocus.value = false
    tree.updateModal(React.cloneElement(modal))
    TestRenderer.act(() => { expect(dismissTopOverlay('system-back')).toBe(false) })
    mockFocus.value = true
    tree.updateModal(React.cloneElement(modal))
    await TestRenderer.act(async () => {
      expect(dismissTopOverlay('system-back')).toBe(true)
      await Promise.resolve()
    })
    if (dirty) {
      expect(onClose).not.toHaveBeenCalled()
      await TestRenderer.act(async () => {
        tree.root.findAll((node) => node.type === DiscardChangesSheet)[0].props.onDiscard()
        await Promise.resolve()
      })
    }
    expect(onClose).toHaveBeenCalledOnce()
    tree.unmount()
  })

  it('creates a Free standalone sub-habit without navigation', async () => {
    mockProfileState.hasProAccess = false
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} parentHabit={createMockHabit({ id: 'parent-1' })} />)
    await TestRenderer.act(async () => { findSubmit(tree.root).props.onPress(); await Promise.resolve() })
    expect(mockCreateSubMutateAsync).toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
  })

  it.each(['HABIT_LIMIT_REACHED', 'PAY_GATE'])('shows an inline %s notice without a toast or closing', async (errorCode) => {
    const legacySubHabit = errorCode === 'PAY_GATE'
    const create = legacySubHabit ? mockCreateSubMutateAsync : mockCreateMutateAsync
    create.mockRejectedValueOnce(new ApiClientError(legacySubHabit ? 403 : 400, 'Boundary', { code: errorCode, data: { error: 'Boundary', errorCode } }))
    const close = vi.fn()
    const tree = renderModal(<CreateHabitModal open onClose={close} parentHabit={legacySubHabit ? createMockHabit({ id: 'parent-1' }) : undefined} />)
    mockSetValue.mockClear()
    await TestRenderer.act(async () => { findSubmit(tree.root).props.onPress(); await Promise.resolve() })
    expect(tree.root.findAll((node) => node.props.testID === 'capacity-notice').length).toBeGreaterThan(0)
    expect(mockShowError).not.toHaveBeenCalled()
    expect(mockSetValue).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(findSubmit(tree.root).props.disabled).not.toBe(true)
    expect(tree.root.findAll((node) => node.type === PillButton && (node.props.label ?? node.props.children) === 'common.upgrade')).toHaveLength(legacySubHabit ? 1 : 0)
    const notice = tree.root.findAll((node) => node.props.testID === 'capacity-notice')[0]!
    const texts = notice.findAll((node: { type: unknown }) => node.type === 'Text').map((node: { props: { children: string } }) => node.props.children)
    expect(texts).toContain(legacySubHabit ? 'habits.form.proRequired' : 'habits.form.capacityBody:{"limit":1000}')
    await TestRenderer.act(async () => { findSubmit(tree.root).props.onPress(); await Promise.resolve() })
    expect(create).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledOnce()
  })

  it.each([false, true])('opens Upgrade from a real Pro boundary after guarded sheet dismissal (dirty=%s)', async (dirty) => {
    mockFormStatus.dirty = dirty
    mockCreateMutateAsync.mockRejectedValueOnce(new ApiClientError(403, 'Boundary', { code: 'PAY_GATE' }))
    const close = vi.fn()
    const tree = renderModal(<CreateHabitModal open onClose={close} />)
    await TestRenderer.act(async () => { findSubmit(tree.root).props.onPress(); await Promise.resolve() })
    const upgrade = tree.root.findAll((node) => node.type === PillButton && (node.props.label ?? node.props.children) === 'common.upgrade')
    expect(upgrade).toHaveLength(1)
    sheetTestControls.defer(true)
    await TestRenderer.act(async () => { upgrade[0]!.props.onClick(); await Promise.resolve() })
    if (dirty) {
      expect(sheetTestControls.isDismissPending).toBe(false)
      expect(mockPush).not.toHaveBeenCalled()
      await TestRenderer.act(async () => {
        tree.root.findAll((node) => node.type === PillButton && (node.props.label ?? node.props.children) === 'common.discardChangesAction')[0].props.onClick()
        await Promise.resolve()
      })
      await TestRenderer.act(async () => { sheetTestControls.completeDismissal(); await Promise.resolve() })
    }
    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(mockPush).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    await TestRenderer.act(async () => { sheetTestControls.completeDismissal(); await Promise.resolve() })
    expect(mockPush).toHaveBeenCalledExactlyOnceWith('/upgrade')
    expect(close).toHaveBeenCalledOnce()
    expect(mockShowError).not.toHaveBeenCalled()
  })

  it('keeps the Pro recovery action narrower than its notice', async () => {
    mockCreateMutateAsync.mockRejectedValueOnce(new ApiClientError(403, 'Boundary', { code: 'PAY_GATE' }))
    const tree = renderModal(<CreateHabitModal open presentation="screen" onClose={vi.fn()} />)
    await TestRenderer.act(async () => { findSubmit(tree.root).props.onPress(); await Promise.resolve() })
    const geometry = measureSafeArea(tree.toJSON(), host => {
      if (host.props.testID === 'capacity-notice') return 'notice'
      if (host.type === 'Pressable' && JSON.stringify(host.children ?? []).includes('"common.upgrade"')) return 'upgrade'
    })
    expect(geometry.get('upgrade')!.width).toBeGreaterThan(0)
    expect(geometry.get('upgrade')!.width).toBeLessThan(geometry.get('notice')!.width - 32)
  })

  it('surfaces the validation error and does not create when the form is invalid', async () => {
    mockValidateAll.mockReturnValue('habits.form.errors.title')
    const onClose = vi.fn()
    const tree = renderModal(<CreateHabitModal open onClose={onClose} />)

    await TestRenderer.act(async () => {
await Promise.resolve()
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })

    expect(mockShowError).toHaveBeenCalledWith('habits.form.errors.title')
    expect(mockCreateMutateAsync).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('surfaces a friendly error and stays open when creation fails', async () => {
    mockCreateMutateAsync.mockRejectedValue(new Error('offline'))
    const onClose = vi.fn()
    const tree = renderModal(<CreateHabitModal open onClose={onClose} />)

    await TestRenderer.act(async () => {
await Promise.resolve()
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })

    expect(mockShowError).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each([
    [403, undefined, 'Blocked by the edge', 'errors.api.edgeBlocked'],
    [400, 'VALIDATION_ERROR', en.habits.form.titleTooLong, 'habits.form.titleTooLong'],
    [429, 'RATE_LIMITED', 'Rate limited', 'toast.errors.tooManyRequests'],
    [500, 'INTERNAL_SERVER_ERROR', 'Server failed', 'toast.errors.server'],
  ])('shows the classified create error for %i %s', async (status, code, message, expected) => {
    mockCreateMutateAsync.mockRejectedValue(new ApiClientError(status, message, { code }))
    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    await TestRenderer.act(async () => {
      findSubmit(tree.root).props.onPress()
      await Promise.resolve()
    })
    expect(mockShowError).toHaveBeenCalledWith(expected)
    expect(mockShowError).not.toHaveBeenCalledWith('errors.createHabit')
  })

  it('keeps sub-habit creation available without routing to upgrade', () => {
    const onClose = vi.fn()
    const parentHabit = createMockHabit({ id: 'p-1', title: 'Parent' })

    const tree = renderModal(
      <CreateHabitModal open onClose={onClose} parentHabit={parentHabit} />,
    )

    expect(onClose).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
    expect(hasText(tree.root, 'habits.createSubHabit')).toBe(true)
  })

  it('notifies when an AI suggestion applied nothing', async () => {
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems' || field === 'days') return []
      if (field === 'frequencyUnit') return 'Week'
      if (field === 'frequencyQuantity') return 1
      return {}
    })
    mockSuggestMutateAsync.mockResolvedValue({
      emoji: null,
      frequencyUnit: 'Week',
      frequencyQuantity: 1,
      days: [],
      isFlexible: false,
      flexibleTarget: null,
      dueTime: null,
      subHabits: [],
      checklistItems: [],
    })

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll(
      (node: any) => node.type === 'HabitFormFields',
    )[0]

    await TestRenderer.act(async () => {
      await formFields.props.onSuggestSetup()
    })

    expect(mockShowInfo).toHaveBeenCalledWith('habits.form.aiSuggestEmpty')
    expect(mockShowSuccess).not.toHaveBeenCalled()
  })

  it('surfaces an error when the AI suggestion request fails', async () => {
    mockGetValues.mockImplementation((field?: unknown) =>
      field === 'title' ? 'Swim' : {},
    )
    mockSuggestMutateAsync.mockRejectedValue(new Error('boom'))

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll(
      (node: any) => node.type === 'HabitFormFields',
    )[0]

    await TestRenderer.act(async () => {
      await formFields.props.onSuggestSetup()
    })

    expect(mockShowError).toHaveBeenCalledWith('habits.form.aiSuggestError')
  })

  it('skips the AI request when the title is empty', async () => {
    mockGetValues.mockImplementation((field?: unknown) =>
      field === 'title' ? '' : {},
    )

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll(
      (node: any) => node.type === 'HabitFormFields',
    )[0]

    await TestRenderer.act(async () => {
      await formFields.props.onSuggestSetup()
    })

    expect(mockSuggestMutateAsync).not.toHaveBeenCalled()
  })

  it('ignores a successful full suggestion after the title changes', async () => {
    let title = 'Swim'
    let resolveSuggestion!: (value: Record<string, unknown>) => void
    mockGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return title
      if (field === 'checklistItems') return []
      return {}
    })
    useWatchMock.mockImplementation(({ name }: { name: string }) =>
      name === 'title' ? title : undefined,
    )
    mockSuggestMutateAsync.mockReturnValue(
      new Promise((resolve) => {
        resolveSuggestion = resolve
      }),
    )

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll(
      (node: { type: unknown }) => node.type === 'HabitFormFields',
    )[0]
    mockSetValue.mockClear()
    let request!: Promise<void>
    TestRenderer.act(() => {
      request = formFields.props.onSuggestSetup()
    })

    title = 'Run'
    tree.updateModal(<CreateHabitModal open onClose={vi.fn()} />)
    resolveSuggestion({
      emoji: '🏊',
      frequencyUnit: 'Week',
      frequencyQuantity: 1,
      days: ['Monday'],
      isFlexible: false,
      flexibleTarget: null,
      dueTime: '07:00',
      subHabits: [],
      checklistItems: ['Goggles'],
    })
    await TestRenderer.act(async () => request)

    expect(mockSetValue).not.toHaveBeenCalled()
    expect(mockShowSuccess).not.toHaveBeenCalled()
    expect(mockShowInfo).not.toHaveBeenCalled()
  })

  it('ignores a failed full suggestion after the modal unmounts', async () => {
    let rejectSuggestion!: (error: Error) => void
    mockGetValues.mockImplementation((field?: unknown) =>
      field === 'title' ? 'Swim' : {},
    )
    mockSuggestMutateAsync.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectSuggestion = reject
      }),
    )

    const tree = renderModal(<CreateHabitModal open onClose={vi.fn()} />)
    const formFields = tree.root.findAll(
      (node: { type: unknown }) => node.type === 'HabitFormFields',
    )[0]
    let request!: Promise<void>
    TestRenderer.act(() => {
      request = formFields.props.onSuggestSetup()
    })

    tree.unmount()
    rejectSuggestion(new Error('offline'))
    await TestRenderer.act(async () => request)

    expect(mockSetValue).not.toHaveBeenCalled()
    expect(mockShowSuccess).not.toHaveBeenCalled()
    expect(mockShowInfo).not.toHaveBeenCalled()
    expect(mockShowError).not.toHaveBeenCalled()
  })



  describe('the result dialog of a guided create on a screen', () => {
    function renderGuidedScreen(dueDate: string) {
      mockGuided.value = true
      mockFormStatus.dirty = true
      mockCreateMutateAsync.mockResolvedValue({ id: 'habit-1' })
      mockGetValues.mockImplementation((field?: unknown) => field === 'title' ? 'Internet' : { title: 'Internet', itemType: 'task', dueDate })
      const log = { removalBlocked: true, blockedAtNavigation: [] as boolean[], navigations: [] as string[] }
      function LeaveGuard({ leaving }: Readonly<{ leaving: boolean; requestLeave: () => void }>) {
        log.removalBlocked = !leaving
        return null
      }
      const record = (kind: string) => (path: string) => { log.blockedAtNavigation.push(log.removalBlocked); log.navigations.push(kind + ' ' + path) }
      mockPush.mockImplementation(record('push'))
      mockReplace.mockImplementation(record('replace'))
      const onClose = vi.fn()
      const onCreated = vi.fn()
      const tree = renderModal(<CreateHabitModal open presentation="screen" leaveGuard={LeaveGuard} onClose={onClose} onCreated={onCreated} />)
      return { tree, log, onClose, onCreated }
    }
    async function save(tree: ReturnType<typeof renderModal>) {
      await TestRenderer.act(async () => { await Promise.resolve() })
      await TestRenderer.act(async () => {
        mockGuidedFlow.props?.onSubmit({ stepCount: 3, usedAiRead: false })
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      expect(tree.root.findAll((node: any) => node.props.testID === 'result-dialog').length).toBeGreaterThan(0)
    }
    const pressResult = (tree: ReturnType<typeof renderModal>, label: string) => TestRenderer.act(() => {
      tree.root.findAll((node: any) => node.type === PillButton && node.props.children === label)[0].props.onClick()
    })

    it('opens Hoje as the leave action of the create screen with no discard sheet', async () => {
      const { tree, log, onClose, onCreated } = renderGuidedScreen('2000-01-01')
      await save(tree)
      pressResult(tree, 'result.seeToday')
      expect(log.navigations).toEqual(['replace /(tabs)'])
      expect(log.blockedAtNavigation).toEqual([false])
      expect(mockPush).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
      expect(onCreated).toHaveBeenCalledOnce()
      expect(hasText(tree.root, 'common.discardChangesTitle')).toBe(false)
      tree.unmount()
    })

    it('opens Calendário for a record on another day with no discard sheet', async () => {
      const { tree, log } = renderGuidedScreen('2999-01-01')
      await save(tree)
      pressResult(tree, 'result.seeCalendar')
      expect(log.navigations).toEqual(['replace /(tabs)/calendar'])
      expect(log.blockedAtNavigation).toEqual([false])
      expect(tree.root.findAll((node: any) => node.type === DiscardChangesSheet)[0].props.open).toBe(false)
      tree.unmount()
    })

    it('restarts the flow on Criar outro and does not navigate', async () => {
      const { tree, log, onClose } = renderGuidedScreen('2000-01-01')
      await save(tree)
      pressResult(tree, 'result.createAnother')
      expect(log.navigations).toEqual([])
      expect(onClose).not.toHaveBeenCalled()
      expect(tree.root.findAll((node: any) => node.props.testID === 'result-dialog')).toHaveLength(0)
      tree.unmount()
    })

    it.each(['scrim', 'system-back'] as const)('leaves through %s with no discard sheet', async (exit) => {
      const { tree, log, onClose, onCreated } = renderGuidedScreen('2000-01-01')
      await save(tree)
      TestRenderer.act(() => {
        if (exit === 'scrim') tree.root.findAll((node: any) => node.props.testID === 'result-dialog-scrim')[0].props.onPress()
        else dismissTopOverlay('system-back')
      })
      expect(onClose).toHaveBeenCalledOnce()
      expect(onCreated).toHaveBeenCalledOnce()
      expect(log.navigations).toEqual([])
      expect(tree.root.findAll((node: any) => node.type === DiscardChangesSheet)[0].props.open).toBe(false)
      tree.unmount()
    })
  })

})
