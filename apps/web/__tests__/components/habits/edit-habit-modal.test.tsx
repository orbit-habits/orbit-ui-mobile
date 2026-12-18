import { buildUpdateHabitRequest as buildRealUpdateHabitRequest } from '@orbit/shared/utils'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { habitSuggestionDraftFixture } from '@orbit/shared/test-support/chat-fixtures'
import { expectSmallSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import type { HabitSetupSuggestion } from '@orbit/shared/types/habit'
import type { HabitFormProposal } from '@orbit/shared/utils'

const mockUpdateMutateAsync = vi.fn()
const mockSuggestMutateAsync = vi.fn()
const realEditor = vi.hoisted(() => ({ enabled: false, helpers: null as HabitFormHelpers | null }))
const mockFormReset = vi.fn()
const mockFormResetField = vi.fn()
const mockFormSetValue = vi.fn()
const mockFormGetValues = vi.fn()
const mockFormWatch = vi.fn()
const mockFormRegister = vi.fn(() => ({ name: 'test', onChange: vi.fn(), onBlur: vi.fn(), ref: vi.fn() }))
const mockSetFlexible = vi.fn()
const mockValidateAll = vi.fn()
const mockResetTags = vi.fn()
const mockShowError = vi.fn()
const mockShowSuccess = vi.fn()
const mockShowInfo = vi.fn()
const mockBuildUpdateHabitRequest = vi.hoisted(() => vi.fn((...args: unknown[]): Record<string, unknown> => ({ goalIds: args[4] })))
const mockAssignTagsMutateAsync = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockHabitFormFieldsState = vi.hoisted(() => ({
  onSuggestEmoji: undefined as undefined | (() => HabitFormProposal | null | Promise<HabitFormProposal | null>),
  onSuggestSetup: undefined as undefined | (() => HabitFormProposal | null | Promise<HabitFormProposal | null>),
  onSuggestionContextChange: undefined as undefined | (() => void),
}))

const pushPermission = vi.hoisted(() => ({ subscribe: vi.fn().mockResolvedValue({ permission: 'granted' }) }))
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
  useLocale: () => 'en',
}))

let mockHabitDetailResult: {
  data: unknown
  isPending: boolean
  isFetching?: boolean
  error: unknown
  retry?: () => void
} = { data: null, isPending: false, error: null }

vi.mock('@/hooks/use-habits', () => ({
  useUpdateHabit: () => ({
    mutateAsync: mockUpdateMutateAsync,
    isPending: false,
    error: null,
  }),
  useHabitDetail: () => ({ ...mockHabitDetailResult, refetch: vi.fn().mockResolvedValue(undefined) }),
}))

vi.mock('@/hooks/use-update-habit', () => {

return { useUpdateHabit: () => ({
    mutateAsync: mockUpdateMutateAsync,
    isPending: false,
    error: null,
  }) }
})

vi.mock('@/hooks/use-habit-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-habit-queries')>()
  return { ...actual, useHabitDetail: () => ({ ...mockHabitDetailResult, refetch: vi.fn().mockResolvedValue(undefined) }) }
})

vi.mock('@/hooks/use-habit-form', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/hooks/use-habit-form')>()
  return { useHabitForm: () => {
    if (realEditor.enabled) {
      realEditor.helpers = original.useHabitForm()
      return realEditor.helpers
    }
    return {
      resetModeDrafts: vi.fn(),
      chooseItemType: vi.fn(),
      validationFocusRequest: 0,
      registerDateValidation: () => () => {},
      form: {
        reset: mockFormReset,
        resetField: mockFormResetField,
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
        formState: { isValid: true, isDirty: false, dirtyFields: {} },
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
      setGeneral: vi.fn(),
      toggleDay: vi.fn(),
      formatTimeInput: vi.fn((v: string) => v),
      formatEndTimeInput: vi.fn((v: string) => v),
      validateAll: mockValidateAll,
      clearBackendErrors: vi.fn(),
      reportBackendErrors: vi.fn().mockReturnValue(false),
    }
  } }
})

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

vi.mock('@/hooks/use-tags', () => ({
  useAssignTags: () => ({
    mutateAsync: mockAssignTagsMutateAsync,
    isPending: false,
  }),
}))

vi.mock('@/hooks/use-habit-suggestion', () => ({
  useHabitSuggestion: () => ({
    mutateAsync: mockSuggestMutateAsync,
    isPending: false,
  }),
}))

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({
    showError: mockShowError,
    showSuccess: mockShowSuccess,
    showInfo: mockShowInfo,
  }),
}))

vi.mock('@orbit/shared/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/utils')>()
  return {
    ...actual,
    getErrorMessage: (err: unknown, fallback: string) =>
      err instanceof Error ? err.message : fallback,
  }
})

vi.mock('@/lib/habit-request-builders', () => ({
  buildUpdateHabitRequest: mockBuildUpdateHabitRequest,
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/components/habits/habit-form-fields', () => ({
  HabitFormFields: ({
    children,
    onSuggestEmoji,
    onSuggestSetup,
    onSuggestionContextChange,
    lockedGeneral,
    onToggleGoal,
    selectedGoalIds,
    startDate,
  }: {
    children?: React.ReactNode
    onSuggestEmoji?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
    onSuggestSetup?: () => HabitFormProposal | null | Promise<HabitFormProposal | null>
    onSuggestionContextChange?: () => void
    lockedGeneral?: boolean | null
    onToggleGoal?: (goalId: string) => void
    selectedGoalIds?: string[]
    startDate?: string | null
  }) => {
    mockHabitFormFieldsState.onSuggestEmoji = onSuggestEmoji
    mockHabitFormFieldsState.onSuggestSetup = onSuggestSetup
    mockHabitFormFieldsState.onSuggestionContextChange = onSuggestionContextChange
    return <div data-testid="habit-form-fields">
      <span data-testid="habit-form-fields-locked-general">{String(lockedGeneral)}</span>
      <span data-testid="goal-selection">{JSON.stringify(selectedGoalIds)}</span>
      <span data-testid="start-date">{startDate}</span>
      {onToggleGoal && <button type="button" data-testid="goal-trigger" onClick={() => onToggleGoal('goal-1')}>goal</button>}
      {onToggleGoal && <button type="button" data-testid="second-goal-trigger" onClick={() => onToggleGoal('goal-2')}>second goal</button>}
      {onSuggestSetup && (
        <button
          type="button"
          data-testid="suggest-trigger"
          onClick={() => { void onSuggestSetup() }}
        >
          suggest
        </button>
      )}
      {children}
    </div>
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

describe('EditHabitModal', () => {
  const defaultHabit = createMockHabit({ id: 'h-1', title: 'Exercise', frequencyUnit: 'Day' })

  beforeEach(() => {
    mockBuildUpdateHabitRequest.mockImplementation((...args: unknown[]) => ({ goalIds: args[4] }))
    realEditor.enabled = false
    realEditor.helpers = null
    vi.stubGlobal('Notification', { permission: 'default' })
    vi.clearAllMocks()
    mockHabitDetailResult = { data: null, isPending: false, error: null }
    mockUpdateMutateAsync.mockResolvedValue({})
    mockValidateAll.mockReturnValue(null)
    mockFormWatch.mockImplementation((field?: string) =>
      field === 'title' ? 'Exercise' : undefined,
    )
    mockFormGetValues.mockReturnValue({
      title: 'Exercise',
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

  it('prefills an existing habit with the suggestion while retaining its identity', async () => {
    renderWithProviders(<EditHabitModal open habit={{ ...defaultHabit, intervalWeeks: 2 }} initialSuggestion={{ ...habitSuggestionDraftFixture, days: ['Monday'], existingHabitId: defaultHabit.id }} onOpenChange={vi.fn()} />)
    await waitFor(() => expect(mockFormReset).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 1, days: ['Monday'], title: 'Read', itemType: 'habit', dueTime: '22:00', dueEndTime: '22:15' })))
  })

  it('renders nothing when closed', () => {
    const { container } = renderWithProviders(
      <EditHabitModal open={false} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(container.innerHTML).toBe('')
  })

  it('renders the overlay when open with a habit', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.getByTestId('sheet')).toBeDefined()
  })

  it('shows edit habit title', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.getByText('habits.editHabit')).toBeDefined()
  })

  it('omits the redundant edit description', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.queryByText('habits.form.editDescription')).toBeNull()
  })

  it('starts the sheet body with the habit form', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )

    const form = screen.getByTestId('habit-form-fields').closest('form')
    const body = screen.getByTestId('sheet').querySelector('[data-slot="sheet-body"]')
    expect(body?.firstElementChild).toBe(form)
  })

  it.each([
    ['2026-08-28', '2026-08-28'],
    [undefined, '2026-08-29T00:30:00Z'],
  ])('passes API start date %s to the edit form with legacy timestamp compatibility', (startDate, expected) => {
    const habit = createMockHabit({ startDate, createdAtUtc: '2026-08-29T00:30:00Z' })
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={habit} />,
    )

    expect(screen.getByTestId('start-date').textContent).toBe(expected)
  })

  it('renders cancel and save buttons', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeDefined()
    expect(screen.getByText('common.save')).toBeDefined()
  })

  it('starts permission from Save when the existing habit has a reminder', async () => {
    const values = mockFormGetValues()
    mockFormGetValues.mockReturnValue({ ...values, reminderEnabled: true, dueTime: '09:00' })
    renderWithProviders(<EditHabitModal open onOpenChange={vi.fn()} habit={defaultHabit} />)
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(pushPermission.subscribe).toHaveBeenCalledOnce())
    await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledOnce())
  })

  it('submits through the named Save footer action', async () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )

    expect(sheetSlotButtons('sheet-actions')).toEqual(['common.cancel', 'common.save'])
    expectSmallSheetActions()

    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))

    await waitFor(() => {
      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1)
      expect(mockUpdateMutateAsync.mock.calls[0]![0].data.tagIds).toEqual([])
      expect(mockAssignTagsMutateAsync).not.toHaveBeenCalled()
    })
  })

  it('sends the goal list from the explicit goal action', async () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )

    fireEvent.click(screen.getByTestId('goal-trigger'))
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))

    await waitFor(() => {
      expect(mockUpdateMutateAsync).toHaveBeenCalledWith({
        habitId: 'h-1',
        data: { goalIds: ['goal-1'], tagIds: [] },
      })
    })
  })

  it('omits relationship writes when an unrelated field is saved before authority loads', async () => {
    mockBuildUpdateHabitRequest.mockReturnValueOnce({
      title: 'Exercise daily',
      goalIds: [],
      slipAlertEnabled: false,
    })
    renderWithProviders(
      <EditHabitModal
        open
        onOpenChange={vi.fn()}
        habit={createMockHabit({ tags: [], linkedGoals: [], slipAlertEnabled: false })}
        relationshipFieldsLoaded={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))

    await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledOnce())
    expect(mockUpdateMutateAsync.mock.calls[0]![0].data).toEqual({ title: 'Exercise daily' })
    expect(mockAssignTagsMutateAsync).not.toHaveBeenCalled()
  })

  it('replays a pre-authority goal action onto authoritative goals', async () => {
    const onOpenChange = vi.fn()
    const initialHabit = createMockHabit({ id: 'h-1', linkedGoals: [] })
    const authoritativeHabit = createMockHabit({
      id: 'h-1',
      linkedGoals: [{ id: 'goal-1', title: 'Feel better' }],
    })
    const queryClient = new QueryClient()
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <EditHabitModal
          open
          onOpenChange={onOpenChange}
          habit={initialHabit}
          relationshipFieldsLoaded={false}
        />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('second-goal-trigger'))

    rerender(
      <QueryClientProvider client={queryClient}>
        <EditHabitModal
          open
          onOpenChange={onOpenChange}
          habit={authoritativeHabit}
          relationshipFieldsLoaded
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('goal-selection')).toHaveTextContent('["goal-1","goal-2"]')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))

    await waitFor(() => {
      expect(mockUpdateMutateAsync).toHaveBeenCalledWith({
        habitId: 'h-1',
        data: { goalIds: ['goal-1', 'goal-2'], tagIds: [] },
      })
    })
  })

  it('renders the form fields component', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.getByTestId('habit-form-fields')).toBeDefined()
  })

  it('locks General from the caller-supplied prop when the habit has no children', () => {
    mockHabitDetailResult = {
      data: { ...defaultHabit, id: 'h-1', parentId: '22222222-2222-4222-8222-222222222222', children: [] },
      isPending: false,
      error: null,
    }
    renderWithProviders(
      <EditHabitModal
        open={true}
        onOpenChange={vi.fn()}
        habit={defaultHabit}
        lockedGeneral={true}
      />,
    )
    expect(screen.getByTestId('habit-form-fields-locked-general')).toHaveTextContent('true')
  })

  it('overrides the caller-supplied lockedGeneral prop with the fetched children, avoiding the filtered-habitsById gap', () => {
    mockHabitDetailResult = {
      data: { ...defaultHabit, id: 'h-1', children: [{ isGeneral: false }] },
      isPending: false,
      error: null,
    }
    renderWithProviders(
      <EditHabitModal
        open={true}
        onOpenChange={vi.fn()}
        habit={defaultHabit}
        lockedGeneral={null}
      />,
    )
    expect(screen.getByTestId('habit-form-fields-locked-general')).toHaveTextContent('false')
  })

  it('calls onOpenChange(false) when cancel is clicked', () => {
    const onOpenChange = vi.fn()
    renderWithProviders(
      <EditHabitModal
        open={true}
        onOpenChange={onOpenChange}
        habit={defaultHabit}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows validation error when form validation fails', async () => {
    mockValidateAll.mockReturnValue('End date must be after start date')
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    const form = screen.getByTestId('sheet').querySelector('form')
    fireEvent.submit(form!)
    await waitFor(() => expect(mockShowError).toHaveBeenCalledWith('End date must be after start date'))
    expect(mockUpdateMutateAsync).not.toHaveBeenCalled()
  })

  it('resets form when modal opens with habit data', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(mockFormReset).toHaveBeenCalled()
    expect(mockResetTags).toHaveBeenCalled()
  })

  it('renders nothing visible when habit is null and open is true', () => {
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={null} />,
    )
    expect(screen.getByTestId('sheet')).toBeDefined()
  })

  it('disables the fields and the save button while the habit detail is loading', () => {
    mockHabitDetailResult = { data: null, isPending: true, isFetching: true, error: null }
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.getByRole('group')).toBeDisabled()
    expect(screen.getByRole('group')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('alert')).toBeNull()
    const saveButton = screen.getByText('common.save').closest('button')
    expect(saveButton).toBeDisabled()
  })

  it('states a detail read that cannot run with a retry, never a wait that does not end', () => {
    const retry = vi.fn()
    mockHabitDetailResult = { data: null, isPending: true, isFetching: false, error: null, retry }
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('errors.fetchHabitDetails')
    expect(screen.getByRole('group')).toBeDisabled()
    expect(screen.getByRole('group')).not.toHaveAttribute('aria-busy')
    expect(screen.getByText('common.save').closest('button')).toBeDisabled()
    fireEvent.submit(screen.getByTestId('sheet').querySelector('form')!)
    expect(mockUpdateMutateAsync).not.toHaveBeenCalled()
    const retryButton = screen.getByRole('button', { name: 'common.retry' })
    expect(retryButton).toHaveAttribute('type', 'button')
    fireEvent.click(retryButton)
    expect(retry).toHaveBeenCalledOnce()
    expect(mockUpdateMutateAsync).not.toHaveBeenCalled()
  })

  it('never holds the fields of a habit created offline', () => {
    mockHabitDetailResult = { data: null, isPending: true, isFetching: false, error: null }
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={createMockHabit({ id: 'offline-habit-7' })} />,
    )
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('group')).not.toBeDisabled()
    expect(screen.getByText('common.save').closest('button')).not.toBeDisabled()
  })

  it('enables the fields once the habit detail has loaded', () => {
    mockHabitDetailResult = {
      data: { ...defaultHabit, checklistItems: [], children: [] },
      isPending: false,
      error: null,
    }
    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    expect(screen.getByRole('group')).not.toBeDisabled()
  })

  it('calls onSaved after a successful save', async () => {
    const onSaved = vi.fn()
    renderWithProviders(
      <EditHabitModal
        open={true}
        onOpenChange={vi.fn()}
        habit={defaultHabit}
        onSaved={onSaved}
      />,
    )

    const form = screen.getByTestId('sheet').querySelector('form')
    fireEvent.submit(form!)

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledOnce()
    })
  })

  it.each(['', '   '])('does not request an emoji for an empty title %j', async (title) => {
    mockFormGetValues.mockImplementation((field: unknown) => field === 'title' ? title : undefined)
    renderWithProviders(<EditHabitModal open onOpenChange={vi.fn()} habit={defaultHabit} />)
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
    renderWithProviders(<EditHabitModal open onOpenChange={vi.fn()} habit={defaultHabit} />)
    mockFormSetValue.mockClear()
    await act(async () => { await mockHabitFormFieldsState.onSuggestEmoji!() })
    expect(mockShowError).toHaveBeenCalledWith(message)
    expect(mockFormSetValue).not.toHaveBeenCalled()
  })

  it('keeps the schedule and states the error when the lists fail', async () => {
    mockFormGetValues.mockImplementation((field?: unknown) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      return { title: 'Swim', checklistItems: [] }
    })
    mockSuggestMutateAsync.mockResolvedValue({
      emoji: '🏊', frequencyUnit: 'Week', frequencyQuantity: 1, days: [], isFlexible: true,
      flexibleTarget: 3, dueTime: '07:00', subHabits: [], checklistItems: [], detailsFailed: true,
    })

    renderWithProviders(<EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />)
    mockFormSetValue.mockClear()
    fireEvent.click(screen.getByTestId('suggest-trigger'))
    await waitFor(() => expect(mockShowError).toHaveBeenCalled())

    expect(mockFormSetValue).toHaveBeenCalledWith('dueTime', '07:00', { shouldDirty: true })
    expect(mockShowError).toHaveBeenCalledWith('habits.form.aiSuggestError')
    expect(mockShowSuccess).not.toHaveBeenCalled()
  })

  it.each(['🏊', null])('requests only an emoji and preserves every other entered habit field: %s', async (emoji) => {
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      if (field === 'frequencyUnit') return 'Week'
      if (field === 'frequencyQuantity') return 1
      if (field === 'days') return []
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

    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    mockFormSetValue.mockClear()
    mockSetFlexible.mockClear()
    await act(async () => {
      expect(mockHabitFormFieldsState.onSuggestEmoji).toBeTypeOf('function')
      await mockHabitFormFieldsState.onSuggestEmoji?.()
    })

    expect(mockFormSetValue.mock.calls).toEqual(emoji ? [['emoji', emoji, { shouldDirty: true }]] : [])
    expect(mockSetFlexible).not.toHaveBeenCalled()
    expect(mockSuggestMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ plan: 'schedule-only' }))
  })

  it('applies emoji, schedule, and a checklist from an AI suggestion in edit mode', async () => {
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      if (field === 'frequencyUnit') return 'Week'
      if (field === 'frequencyQuantity') return 1
      if (field === 'days') return []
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

    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    mockFormSetValue.mockClear()
    mockSetFlexible.mockClear()
    fireEvent.click(screen.getByTestId('suggest-trigger'))

    await waitFor(() => {
      expect(mockSetFlexible).toHaveBeenCalled()
    })
    expect(mockFormSetValue).toHaveBeenCalledWith('emoji', '🏊', {
      shouldDirty: true,
    })
    expect(mockFormSetValue).toHaveBeenCalledWith('dueTime', '07:00', {
      shouldDirty: true,
    })
    expect(mockFormSetValue).toHaveBeenCalledWith(
      'checklistItems',
      [
        { text: 'Towel', isChecked: false },
        { text: 'Goggles', isChecked: false },
      ],
      { shouldDirty: true },
    )
    expect(mockShowSuccess).toHaveBeenCalledWith('habits.form.aiSuggestApplied')
  })

  it('ignores a pending emoji suggestion after the title changes', async () => {
    let title = 'Swim'
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return title
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    const onSuggestEmoji = mockHabitFormFieldsState.onSuggestEmoji
    if (!onSuggestEmoji) throw new Error('Expected the suggestion handler')
    let proposalPromise!: Promise<HabitFormProposal | null>
    act(() => {
      proposalPromise = Promise.resolve(onSuggestEmoji())
    })
    await waitFor(() => expect(mockSuggestMutateAsync).toHaveBeenCalledOnce())
    mockFormSetValue.mockClear()
    mockSetFlexible.mockClear()

    title = 'Cycle'
    act(() => mockHabitFormFieldsState.onSuggestionContextChange?.())
    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
      resolveSuggestion({
        emoji: '🏊',
        frequencyUnit: 'Week',
        frequencyQuantity: 2,
        days: [],
        isFlexible: true,
        flexibleTarget: 2,
        dueTime: '07:00',
        subHabits: [],
        checklistItems: ['Old checklist'],
      })
      proposal = await proposalPromise
    })

    expect(proposal).toBeNull()
    expect(mockSetFlexible).not.toHaveBeenCalled()
    expect(mockFormSetValue).not.toHaveBeenCalled()
    expect(mockShowSuccess).not.toHaveBeenCalled()
    expect(mockShowInfo).not.toHaveBeenCalled()
  })

  it('ignores a pending Astra suggestion after the title changes', async () => {
    let title = 'Swim'
    let resolveSuggestion!: (suggestion: HabitSetupSuggestion) => void
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return title
      if (field === 'checklistItems') return []
      return undefined
    })
    mockSuggestMutateAsync.mockImplementation(() => new Promise<HabitSetupSuggestion>((resolve) => {
      resolveSuggestion = resolve
    }))

    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    const onSuggestSetup = mockHabitFormFieldsState.onSuggestSetup
    if (!onSuggestSetup) throw new Error('Expected the suggestion handler')
    let proposalPromise!: Promise<HabitFormProposal | null>
    act(() => {
      proposalPromise = Promise.resolve(onSuggestSetup())
    })
    await waitFor(() => expect(mockSuggestMutateAsync).toHaveBeenCalledOnce())
    mockFormSetValue.mockClear()
    mockSetFlexible.mockClear()

    title = 'Cycle'
    act(() => mockHabitFormFieldsState.onSuggestionContextChange?.())
    let proposal: HabitFormProposal | null | undefined
    await act(async () => {
      resolveSuggestion({
        emoji: '🏊',
        frequencyUnit: 'Week',
        frequencyQuantity: 2,
        days: [],
        isFlexible: true,
        flexibleTarget: 2,
        dueTime: '07:00',
        subHabits: [],
        checklistItems: ['Old checklist'],
      })
      proposal = await proposalPromise
    })

    expect(proposal).toBeNull()
    expect(mockSetFlexible).not.toHaveBeenCalled()
    expect(mockFormSetValue).not.toHaveBeenCalled()
    expect(mockShowSuccess).not.toHaveBeenCalled()
    expect(mockShowInfo).not.toHaveBeenCalled()
  })

  it('shows the empty toast when the AI suggestion applies nothing', async () => {
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Swim'
      if (field === 'checklistItems') return []
      if (field === 'frequencyUnit') return 'Week'
      if (field === 'frequencyQuantity') return 1
      if (field === 'days') return []
      return { title: 'Swim', checklistItems: [] }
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

    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    fireEvent.click(screen.getByTestId('suggest-trigger'))

    await waitFor(() => {
      expect(mockShowInfo).toHaveBeenCalledWith('habits.form.aiSuggestEmpty')
    })
    expect(mockShowSuccess).not.toHaveBeenCalled()
  })

  it('shows the limit-reached toast when the suggestion hits the pay gate', async () => {
    mockFormGetValues.mockImplementation((field?: string) =>
      field === 'title' ? 'Swim' : { title: 'Swim', checklistItems: [] },
    )
    mockSuggestMutateAsync.mockRejectedValue({ data: { errorCode: 'PAY_GATE' } })

    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    fireEvent.click(screen.getByTestId('suggest-trigger'))

    await waitFor(() => {
      expect(mockShowError).toHaveBeenCalledWith(
        'habits.form.aiSuggestLimitReached',
      )
    })
  })

  it('applies a recurring cadence with weekdays from an AI suggestion in edit mode', async () => {
    mockFormGetValues.mockImplementation((field?: string) => {
      if (field === 'title') return 'Walk'
      if (field === 'checklistItems') return []
      return { title: 'Walk', checklistItems: [] }
    })
    mockSuggestMutateAsync.mockResolvedValue({
      emoji: '🚶',
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      days: ['Monday', 'Wednesday'],
      isFlexible: false,
      flexibleTarget: null,
      dueTime: '08:00',
      subHabits: [],
      checklistItems: [],
    })

    renderWithProviders(
      <EditHabitModal open={true} onOpenChange={vi.fn()} habit={defaultHabit} />,
    )
    mockFormSetValue.mockClear()
    fireEvent.click(screen.getByTestId('suggest-trigger'))

    await waitFor(() => {
      expect(mockFormSetValue).toHaveBeenCalledWith(
        'days',
        ['Monday', 'Wednesday'],
        { shouldDirty: true },
      )
    })
    expect(mockFormSetValue).toHaveBeenCalledWith('dueTime', '08:00', {
      shouldDirty: true,
    })
    expect(mockShowSuccess).toHaveBeenCalledWith('habits.form.aiSuggestApplied')
  })

it('ignores the result of a Save after its habit draft has been replaced', async () => {
  let finish!: () => void
  mockUpdateMutateAsync.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
  const onSaved = vi.fn()
  const onOpenChange = vi.fn()
  const client = new QueryClient()
  const first = createMockHabit({ id: 'first', frequencyUnit: 'Day' })
  const view = render(<QueryClientProvider client={client}><EditHabitModal open habit={first} onOpenChange={onOpenChange} onSaved={onSaved} /></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
  await waitFor(() => expect(finish).toBeDefined())
  view.rerender(<QueryClientProvider client={client}><EditHabitModal open habit={{ ...first, id: 'second' }} onOpenChange={onOpenChange} onSaved={onSaved} /></QueryClientProvider>)
  await act(async () => { finish() })
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(onSaved).not.toHaveBeenCalled()
})

  it.each([false, true])('saves the mounted General repeat editor with explicit removal=%s', async (removeReminder) => {
    realEditor.enabled = true
    mockBuildUpdateHabitRequest.mockImplementation((...args: unknown[]) => buildRealUpdateHabitRequest(...args as Parameters<typeof buildRealUpdateHabitRequest>))
    const habit = createMockHabit({ isGeneral: true, frequencyUnit: null, frequencyQuantity: null, reminderEnabled: true, repeatReminder: { intervalMinutes: 30 } })
    const view = renderWithProviders(<EditHabitModal open habit={habit} onOpenChange={vi.fn()} />)
    await waitFor(() => expect(realEditor.helpers!.form.getValues('isGeneral')).toBe(true))
    expect(realEditor.helpers!.form.getValues('reminderEnabled')).toBe(true)
    act(() => {
      realEditor.helpers!.form.setValue('title', 'Water renamed')
      if (removeReminder) realEditor.helpers!.form.setValue('reminderEnabled', false)
    })
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledOnce())
    const request = mockUpdateMutateAsync.mock.calls[0]![0].data
    expect(request.title).toBe('Water renamed')
    if (removeReminder) {
      expect(request.clearRepeatReminder).toBe(true)
      expect(request.repeatReminder).toBeUndefined()
    } else {
      expect(request.repeatReminder).toEqual(habit.repeatReminder)
      expect(request.reminderEnabled).toBe(true)
      expect(request.clearRepeatReminder).toBeUndefined()
    }
    view.unmount()
  })

})
