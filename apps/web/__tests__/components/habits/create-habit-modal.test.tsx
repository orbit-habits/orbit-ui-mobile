import { habitSuggestionDraftFixture } from '@orbit/shared/test-support/chat-fixtures'
import { appConfigSchema } from '@orbit/shared/types/config'
import type { ActiveView } from '@orbit/shared/stores'
import en from '@orbit/shared/i18n/en.json'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { patchNextAppRouterHistory } from '@/__tests__/support/next-app-router-history'
import { expectSmallSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DestinationShell } from '@/components/shell/destination-shell'
import { getCurrentRouteTransitionIntent, resetRouteTransitionIntent } from '@/lib/motion/route-intent'
import { within } from '@testing-library/react'
import { requestHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { useKeyboardShortcuts } from '@/hooks/use-keyboard-shortcuts'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import HabitCreateRoute from '@/app/(app)/habits/new/page'
import { createMockConfigResponse, createMockHabit } from '@orbit/shared/__tests__/factories'
import type { HabitFormProposal } from '@orbit/shared/utils'
import type { HabitSetupSuggestion } from '@orbit/shared/types/habit'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'
import { ApiClientError, applyHabitPhraseRead, readHabitPhrase } from '@orbit/shared/utils'


const mockCreateMutateAsync = vi.fn()
const mockCreateSubMutateAsync = vi.fn()
const mockSuggestMutateAsync = vi.fn()
const mockFormReset = vi.fn()
const mockFormSetValue = vi.fn()
const mockFormGetValues = vi.fn()
const mockFormWatch = vi.fn()
const mockFormRegister = vi.fn(() => ({ name: 'test', onChange: vi.fn(), onBlur: vi.fn(), ref: vi.fn() }))
const mockSetFlexible = vi.fn()
const mockSetGeneral = vi.fn()
const mockView = vi.hoisted(() => ({ value: 'today' as ActiveView }))
const mockValidateAll = vi.fn()
const mockResetTags = vi.fn()
const mockShowError = vi.fn()
const mockPush = vi.fn()
const mockReplace = vi.fn()
const mockBuildCreateHabitRequest = vi.hoisted(() => vi.fn(
  (_form: unknown, _reminders: unknown, _tags: unknown, _goals: unknown, _subHabits: unknown) => ({}),
))
const mockFormStatus = vi.hoisted(() => ({ dirty: false }))
const mockProfileState = vi.hoisted(() => ({ hasProAccess: true }))
const mockLocale = vi.hoisted(() => ({ value: 'en' }))
const mockShell = vi.hoisted(() => ({ wide: false }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => mockShell.wide, useIsDesktop: () => mockShell.wide }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
const mockHabitFormFieldsState = vi.hoisted(() => ({
  onSuggestEmoji: undefined as undefined | (() => HabitFormProposal | null | Promise<HabitFormProposal | null>),
  onSuggestSetup: undefined as undefined | (() => HabitFormProposal | null | Promise<HabitFormProposal | null>),
  onSuggestionContextChange: undefined as undefined | (() => void),
  onPhraseOwnershipChange: undefined as undefined | ((ownership: import('@orbit/shared/utils').HabitPhraseFormOwnership) => void),
}))

const pushPermission = vi.hoisted(() => ({ subscribe: vi.fn(async () => ({ permission: 'granted' })) }))
vi.mock('@/hooks/use-push-notification-preferences', () => ({
  ensurePushSubscription: pushPermission.subscribe,
  isPushNotificationSupported: () => true,
}))
vi.mock('@/hooks/use-push-subscriptions', () => ({
  usePushSubscriptions: () => ({ count: 0, max: 5, isCurrentDeviceRegistered: false, isLoading: false, isError: false }),
}))

vi.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (key: string, params?: Record<string, unknown>) => {
      if (params && Object.keys(params).length > 0) {
        return `${key}(${JSON.stringify(params)})`
      }
      return key
    }
    return t
  },
  useLocale: () => mockLocale.value,
}))

vi.mock('next/navigation', () => ({
  usePathname: () => '/habits/new',
  useSearchParams: () => new URLSearchParams('from=%2Fprogress'),
  useParams: () => ({}),
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: vi.fn(),
    refresh: vi.fn(),
  }),
}))

vi.mock('@/hooks/use-habits', () => ({
  useCreateHabit: () => ({
    mutateAsync: mockCreateMutateAsync,
    isPending: false,
    error: null,
  }),
  useCreateSubHabit: () => ({
    mutateAsync: mockCreateSubMutateAsync,
    isPending: false,
    error: null,
  }),
}))

vi.mock('@/hooks/use-create-habit', () => {

return { useCreateHabit: () => ({
    mutateAsync: mockCreateMutateAsync,
    isPending: false,
    error: null,
  }) }
})

vi.mock('@/hooks/use-create-sub-habit', () => {

return { useCreateSubHabit: () => ({
    mutateAsync: mockCreateSubMutateAsync,
    isPending: false,
    error: null,
  }) }
})

vi.mock('@/hooks/use-profile', () => ({
  useHasProAccess: () => mockProfileState.hasProAccess,
  useProfile: () => ({
    profile: { name: '', email: 'person@example.test', hasProAccess: mockProfileState.hasProAccess },
  }),
}))

vi.mock('@/hooks/use-config', () => ({
  useConfig: () => ({ config: appConfigSchema.parse(createMockConfigResponse({ sub_habits: { enabled: true, planRequirement: 'Pro' } })) }),
}))

vi.mock('@/hooks/use-habit-suggestion', () => ({
  useHabitSuggestion: () => ({
    mutateAsync: mockSuggestMutateAsync,
    isPending: false,
  }),
}))

vi.mock('@/hooks/use-habit-form', () => ({
  useHabitForm: () => ({
    resetModeDrafts: vi.fn(),
    chooseItemType: vi.fn(),
    validationFocusRequest: 0,
    registerDateValidation: () => () => {},
    reportBackendErrors: vi.fn(() => false),
    form: {
      reset: mockFormReset,
      setValue: mockFormSetValue,
      getValues: (field?: string) => {
        if (field === 'itemType') return 'habit'
        const values = mockFormGetValues(field)
        if (field && values && typeof values === 'object' && !Array.isArray(values)) return (values as Record<string, unknown>)[field]
        return values
      },
      trigger: vi.fn().mockResolvedValue(true),
      getFieldState: () => ({ invalid: false, isDirty: false, isTouched: false, isValidating: false, error: undefined }),
      watch: mockFormWatch,
      register: mockFormRegister,
      formState: { isValid: true, get isDirty() { return mockFormStatus.dirty } },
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
    formatTimeInput: vi.fn((v: string) => v),
    formatEndTimeInput: vi.fn((v: string) => v),
    validateAll: mockValidateAll,
    clearBackendErrors: vi.fn(),
  }),
}))

vi.mock('@/hooks/use-tag-selection', () => ({
  useTagSelection: () => ({
    selectedTagIds: [],
    atTagLimit: false,
    toggleTag: vi.fn(),
    resetTags: mockResetTags,
    showNewTag: false,
    setShowNewTag: vi.fn(),
    newTagName: '',
    setNewTagName: vi.fn(),
    newTagColor: '#C4530F',
    setNewTagColor: vi.fn(),
    tagColors: ['#C4530F'],
  }),
}))

vi.mock('@/stores/ui-store', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/stores/ui-store')>()
  return {
    ...original,
    setUIAccountScope: vi.fn(),
    useUIStore: Object.assign(() => mockView.value, { getState: original.useUIStore.getState }),
  }
})

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({
    showError: mockShowError,
    showSuccess: vi.fn(),
    showInfo: vi.fn(),
  }),
}))

vi.mock('@orbit/shared/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/utils')>()
  return {
    ...actual,
    formatAPIDate: () => '2025-01-01',
  }
})

vi.mock('@/lib/habit-request-builders', () => ({
  buildCreateHabitRequest: mockBuildCreateHabitRequest,
  buildSubHabitRequest: vi.fn(() => ({})),
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('./habit-form-fields', () => ({
  HabitFormFields: ({
    children,
    onSuggestEmoji,
    onSuggestSetup,
    onSuggestionContextChange,
    onPhraseOwnershipChange,
    onToggleGoal,
  }: {
    children?: React.ReactNode | ((proposedItems: number) => React.ReactNode)
    onSuggestEmoji?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
    onSuggestSetup?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
    onSuggestionContextChange?: () => void
    onPhraseOwnershipChange?: (ownership: { cadence: boolean; dueTime: boolean }) => void
    onToggleGoal: (goalId: string) => void
  }) => {
    mockHabitFormFieldsState.onSuggestEmoji = onSuggestEmoji
    mockHabitFormFieldsState.onSuggestSetup = onSuggestSetup
    mockHabitFormFieldsState.onSuggestionContextChange = onSuggestionContextChange
    mockHabitFormFieldsState.onPhraseOwnershipChange = onPhraseOwnershipChange
    return (
      <div data-testid="habit-form-fields">
        {onSuggestSetup && (
          <button type="button" data-testid="suggest-trigger" onClick={() => { void onSuggestSetup() }}>
            suggest
          </button>
        )}
        <button type="button" data-testid="goal-trigger" onClick={() => onToggleGoal('goal-free')}>
          goal
        </button>
        <button type="button" data-testid="apply-phrase" onClick={() => onPhraseOwnershipChange?.({ cadence: true, dueTime: false })}>
          apply phrase
        </button>
        {typeof children === 'function' ? children(0) : children}
      </div>
    )
  },
}))

vi.mock('@/components/habits/habit-form-fields', () => ({
  HabitFormFields: ({
    children,
    onSuggestEmoji,
    onSuggestSetup,
    onSuggestionContextChange,
    onPhraseOwnershipChange,
    onToggleGoal,
  }: {
    children?: React.ReactNode | ((proposedItems: number) => React.ReactNode)
    onSuggestEmoji?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
    onSuggestSetup?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
    onSuggestionContextChange?: () => void
    onPhraseOwnershipChange?: (ownership: { cadence: boolean; dueTime: boolean }) => void
    onToggleGoal: (goalId: string) => void
  }) => {
    mockHabitFormFieldsState.onSuggestEmoji = onSuggestEmoji
    mockHabitFormFieldsState.onSuggestSetup = onSuggestSetup
    mockHabitFormFieldsState.onSuggestionContextChange = onSuggestionContextChange
    mockHabitFormFieldsState.onPhraseOwnershipChange = onPhraseOwnershipChange
    return (
      <div data-testid="habit-form-fields">
        <input aria-label="draft" defaultValue="" />
        {onSuggestSetup && (
          <button type="button" data-testid="suggest-trigger" onClick={() => { void onSuggestSetup() }}>
            suggest
          </button>
        )}
        <button type="button" data-testid="goal-trigger" onClick={() => onToggleGoal('goal-free')}>
          goal
        </button>
        <button type="button" data-testid="apply-phrase" onClick={() => onPhraseOwnershipChange?.({ cadence: true, dueTime: false })}>
          apply phrase
        </button>
        {typeof children === 'function' ? children(0) : children}
      </div>
    )
  },
}))


function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  )
}

function HabitCreateRouter({ nextHistory }: Readonly<{ nextHistory: ReturnType<typeof patchNextAppRouterHistory> }>) {
  const [route, setRoute] = React.useState({ href: location.pathname + location.search, creationRendered: true })
  const { href, creationRendered } = route
  React.useLayoutEffect(() => {
    nextHistory.restoreTraversal.mockImplementation((restoredHref, routerState) => {
      const restored = new URL(restoredHref)
      setRoute({ href: restored.pathname + restored.search, creationRendered: JSON.stringify(routerState).includes('habits') })
    })
    const tree = creationRendered ? ['', { children: ['habits', { children: ['new', { children: ['__PAGE__', {}] }] }] }] : ['', { children: ['__PAGE__', {}] }]
    history.replaceState(Object.assign({}, history.state, { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree, renderedSearch: '' } }), '', href)
  }, [route, href, creationRendered, nextHistory])
  return creationRendered
    ? <CreateHabitModal open presentation="screen" onOpenChange={() => setRoute({ href: '/', creationRendered: false })} />
    : <div>Today</div>
}

async function traverseHistory(direction: 'back' | 'forward') {
  await act(async () => {
    await new Promise<void>((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true })
      history[direction]()
    })
  })
}


describe('CreateHabitModal', () => {
  it.each(['today', 'all', 'general'] as const)('uses the production create default in %s', async (view) => {
    mockView.value = view
    renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={vi.fn()} />)
    await act(async () => { await Promise.resolve() })
    expect(mockSetGeneral).toHaveBeenCalledTimes(view === 'general' ? 1 : 0)
  })

  let nextHistory: ReturnType<typeof patchNextAppRouterHistory>
  afterEach(() => { nextHistory.restore(); sheetTestControls.defer(false) })
  beforeEach(() => {
    nextHistory = patchNextAppRouterHistory()
    vi.stubGlobal('Notification', { permission: 'default' })
    Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true })
    vi.clearAllMocks()
    mockView.value = 'today'
    mockFormStatus.dirty = false
    mockShell.wide = false
    resetRouteTransitionIntent()
    mockHabitFormFieldsState.onSuggestSetup = undefined
    mockProfileState.hasProAccess = true
    mockLocale.value = 'en'
    mockCreateMutateAsync.mockResolvedValue({})
    mockCreateSubMutateAsync.mockResolvedValue({})
    mockValidateAll.mockReturnValue(null)
    mockFormWatch.mockImplementation((field?: string) => {
      switch (field) {
        case 'title':
          return 'Test Habit'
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
    mockFormGetValues.mockReturnValue({
      title: 'Test Habit',
      description: '',
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      days: [],
      isBadHabit: false,
      isGeneral: false,
      isFlexible: false,
      dueDate: '2025-01-01',
      dueTime: '',
      dueEndTime: '',
      endDate: '',
      reminderEnabled: false,
      scheduledReminders: [],
      slipAlertEnabled: false,
      checklistItems: [],
    })
  })

  it('opens a suggestion with its complete type, schedule and checklist prefilled', async () => {
    renderWithProviders(<CreateHabitModal open initialSuggestion={habitSuggestionDraftFixture} onOpenChange={vi.fn()} />)
    await waitFor(() => expect(mockFormReset).toHaveBeenCalledWith(expect.objectContaining({ title: 'Read', itemType: 'habit', emoji: '📖', dueTime: '22:00', dueEndTime: '22:15', checklistItems: [{ text: 'Choose a book', isChecked: false }, { text: 'Read a page', isChecked: false }] })))
  })

  it('renders the pushed creation header and back control', () => {
    renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'common.back' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'habits.form.newHabit' })).not.toBeInTheDocument()
  })

  it.each(['a frame', 'no frame'])('shows the deferred screen before its form mounts, then mounts it with %s', async (frame) => {
    if (frame === 'no frame') vi.stubGlobal('requestAnimationFrame', () => 0)
    renderWithProviders(<CreateHabitModal open presentation="screen" deferFields onOpenChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'common.back' })).toBeInTheDocument()
    expect(screen.queryByTestId('habit-form-fields')).toBeNull()
    fireEvent.change(await screen.findByRole('textbox', { name: 'draft' }), { target: { value: 'Read' } })
    expect(screen.getByRole('textbox', { name: 'draft' })).toHaveValue('Read')
    vi.unstubAllGlobals()
  })

  it('returns on clean screen Back without a discard sheet', async () => {
    const close = vi.fn()
    renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={close} />)
    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    await waitFor(() => expect(close).toHaveBeenCalledWith(false))
    expect(screen.queryByText('common.discardChangesTitle')).toBeNull()
  })

  it.each([false, true])('guards browser Back after router restoration with dirty=%s', async (dirty) => {
    history.pushState(null, '', '/habits/new?from=%2F')
    mockFormStatus.dirty = dirty
    const routerRestore = vi.fn()
    window.addEventListener('popstate', routerRestore)
    const close = vi.fn(() => history.replaceState(null, '', '/'))
    const mounted = renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={close} />)
    try {
      fireEvent.change(screen.getByRole('textbox', { name: 'draft' }), { target: { value: 'Keep this draft' } })
      act(() => history.back())
      if (dirty) {
        await waitFor(() => expect(screen.getByText('common.discardChangesTitle')).toBeInTheDocument())
        expect(close).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: 'common.keepEditing' }))
        expect(screen.getByRole('textbox', { name: 'draft' })).toHaveValue('Keep this draft')
        act(() => history.back())
        await waitFor(() => expect(screen.getByText('common.discardChangesTitle')).toBeInTheDocument())
        fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
      }
      await waitFor(() => expect(close).toHaveBeenCalledOnce())
      expect(location.pathname).toBe('/')
      expect(routerRestore).toHaveBeenCalled()
    } finally {
      mounted.unmount()
      window.removeEventListener('popstate', routerRestore)
    }
  })

  it.each(['en', 'pt-BR'])('replays browser Back during Keep editing exit in %s', async (locale) => {
    mockLocale.value = locale
    mockFormStatus.dirty = true
    history.pushState(null, '', '/habits/new?from=%2F')
    const close = vi.fn(() => history.replaceState(null, '', '/'))
    const mounted = renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={close} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'draft' }), { target: { value: 'Keep this draft' } })
    act(() => history.back())
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.keepEditing' })).toBeInTheDocument())
    sheetTestControls.defer(true)
    fireEvent.click(screen.getByRole('button', { name: 'common.keepEditing' }))
    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(screen.getByTestId('sheet')).toBeInTheDocument()
    await traverseHistory('back')
    await waitFor(() => expect(history.state.orbitHabitCreateSentinel).toBe(true))
    expect(close).not.toHaveBeenCalled()
    act(() => sheetTestControls.completeDismissal())
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.keepEditing' })).toBeInTheDocument())
    expect(screen.getByRole('textbox', { name: 'draft' })).toHaveValue('Keep this draft')
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.keepEditing' }))
    act(() => sheetTestControls.completeDismissal())
    expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
    act(() => history.back())
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.discardChangesAction' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
    act(() => sheetTestControls.completeDismissal())
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    expect(location.pathname).toBe('/')
    mounted.unmount()
  })

  it.each([
    ['direct', false], ['navigated', false], ['direct', true], ['navigated', true],
  ])('returns the successful %s screen create to Today with deferred restoration=%s', async (entry, deferRestoration) => {
    if (deferRestoration) {
      nextHistory.restore()
      nextHistory = patchNextAppRouterHistory({ deferRestoration: true })
    }
    if (entry === 'navigated') {
      history.pushState(null, '', '/')
      history.pushState(null, '', '/habits/new?from=%2F')
    } else history.replaceState(null, '', '/habits/new?from=%2F')
    mockFormStatus.dirty = true
    const mounted = renderWithProviders(<HabitCreateRouter nextHistory={nextHistory} />)
    try {
      await act(async () => { await Promise.resolve() })
      nextHistory.writes.replaceState.mockClear()
      fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))
      await waitFor(() => expect(nextHistory.writes.replaceState).toHaveBeenCalledWith(expect.objectContaining({ __NA: true }), '', '/'))
      await waitFor(() => expect(location.pathname).toBe('/'))
      expect(mockCreateMutateAsync).toHaveBeenCalledOnce()
      expect(screen.getByText('Today')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /habits.create(?:Habit|Task)/ })).toBeNull()
      expect(nextHistory.restoreTraversal).toHaveBeenCalledTimes(2)
      expect(screen.queryByText('common.discardChangesTitle')).toBeNull()
      expect(mockShowError).not.toHaveBeenCalled()
      nextHistory.restoreTraversal.mockClear()
      await traverseHistory('forward')
      expect(nextHistory.restoreTraversal).toHaveBeenCalledOnce()
      expect(JSON.stringify(nextHistory.restoreTraversal.mock.calls)).not.toContain('habits')
      expect(location.pathname).toBe('/')
      expect(screen.getByText('Today')).toBeInTheDocument()
      expect(mounted.container.querySelector('[data-habit-create-screen]')).toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  it.each([
    ['direct', 'browser Back'], ['navigated', 'browser Back'],
    ['direct', 'screen Back'], ['navigated', 'screen Back'],
  ])('returns the clean %s %s exit to Today after an eager router restore', async (entry, exit) => {
    if (entry === 'navigated') {
      history.pushState(null, '', '/')
      history.pushState(null, '', '/habits/new?from=%2F')
    } else history.replaceState(null, '', '/habits/new?from=%2F')
    renderWithProviders(<HabitCreateRouter nextHistory={nextHistory} />)
    nextHistory.writes.replaceState.mockClear()
    if (exit === 'browser Back') act(() => history.back())
    else fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    await waitFor(() => expect(nextHistory.writes.replaceState).toHaveBeenCalledWith(expect.objectContaining({ __NA: true }), '', '/'))
    await waitFor(() => expect(location.pathname).toBe('/'))
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.queryByText('common.discardChangesTitle')).toBeNull()
    nextHistory.restoreTraversal.mockClear()
    await traverseHistory('forward')
    expect(JSON.stringify(nextHistory.restoreTraversal.mock.calls)).not.toContain('habits')
    expect(location.pathname).toBe('/')
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /habits.create(?:Habit|Task)/ })).toBeNull()
  })

  it.each(['common.keepEditing', 'close-overlay'])('forgets a rejected destination before Back after %s', async (cancelAction) => {
    mockFormStatus.dirty = true
    const close = vi.fn()
    const rejectedDestination = vi.fn()
    renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={close} />)
    act(() => requestHabitCreateNavigation(rejectedDestination))
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: cancelAction }))
    expect(rejectedDestination).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
    await waitFor(() => expect(close).toHaveBeenCalledWith(false))
    expect(rejectedDestination).not.toHaveBeenCalled()
  })

  it.each(['cancel', 'confirm'] as const)('guards the wide sidebar bell and handles %s through the creation exit', async (choice) => {
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    mockFormStatus.dirty = true
    mockShell.wide = true
    mockPush.mockImplementationOnce((href: string) => history.pushState(null, '', href))
    const close = vi.fn()
    const mounted = renderWithProviders(<DestinationShell onCreate={vi.fn()}>
      <CreateHabitModal open presentation="screen" onOpenChange={close} />
    </DestinationShell>)
    fireEvent.change(screen.getByRole('textbox', { name: 'draft' }), { target: { value: 'Keep this draft' } })
    const sidebar = mounted.container.querySelector<HTMLElement>('[data-shell-sidebar]')!
    const bell = within(sidebar).getByRole('button', { name: 'notifications.bell' })
    resetRouteTransitionIntent()
    fireEvent.click(bell)
    expect(mockPush).not.toHaveBeenCalled()
    expect(getCurrentRouteTransitionIntent()).toBe('neutral')
    expect(screen.getByText('common.discardChangesTitle')).toBeInTheDocument()
    if (choice === 'cancel') {
      fireEvent.click(screen.getByRole('button', { name: 'common.keepEditing' }))
      expect(screen.getByRole('textbox', { name: 'draft' })).toHaveValue('Keep this draft')
      expect(location.pathname).toBe('/habits/new')
      expect(mockPush).not.toHaveBeenCalled()
      expect(getCurrentRouteTransitionIntent()).toBe('neutral')
      fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
      fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
      await waitFor(() => expect(close).toHaveBeenCalledWith(false))
      expect(mockPush).not.toHaveBeenCalled()
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
      await waitFor(() => expect(location.pathname).toBe('/notifications'))
      expect(mockPush).toHaveBeenCalledExactlyOnceWith('/notifications')
      expect(close).not.toHaveBeenCalled()
      mounted.unmount()
      await traverseHistory('back')
      expect(location.pathname).toBe('/habits/new')
      await traverseHistory('forward')
      expect(location.pathname).toBe('/notifications')
    }
    mounted.unmount()
    mockPush.mockReset()
  })

  it('removes the creation sentinel after native fragment navigation and approved Back', async () => {
    history.pushState(null, '', '/calendar')
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    mockFormStatus.dirty = true
    const close = vi.fn(() => history.replaceState(null, '', '/search'))
    const mounted = renderWithProviders(<><a href="#orbit-main">skip</a><main id="orbit-main"><CreateHabitModal open presentation="screen" onOpenChange={close} /></main></>)
    const beforeFragment = history.length
    fireEvent.click(screen.getByRole('link', { name: 'skip' }))
    await waitFor(() => expect(location.hash).toBe('#orbit-main'))
    expect(history.length).toBe(beforeFragment + 1)
    expect(screen.queryByText('common.discardChangesTitle')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
    await waitFor(() => expect(close).toHaveBeenCalledWith(false))
    mounted.unmount()
    await traverseHistory('back')
    expect(location.pathname).toBe('/search')
    await traverseHistory('back')
    expect(location.pathname).toBe('/calendar')
  })

  it('keeps fragment Back and Forward in-page and guards leaving after multiple fragments', async () => {
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    mockFormStatus.dirty = true
    const close = vi.fn(() => history.replaceState(null, '', '/search'))
    const mounted = renderWithProviders(<><a href="#orbit-main">skip</a><a href="#details">details</a><main id="orbit-main"><CreateHabitModal open presentation="screen" onOpenChange={close} /><div id="details" /></main></>)
    fireEvent.change(screen.getByRole('textbox', { name: 'draft' }), { target: { value: 'Keep this draft' } })
    fireEvent.click(screen.getByRole('link', { name: 'skip' }))
    await waitFor(() => expect(location.hash).toBe('#orbit-main'))
    fireEvent.click(screen.getByRole('link', { name: 'details' }))
    await waitFor(() => expect(location.hash).toBe('#details'))

    await traverseHistory('back')
    expect(location.hash).toBe('#orbit-main')
    expect(screen.queryByText('common.discardChangesTitle')).toBeNull()
    await traverseHistory('forward')
    expect(location.hash).toBe('#details')
    expect(screen.queryByText('common.discardChangesTitle')).toBeNull()
    await traverseHistory('back')
    await traverseHistory('back')
    expect(location.hash).toBe('')
    expect(screen.queryByText('common.discardChangesTitle')).toBeNull()

    act(() => history.back())
    await waitFor(() => expect(screen.getByText('common.discardChangesTitle')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'common.keepEditing' }))
    expect(close).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: 'draft' })).toHaveValue('Keep this draft')
    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
    await waitFor(() => expect(close).toHaveBeenCalledWith(false))
    mounted.unmount()
    await traverseHistory('back')
    expect(location.pathname).toBe('/search')
  })

  it('allows an approved pushed destination after clearing forward history', async () => {
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    mockFormStatus.dirty = true
    const destination = vi.fn(() => history.pushState(null, '', '/calendar'))
    const mounted = renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={vi.fn()} />)
    act(() => requestHabitCreateNavigation(destination))
    expect(destination).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
    await waitFor(() => expect(location.pathname).toBe('/calendar'))
    expect(destination).toHaveBeenCalledOnce()
    expect(nextHistory.restoreTraversal).toHaveBeenCalledTimes(2)
    mounted.unmount()
    await traverseHistory('back')
    expect(location.pathname).toBe('/habits/new')
  })

  it('guards a desktop navigation chord while the screen is dirty', async () => {
    mockFormStatus.dirty = true
    function Host() {
      useKeyboardShortcuts()
      return <CreateHabitModal open presentation="screen" onOpenChange={vi.fn()} />
    }
    renderWithProviders(<Host />)
    fireEvent.keyDown(document.body, { key: 'g' })
    fireEvent.keyDown(document.body, { key: 'c' })
    expect(mockPush).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'common.discardChangesAction' }))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/calendar'))
  })

  it('renders nothing when closed', () => {
    const { container } = renderWithProviders(
      <CreateHabitModal open={false} onOpenChange={vi.fn()} />,
    )
    expect(container.innerHTML).toBe('')
  })

  it('renders the overlay when open', () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )
    expect(screen.getByTestId('sheet')).toBeDefined()
  })

  it('commits no previous-account form before the close effect runs', async () => {
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    const committedOpen: boolean[] = []
    function Host() {
      const [open, setOpen] = React.useState(true)
      const accountGeneration = useAccountGeneration()
      React.useLayoutEffect(() => {
        if (accountGeneration > initialGeneration) {
          committedOpen.push(Boolean(screen.queryByTestId('sheet')))
        }
      }, [accountGeneration])
      return <CreateHabitModal open={open} onOpenChange={setOpen} />
    }
    const initialGeneration = getAccountGeneration()
    renderWithProviders(<Host />)

    await replaceAccountWith('user-2')

    expect(committedOpen).toContain(false)
    expect(committedOpen).not.toContain(true)
    vi.unstubAllGlobals()
  })

  it('opens for the new account after an account change while closed', async () => {
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    const onOpenChange = vi.fn()
    function Host() {
      const [open, setOpen] = React.useState(false)
      return <>
        <button type="button" onClick={() => setOpen(true)}>open under B</button>
        <CreateHabitModal open={open} onOpenChange={onOpenChange} />
      </>
    }
    renderWithProviders(<Host />)

    await replaceAccountWith('user-2')
    fireEvent.click(screen.getByRole('button', { name: 'open under B' }))

    expect(screen.getByTestId('sheet')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('does not close the next account modal when an old create finishes', async () => {
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    let releaseCreate!: (value: object) => void
    mockCreateMutateAsync.mockImplementationOnce(() => new Promise((resolve) => {
      releaseCreate = resolve
    }))
    const onOpenChange = vi.fn()
    renderWithProviders(<CreateHabitModal open onOpenChange={onOpenChange} />)
    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))
    await waitFor(() => expect(mockCreateMutateAsync).toHaveBeenCalledOnce())

    await replaceAccountWith('user-2')
    onOpenChange.mockClear()
    await act(async () => { releaseCreate({}); await Promise.resolve() })

    expect(onOpenChange).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('keeps the create screen action waiting from the request start until the screen has left', async () => {
    let releaseCreate!: (value: object) => void
    mockCreateMutateAsync.mockImplementationOnce(() => new Promise((resolve) => { releaseCreate = resolve }))
    const close = vi.fn()
    renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={close} />)
    const create = screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ })
    expect(create).not.toHaveAttribute('aria-busy')
    fireEvent.click(create)
    await waitFor(() => expect(create).toHaveAttribute('aria-busy', 'true'))
    expect(create).toBeDisabled()
    expect(create).toHaveTextContent(/habits.create(?:Habit|Task)/)
    expect(create.querySelector('[data-slot="skeleton-face"]')).not.toBeNull()
    await act(async () => { releaseCreate({}); await Promise.resolve() })
    await waitFor(() => expect(close).toHaveBeenCalledWith(false))
    expect(create).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(create)
    expect(mockCreateMutateAsync).toHaveBeenCalledOnce()
  })

  it('ends the create screen waiting state when the request fails', async () => {
    mockCreateMutateAsync.mockRejectedValueOnce(new Error('offline'))
    renderWithProviders(<CreateHabitModal open presentation="screen" onOpenChange={vi.fn()} />)
    const create = screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ })
    fireEvent.click(create)
    await waitFor(() => expect(mockShowError).toHaveBeenCalled())
    await waitFor(() => expect(create).not.toHaveAttribute('aria-busy'))
    expect(create).toBeEnabled()
  })

  it('shows create habit title', () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )
    const matches = screen.getAllByText('habits.form.newHabit')
    expect(matches.length).toBeGreaterThanOrEqual(1)
  })

  it('shows create sub-habit title when parentHabit is provided', () => {
    const parent = createMockHabit({ id: 'parent-1', title: 'Parent' })
    renderWithProviders(
      <CreateHabitModal
        open={true}
        onOpenChange={vi.fn()}
        parentHabit={parent}
      />,
    )
    const texts = screen.getAllByText('habits.createSubHabit')
    expect(texts.length).toBeGreaterThanOrEqual(1)
  })

  it('renders the form fields', () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )
    expect(screen.getByTestId('habit-form-fields')).toBeDefined()
  })

  it('renders named cancel and create actions', () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeDefined()
    expect(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ })).toBeDefined()
  })

  it('starts permission from Save when a reminder was prefilled', async () => {
    const values = mockFormGetValues()
    mockFormGetValues.mockReturnValue({ ...values, reminderEnabled: true, dueTime: '09:00' })
    renderWithProviders(<CreateHabitModal open onOpenChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))
    await waitFor(() => expect(pushPermission.subscribe).toHaveBeenCalledOnce())
    await waitFor(() => expect(mockCreateMutateAsync).toHaveBeenCalledOnce())
  })

  it('submits through the named Create footer action', async () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )

    expect(sheetSlotButtons('sheet-actions')).toEqual(['common.cancel', 'habits.createHabit'])
    expectSmallSheetActions()

    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))

    await waitFor(() => {
      expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1)
    })
    expect(mockSuggestMutateAsync).not.toHaveBeenCalled()
  })

  it.each([
    { subHabitMode: false, label: 'habit' },
    { subHabitMode: true, label: 'sub-habit' },
  ])('keeps an open $label draft and refuses submission after disconnect', async ({ subHabitMode }) => {
    const onOpenChange = vi.fn()
    renderWithProviders(
      <CreateHabitModal
        open
        onOpenChange={onOpenChange}
        parentHabit={subHabitMode ? createMockHabit({ id: 'parent-1' }) : undefined}
      />,
    )

    const draft = screen.getByRole('textbox', { name: 'draft' })
    fireEvent.change(draft, { target: { value: 'Keep this draft' } })
    const offlineStatus = screen.getAllByRole('status')[1]!
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true })
    act(() => { globalThis.dispatchEvent(new Event('offline')) })
    fireEvent.submit(screen.getByTestId('sheet').querySelector('form')!)

    expect(screen.getByText('offline.create.reason')).toBeVisible()
    expect(offlineStatus).toHaveTextContent('offline.create.reason')
    expect(offlineStatus.closest('[data-slot="sheet-actions"]')).toBeInTheDocument()
    expect(screen.getByTestId('habit-form-fields')).toBeInTheDocument()
    expect(draft).toHaveValue('Keep this draft')
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(mockCreateMutateAsync).not.toHaveBeenCalled()
    expect(mockCreateSubMutateAsync).not.toHaveBeenCalled()
  })

  it('sends a title without the schedule applied from a Portuguese phrase', async () => {
    const phrase = 'Alongar 3 vezes por semana'
    mockLocale.value = 'pt-BR'
    mockFormWatch.mockImplementation((field?: string) => field === 'title' ? phrase : undefined)
    mockFormGetValues.mockReturnValue({
      title: phrase,
      frequencyUnit: 'Week',
      frequencyQuantity: 3,
      isFlexible: true,
      dueTime: '',
    })
    renderWithProviders(<CreateHabitModal open onOpenChange={vi.fn()} />)

    fireEvent.click(screen.getByTestId('apply-phrase'))
    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))

    await waitFor(() => expect(mockBuildCreateHabitRequest).toHaveBeenCalled())
    expect(mockBuildCreateHabitRequest.mock.calls[0]?.[0]).toMatchObject({ title: 'Alongar' })
  })

  it('keeps an unapplied interval in a one-time habit title', async () => {
    const phrase = 'Run every 2 weeks'
    mockFormWatch.mockImplementation((field?: string) => field === 'title' ? phrase : undefined)
    mockFormGetValues.mockReturnValue({ title: phrase, frequencyUnit: null, frequencyQuantity: null, dueTime: '' })
    renderWithProviders(<CreateHabitModal open onOpenChange={vi.fn()} />)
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
    act(() => mockHabitFormFieldsState.onPhraseOwnershipChange?.(ownership))
    expect(setOneTime).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))

    await waitFor(() => expect(mockBuildCreateHabitRequest).toHaveBeenCalled())
    expect(mockBuildCreateHabitRequest.mock.calls[0]?.[0]).toMatchObject({ title: phrase })
  })

  it.each(['HABIT_LIMIT_REACHED', 'PAY_GATE'])('keeps the draft and submit enabled with an inline %s notice', async (errorCode) => {
    const legacySubHabit = errorCode === 'PAY_GATE'
    const create = legacySubHabit ? mockCreateSubMutateAsync : mockCreateMutateAsync
    create.mockRejectedValueOnce(new ApiClientError(legacySubHabit ? 403 : 400, 'Boundary', { code: errorCode, data: { error: 'Boundary', errorCode } }))
    const close = vi.fn()
    renderWithProviders(<CreateHabitModal open onOpenChange={close} parentHabit={legacySubHabit ? createMockHabit({ id: 'parent-1' }) : undefined} />)
    await waitFor(() => expect(mockFormReset).toHaveBeenCalled())
    mockFormReset.mockClear()
    const draft = screen.getByRole('textbox', { name: 'draft' })
    fireEvent.change(draft, { target: { value: 'Keep this draft' } })
    const submit = screen.getByRole('button', { name: legacySubHabit ? 'common.create' : 'habits.createHabit' })
    fireEvent.click(submit)
    await waitFor(() => expect(document.querySelector('[data-capacity-notice]')).toBeTruthy())
    expect(draft).toHaveValue('Keep this draft')
    expect(mockShowError).not.toHaveBeenCalled()
    expect(mockFormReset).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(submit).not.toBeDisabled()
    expect(screen.getByText(legacySubHabit ? 'habits.form.proRequired' : 'habits.form.capacityBody({"limit":1000})')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'common.upgrade' }) !== null).toBe(legacySubHabit)
    fireEvent.click(submit)
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(close).toHaveBeenCalledWith(false))
  })

  it.each([false, true])('opens Upgrade from a real Pro boundary after guarded sheet dismissal (dirty=%s)', async (dirty) => {
    mockFormStatus.dirty = dirty
    mockCreateMutateAsync.mockRejectedValueOnce(new ApiClientError(403, 'Boundary', { code: 'PAY_GATE' }))
    const close = vi.fn()
    renderWithProviders(<CreateHabitModal open onOpenChange={close} />)
    await waitFor(() => expect(mockFormReset).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))
    const upgrade = await screen.findByRole('button', { name: 'common.upgrade' })
    sheetTestControls.defer(true)
    fireEvent.click(upgrade)
    if (dirty) {
      expect(sheetTestControls.isDismissPending).toBe(false)
      expect(mockPush).not.toHaveBeenCalled()
      fireEvent.click(await screen.findByRole('button', { name: 'common.discardChangesAction' }))
      act(() => sheetTestControls.completeDismissal())
    }
    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(mockPush).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    act(() => sheetTestControls.completeDismissal())
    await waitFor(() => expect(mockPush).toHaveBeenCalledExactlyOnceWith('/upgrade'))
    expect(close).toHaveBeenCalledWith(false)
    expect(mockShowError).not.toHaveBeenCalled()
  })

  it.each([false, true])('navigates only to Upgrade from the create route (dirty=%s)', async (dirty) => {
    mockFormStatus.dirty = dirty
    mockCreateMutateAsync.mockRejectedValueOnce(new ApiClientError(403, 'Boundary', { code: 'PAY_GATE' }))
    renderWithProviders(<HabitCreateRoute />)
    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'common.upgrade' }))
    if (dirty) {
      expect(mockPush).not.toHaveBeenCalled()
      fireEvent.click(await screen.findByRole('button', { name: 'common.discardChangesAction' }))
    }
    await waitFor(() => expect(mockPush).toHaveBeenCalledExactlyOnceWith('/upgrade'))
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('preserves nested sub-habits in a Free create request', async () => {
    mockProfileState.hasProAccess = false
    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: 'habits.form.addSubHabit' }))
    fireEvent.change(
      screen.getByLabelText('habits.form.subHabitInputLabel({"index":1})'),
      { target: { value: 'Warm up' } },
    )
    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))

    await waitFor(() => expect(mockBuildCreateHabitRequest).toHaveBeenCalled())
    expect(mockBuildCreateHabitRequest.mock.calls[0]?.[4]).toEqual(['Warm up'])
  })

  it('creates a Free standalone sub-habit without an upgrade redirect', async () => {
    mockProfileState.hasProAccess = false
    const onOpenChange = vi.fn()
    renderWithProviders(
      <CreateHabitModal
        open={true}
        onOpenChange={onOpenChange}
        parentHabit={createMockHabit({ id: 'parent-1' })}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'common.create' }))

    await waitFor(() => expect(mockCreateSubMutateAsync).toHaveBeenCalled())
    expect(mockPush).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('keeps goal linking in the create request without a plan gate', async () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )

    fireEvent.click(screen.getByTestId('goal-trigger'))
    fireEvent.click(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ }))

    await waitFor(() => {
      expect(mockValidateAll).toHaveBeenCalledWith(expect.objectContaining({
        selectedGoalIds: ['goal-free'],
      }))
    })
  })

  it('calls onOpenChange(false) when cancel is clicked', () => {
    const onOpenChange = vi.fn()
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={onOpenChange} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows the sub-habit editor without repeating its section name', () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )
    expect(screen.getByRole('button', { name: 'habits.form.addSubHabit' })).toBeDefined()
    expect(screen.queryByText('habits.form.subHabitsQuestion')).toBeNull()
  })

  it('hides sub-habits section when in sub-habit mode', () => {
    const parent = createMockHabit()
    renderWithProviders(
      <CreateHabitModal
        open={true}
        onOpenChange={vi.fn()}
        parentHabit={parent}
      />,
    )
    expect(screen.queryByText('habits.form.subHabitsQuestion')).toBeNull()
    expect(screen.queryByText('habits.form.addSubHabit')).toBeNull()
  })

  it('shows validation error when form validation fails', async () => {
    mockValidateAll.mockReturnValue('Validation failed!')
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )
    const form = screen.getByTestId('sheet').querySelector('form')
    fireEvent.submit(form!)
    await waitFor(() => expect(mockShowError).toHaveBeenCalledWith('Validation failed!'))
    expect(mockCreateMutateAsync).not.toHaveBeenCalled()
    expect(mockCreateSubMutateAsync).not.toHaveBeenCalled()
  })

  it.each([
    [403, undefined, 'Blocked by the edge', 'errors.api.edgeBlocked'],
    [400, 'VALIDATION_ERROR', en.habits.form.titleTooLong, 'habits.form.titleTooLong'],
    [429, 'RATE_LIMITED', 'Rate limited', 'toast.errors.tooManyRequests'],
    [500, 'INTERNAL_SERVER_ERROR', 'Server failed', 'toast.errors.server'],
  ])('shows the classified create error for %i %s', async (status, code, message, expected) => {
    mockCreateMutateAsync.mockRejectedValue(new ApiClientError(status, message, { code }))
    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)
    fireEvent.submit(screen.getByTestId('sheet').querySelector('form')!)
    await waitFor(() => expect(mockShowError).toHaveBeenCalledWith(expected))
    expect(mockShowError).not.toHaveBeenCalledWith('errors.createHabit')
  })

  it('resets form when modal opens', async () => {
    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )
    await waitFor(() => {
      expect(mockFormReset).toHaveBeenCalled()
      expect(mockResetTags).toHaveBeenCalled()
    })
  })

  it('auto-enables reminders when a due time is present in create mode', () => {
    mockFormWatch.mockImplementation((field?: string) => {
      switch (field) {
        case 'dueTime':
          return '09:00'
        case 'reminderEnabled':
          return false
        case 'scheduledReminders':
          return []
        default:
          return undefined
      }
    })

    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )

    expect(mockFormSetValue).toHaveBeenCalledWith('reminderEnabled', true, {
      shouldDirty: true,
    })
  })

  it('auto-disables reminders when due time is cleared and there are no scheduled reminders', () => {
    mockFormWatch.mockImplementation((field?: string) => {
      switch (field) {
        case 'dueTime':
          return ''
        case 'reminderEnabled':
          return true
        case 'scheduledReminders':
          return []
        default:
          return undefined
      }
    })

    renderWithProviders(
      <CreateHabitModal open={true} onOpenChange={vi.fn()} />,
    )

    expect(mockFormSetValue).toHaveBeenCalledWith('reminderEnabled', false, {
      shouldDirty: true,
    })
  })

  it.each(['', '   '])('does not request an emoji for an empty title %j', async (title) => {
    mockFormGetValues.mockImplementation((field: unknown) => field === 'title' ? title : undefined)
    renderWithProviders(<CreateHabitModal open onOpenChange={vi.fn()} />)
    mockFormSetValue.mockClear()
    await act(async () => { await mockHabitFormFieldsState.onSuggestEmoji!() })
    expect(mockSuggestMutateAsync).not.toHaveBeenCalled()
    expect(mockFormSetValue).not.toHaveBeenCalled()
  })

  it.each([
    [new Error('offline'), 'habits.form.aiSuggestError'],
    [{ data: { errorCode: 'PAY_GATE' } }, 'habits.form.aiSuggestLimitReached'],
  ])('reports an emoji request failure and preserves the draft', async (failure, message) => {
    mockFormGetValues.mockImplementation((field: unknown) => field === 'title' ? 'Swim' : undefined)
    mockSuggestMutateAsync.mockRejectedValue(failure)
    renderWithProviders(<CreateHabitModal open onOpenChange={vi.fn()} />)
    mockFormSetValue.mockClear()
    await act(async () => { await mockHabitFormFieldsState.onSuggestEmoji!() })
    expect(mockShowError).toHaveBeenCalledWith(message)
    expect(mockFormSetValue).not.toHaveBeenCalled()
  })

  it.each(['🏊', null])('requests only an emoji and preserves every other entered habit field: %s', async (emoji) => {
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      return { title: 'Swim', checklistItems: [] }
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

    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)
    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
      expect(mockHabitFormFieldsState.onSuggestEmoji).toBeTypeOf('function')
      proposal = await mockHabitFormFieldsState.onSuggestEmoji?.()
    })
    expect(proposal?.setup).toBe(Boolean(emoji))

    expect(mockFormSetValue.mock.calls).toEqual(emoji ? [['emoji', emoji, { shouldDirty: true }]] : [])
    expect(mockSetFlexible).not.toHaveBeenCalled()
  })

  it('writes no emoji, repeat or time over what the person chose when a proposal arrives', async () => {
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      return { title: 'Swim', checklistItems: [] }
    })
    mockSuggestMutateAsync.mockResolvedValue({ emoji: '🏊', frequencyUnit: 'Week', frequencyQuantity: 1, days: [], isFlexible: true, flexibleTarget: 3, dueTime: '07:00', subHabits: [], checklistItems: [] })
    renderWithProviders(<CreateHabitModal open onOpenChange={vi.fn()} />)
    await act(async () => { await Promise.resolve() })
    act(() => mockHabitFormFieldsState.onPhraseOwnershipChange?.({ cadence: false, dueTime: false, chose: { cadence: true, dueTime: true, emoji: true } }))
    mockFormSetValue.mockClear()
    await act(async () => { await mockHabitFormFieldsState.onSuggestSetup?.() })
    await act(async () => { await mockHabitFormFieldsState.onSuggestEmoji?.() })
    expect(mockSuggestMutateAsync).toHaveBeenCalledTimes(2)
    expect(mockFormSetValue).not.toHaveBeenCalled()
    expect(mockSetFlexible).not.toHaveBeenCalled()
  })

  it('applies due time, flexible cadence, and a checklist from an AI suggestion', async () => {
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      return { title: 'Swim', checklistItems: [] }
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

    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)
    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
      proposal = await mockHabitFormFieldsState.onSuggestSetup?.()
    })

    expect(mockSetFlexible).toHaveBeenCalled()
    expect(mockFormSetValue).toHaveBeenCalledWith('dueTime', '07:00', { shouldDirty: true })
    expect(mockFormSetValue).toHaveBeenCalledWith(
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
    mockFormGetValues.mockImplementation((field?: string) => {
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

    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)
    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
      proposal = await mockHabitFormFieldsState.onSuggestSetup?.()
    })

    expect(proposal).toEqual({ setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 })
    expect(mockFormSetValue).not.toHaveBeenCalledWith('checklistItems', expect.anything(), expect.anything())
  })

  it('preserves a sub-habit edit made while an Astra suggestion is pending', async () => {
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Run'
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('button', { name: 'habits.form.addSubHabit' }))

    const onSuggestSetup = mockHabitFormFieldsState.onSuggestSetup
    if (!onSuggestSetup) throw new Error('Expected the suggestion handler')
    let proposalPromise!: Promise<HabitFormProposal | null>
    act(() => {
      proposalPromise = Promise.resolve(onSuggestSetup())
    })
    await waitFor(() => expect(mockSuggestMutateAsync).toHaveBeenCalledOnce())
    fireEvent.change(
      screen.getByLabelText('habits.form.subHabitInputLabel({"index":1})'),
      { target: { value: 'Edited while pending' } },
    )

    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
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

    expect(screen.getByDisplayValue('Edited while pending')).toBeDefined()
    expect(screen.getByDisplayValue('Suggested stretch')).toBeDefined()
    expect(proposal).toEqual({ setup: false, checklist: false, subHabits: true, checklistItems: 0, subHabitItems: 1 })
  })

  it('ignores a pending emoji suggestion after the title changes', async () => {
    let title = 'Run'
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return title
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)
    const onSuggestEmoji = mockHabitFormFieldsState.onSuggestEmoji
    if (!onSuggestEmoji) throw new Error('Expected the suggestion handler')
    let proposalPromise!: Promise<HabitFormProposal | null>
    act(() => {
      proposalPromise = Promise.resolve(onSuggestEmoji())
    })
    await waitFor(() => expect(mockSuggestMutateAsync).toHaveBeenCalledOnce())
    mockFormSetValue.mockClear()
    mockSetFlexible.mockClear()

    title = 'Walk'
    act(() => mockHabitFormFieldsState.onSuggestionContextChange?.())

    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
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
    expect(mockFormSetValue).not.toHaveBeenCalled()
    expect(screen.queryByDisplayValue('Old step')).not.toBeInTheDocument()
  })

  it('ignores a pending Astra suggestion after the title changes', async () => {
    let title = 'Run'
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return title
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    renderWithProviders(<CreateHabitModal open={true} onOpenChange={vi.fn()} />)
    const onSuggestSetup = mockHabitFormFieldsState.onSuggestSetup
    if (!onSuggestSetup) throw new Error('Expected the suggestion handler')
    let proposalPromise!: Promise<HabitFormProposal | null>
    act(() => {
      proposalPromise = Promise.resolve(onSuggestSetup())
    })
    await waitFor(() => expect(mockSuggestMutateAsync).toHaveBeenCalledOnce())
    mockFormSetValue.mockClear()
    mockSetFlexible.mockClear()

    title = 'Walk'
    act(() => mockHabitFormFieldsState.onSuggestionContextChange?.())

    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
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
    expect(mockFormSetValue).not.toHaveBeenCalled()
    expect(screen.queryByDisplayValue('Old step')).not.toBeInTheDocument()
  })
})

describe('create form copy', () => {
  it('names the new habit and keeps its empty submit action available', () => {
    mockFormWatch.mockImplementation((field?: string) => field === 'title' ? '' : undefined)
    renderWithProviders(<CreateHabitModal open onOpenChange={vi.fn()} />)
    expect(screen.getByText('habits.form.newHabit')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /habits.create(?:Habit|Task)/ })).toBeEnabled()
    expect(screen.getByText('habits.form.createWhy')).toBeInTheDocument()
    expect(screen.queryByText('habits.form.createDescription')).toBeNull()
  })
})
