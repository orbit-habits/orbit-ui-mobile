import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { measureDaySurface } from '@/__tests__/support/calendar-grid-geometry'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { habitKeys } from '@orbit/shared/query'
import { queryClient, restoreQueryCache, setQueryCacheScope, QUERY_CACHE_VERSION } from '@/lib/query-client'
import { AccessibilityInfo, StyleSheet, type ViewStyle } from 'react-native'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiClientError, formatLocaleDateTime, isHabitSlipping, normalizeHabitQueryData } from '@orbit/shared/utils'
import type { Time24 } from '@orbit/shared/contracts/forms'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import {
  makeHabitDetail as makeDetail,
  makeEnrichedHabitDetail,
  makeHabitScheduleItem,
  makeMonthlyChildDaySchedule,
  makeTaggedNestedHabitScheduleItem,
  makeHabitDetailScopedChild as makeScopedChild,
  makeHabitDetailScopedParent as makeScopedParent,
  makeLoggedGeneralHabitDetailChild as makeLoggedGeneralChild,
} from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { HabitDetail, HabitMetrics, NormalizedHabit, RescheduleSuggestion } from '@orbit/shared/types/habit'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { DayCircle } from '@/components/kit/day-circle'
import { Press } from '@/components/kit/press'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { LogTimeSheet } from '@/components/habits/log-time-sheet'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { clear as clearOfflineQueue, getAll as getQueuedMutations } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

import { measureStartEdgeIconAction } from '@/__tests__/support/start-edge-icon-action'

vi.mock('@/hooks/use-duplicate-habit', () => ({ useDuplicateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/lib/sentry', () => ({ captureError: vi.fn() }))
const externalLinks = vi.hoisted(() => ({ openURL: vi.fn().mockResolvedValue(undefined) }))
const realPillButtons = vi.hoisted(() => ({ enabled: false }))
vi.mock('react-native', async (importOriginal) => ({ ...await importOriginal<typeof import('react-native')>(), Linking: externalLinks }))
vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))

const clipboard = vi.hoisted(() => ({ setStringAsync: vi.fn().mockResolvedValue(true), getStringAsync: vi.fn() }))
vi.mock('expo-clipboard', () => ({ ...clipboard }))

const TestRenderer = require('react-test-renderer')

interface TestNode {
  type: unknown
  props: { [key: string]: unknown; children?: unknown; onClick?: () => void }
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
  findAllByType: (type: string) => TestNode[]
  findByProps: (props: Record<string, unknown>) => TestNode
}

function viewStyle(node: TestNode): ViewStyle {
  return StyleSheet.flatten(node.props.style ?? {})
}

function textsOf(root: TestNode): string[] {
  return root.findAll((node) => node.type === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants' || node.type === 'PillButton')
    .map((node) => [node.props.children].flat().filter((part) => typeof part === 'string').join(''))
}

function findPillButton(root: TestNode, label: string): TestNode | undefined {
  return root.findAllByType('PillButton').find((node) => (node.props.label ?? node.props.accessibilityLabel ?? node.props.children) === label || node.props.label === label) ?? root.findAllByType('Pressable').find((node) => (node.props.accessibilityLabel === label || node.findAll((child) => child.type === 'Text' && (child.props.label ?? child.props.accessibilityLabel ?? child.props.children) === label).length > 0))
}

const HEADER_LOG_LABELS = ['habits.logHabit', 'habits.detail.undoLog', 'habits.actions.logSlip']

function headerLog(root: TestNode) {
  const button = root.findAll((node) => node.type === 'PillButton' && HEADER_LOG_LABELS.includes(String(node.props.children)))[0]
  if (!button) throw new Error('No log button on the page')
  return { props: { logged: button.props.children === 'habits.detail.undoLog', onPress: (button.props.onClick ?? button.props.onPress) as () => void, disabled: Boolean(button.props.disabled) } }
}

function pressPillButton(root: TestNode, label: string) {
  const action = findPillButton(root, label)
  const onClick = action?.props.onClick ?? action?.props.onPress
  if (typeof onClick !== 'function') throw new Error(`Button not found: ${label}`)
  onClick()
}


function openHistory(tree: { root: TestNode }) {
  const opener = tree.root.findAll((node) => node.props.accessibilityLabel === 'habits.detail.history' && typeof node.props.onPress === 'function')[0]
  if (!opener) throw new Error('No control opens the history')
  TestRenderer.act(() => { (opener.props.onPress as () => void)() })
}

function ringDays(tree: { root: TestNode }): string[] {
  return tree.root.findAll((node) => node.type === DayCircle)[0]!.props.days as string[]
}

function asLeaf() {
  mocks.detail = { ...(mocks.detail ?? makeDetail()), children: [] }
}

function rescueCards(root: TestNode): TestNode[] {
  return root.findAll((node: TestNode) => typeof node.type === 'string' && node.props.role === 'group' && node.props.accessibilityLabel === 'habits.form.proposedByAstra')
}

function openRescueGate() {
  mocks.logs = []
  mocks.metrics = { ...mocks.metrics, currentStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 40, lastCompletedDate: '2026-08-20' }
  mocks.scopedHabits = new Map([['habit-1', { ...makeScopedParent(), isOverdue: true }]])
}

vi.mock('@/hooks/use-correct-habit-dose', () => ({ useCorrectHabitDose: () => ({ mutateAsync: vi.fn(), isPending: false }) }))

const mocks = vi.hoisted(() => ({
  screenFocused: true,
  realTimeField: false,
  realReminderSections: false,
  realHeaderRing: false,
  logs: [] as HabitLog[],
  metrics: {} as HabitMetrics,
  metricsError: false,
  realMetrics: false,
  getStorage: vi.fn(),
  removeStorage: vi.fn(),
  detail: null as HabitDetail | null,
  detailLoading: false,
  realHistory: false,
  detailError: false,
  detailFailure: null as { status: number } | null,
  allHabitsFallback: null as Map<string, NormalizedHabit> | null,
  allHabitsError: false,
  allHabitsLoading: false,
  allHabitsEnabled: undefined as boolean | undefined,
  scopedLoading: false,
  scopedError: false,
  scopedCompleteDay: false,
  allHabits: new Map<string, NormalizedHabit>(),
  scopedHabits: new Map<string, NormalizedHabit>(),
  scopedHabitsByDate: new Map<string, Map<string, NormalizedHabit>>(),
  scopedRequests: [] as { dateFrom: string; includeOverdue: boolean }[],
  log: vi.fn(),
  update: vi.fn(),
  updatePending: false,
  checklist: vi.fn(),
  deleteHabit: vi.fn(),
  routerBack: vi.fn(),
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  setStorage: vi.fn(),
  history: [] as { path: string; selectedDate: string }[],
  hasProAccess: true,
  timeZone: 'UTC',
  profileReady: true,
  weekStartDay: 1,
  focusEffect: null as null | (() => void | (() => void)),
  suggestion: null as RescheduleSuggestion | null,
  rescheduleOptions: [] as { enabled: boolean }[],
  rescheduleError: null as Error | null,
  reschedulePaused: false,
  rescheduleRefetching: false,
  language: 'en',
  uses24HourClock: undefined as boolean | undefined,
  reducedMotion: false,
  realPressTokens: false,
  realHabitRows: false,
  realListRows: false,
  theme: 'dark',
}))

vi.mock('@/lib/motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/motion')>()),
  usePrefersReducedMotion: () => mocks.reducedMotion,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string | number>) => {
      if (key === 'habits.detail.loggedAt') return `${values?.date}, logged at ${values?.time}`
      if (key === 'habits.detail.logDateConfirmMessage') return `${values?.date}: ${values?.name}`
      if (key === 'habits.detail.logDateConfirmUnlogMessage') return `Undo ${values?.name}: ${values?.date}`
      if (key === 'habits.detail.logDateQuestion' || key === 'habits.detail.logDateUnlogQuestion') return `${key}|${values?.name}|${values?.date}`
      if (key === 'habits.detail.summaryAt') return `${values?.summary} at ${values?.time}`
      if (key === 'habits.detail.askAstraSeedDefault') return `${key}:${JSON.stringify({ title: values?.title })}`
      if (key === 'habits.detail.calendarLabel') return `Atividade do hábito em ${values?.month}`
      return key
    },
    i18n: { language: mocks.language },
  }),
}))
vi.mock('expo-router', () => ({
  useIsFocused: () => mocks.screenFocused,
  useRouter: () => ({ back: mocks.routerBack, push: mocks.routerPush, replace: mocks.routerReplace }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    mocks.focusEffect = callback
    React.useEffect(callback, [callback])
  },
}))
vi.mock('@/hooks/use-habit-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-habit-queries')>()
  return {
    useHabitDetail: () => ({ data: mocks.detail, isLoading: mocks.detailLoading, isError: mocks.detailError, error: mocks.detailFailure, refetch: () => {} }),
    useHabitLogs: () => ({ data: mocks.logs }),
    useHabitMetrics: (id: string) => mocks.realMetrics ? actual.useHabitMetrics(id) : ({ data: mocks.metrics, isLoading: false, isError: mocks.metricsError }),
    useHabits: (filters: { dateFrom?: string; includeOverdue?: boolean }, options?: { completeDay?: boolean; enabled?: boolean }) => {
      if (!filters.dateFrom) mocks.allHabitsEnabled = options?.enabled
      if (filters.dateFrom) {
        mocks.scopedCompleteDay = options?.completeDay ?? false
        mocks.scopedRequests.push({ dateFrom: filters.dateFrom, includeOverdue: filters.includeOverdue === true })
      }
      return { data: filters.dateFrom && mocks.scopedLoading ? undefined : { habitsById: filters.dateFrom ? mocks.scopedHabitsByDate.get(filters.dateFrom) ?? mocks.scopedHabits : (options?.enabled && mocks.allHabitsFallback ? mocks.allHabitsFallback : mocks.allHabits), topLevelHabits: [] }, isLoading: filters.dateFrom ? mocks.scopedLoading : mocks.allHabitsLoading, isError: filters.dateFrom ? mocks.scopedError : mocks.allHabitsError, refetch: () => {} }
    },
  }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useSkipHabit: () => ({ mutateAsync: vi.fn(), isPending: false }), useLogHabit: () => ({ mutate: mocks.log, mutateAsync: mocks.log }) }
})

vi.mock('@/hooks/use-update-habit', () => ({
  useUpdateHabit: () => ({ mutate: mocks.update, mutateAsync: mocks.update, isPending: mocks.updatePending }),
}))

vi.mock('@/hooks/use-update-checklist', () => {

return { useUpdateChecklist: () => ({ mutate: mocks.checklist, mutateAsync: mocks.checklist }) }
})

vi.mock('@/hooks/use-delete-habit', () => {

return { useDeleteHabit: () => ({ mutate: mocks.deleteHabit, mutateAsync: mocks.deleteHabit }) }
})

interface OfflineQueueRow {
  id: string
  timestamp: number
  type: string
  endpoint: string
  method: string
  payload: string
  retries: number
  max_retries: number
  meta: string | null
}

const offlineMocks = vi.hoisted(() => {
  const rows = new Map<string, OfflineQueueRow>()
  const serverLoggedHabits = new Set<string>()
  let online = false

  const apiClient = vi.fn((endpoint: string, _options?: Parameters<typeof import('@/lib/api-client').apiClient>[1]) => {
    const habitId = endpoint.match(/^\/api\/habits\/([^/]+)\/log$/)?.[1]
    if (habitId) {
      if (serverLoggedHabits.has(habitId)) serverLoggedHabits.delete(habitId)
      else serverLoggedHabits.add(habitId)
    }
    return Promise.resolve(null)
  })

  return {
    rows,
    serverLoggedHabits,
    apiClient,
    isOnline: () => online,
    setOnline: (value: boolean) => {
      online = value
    },
  }
})

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: { getState: () => ({ isAuthenticated: true, user: { userId: 'account-a' } }), subscribe: () => () => {} },
}))

vi.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({
    execSync: vi.fn(),
    getAllSync: <T,>(sql: string) => {
      if (sql.startsWith('PRAGMA table_info')) return [{ name: 'meta' }] as T[]
      if (sql.startsWith('SELECT * FROM mutation_queue')) {
        return Array.from(offlineMocks.rows.values())
          .sort((first, second) => first.timestamp - second.timestamp) as T[]
      }
      return [] as T[]
    },
    runSync: (sql: string, params: unknown[] = []) => {
      if (sql.startsWith('INSERT OR REPLACE INTO mutation_queue')) {
        const [id, timestamp, type, endpoint, method, payload, retries, maxRetries, meta] = params
        offlineMocks.rows.set(String(id), {
          id: String(id),
          timestamp: Number(timestamp),
          type: String(type),
          endpoint: String(endpoint),
          method: String(method),
          payload: String(payload),
          retries: Number(retries),
          max_retries: Number(maxRetries),
          meta: typeof meta === 'string' ? meta : null,
        })
        return
      }
      if (sql === 'DELETE FROM mutation_queue' || sql.startsWith('DELETE FROM mutation_queue WHERE account_id IS ?')) {
        offlineMocks.rows.clear()
        return
      }
      if (sql.startsWith('DELETE FROM mutation_queue WHERE id = ?')) {
        offlineMocks.rows.delete(String(params[0]))
      }
    },
    getFirstSync: <T,>(sql: string) => (
      sql.startsWith('SELECT COUNT(*) as cnt')
        ? { cnt: offlineMocks.rows.size } as T
        : null as T
    ),
    withTransactionSync: (task: () => void) => task(),
  }),
}))

vi.mock('@/lib/api-client', () => ({ apiClient: (endpoint: string, options?: Parameters<typeof import('@/lib/api-client').apiClient>[1]) => mocks.realMetrics && endpoint.endsWith('/metrics') ? Promise.reject(new Error('metrics request failed')) : offlineMocks.apiClient(endpoint, options) }))
vi.mock('expo-sqlite/kv-store', () => ({
  default: { setItem: mocks.setStorage, getItem: mocks.getStorage, removeItem: mocks.removeStorage },
}))
vi.mock('@/lib/offline-runtime', () => ({
  getCurrentConnectivity: () => Promise.resolve(offlineMocks.isOnline()),
  setCachedConnectivity: vi.fn(),
}))
vi.mock('@/lib/query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/query-client')>()),
  persistQueryCache: () => Promise.resolve(),
}))
vi.mock('@/lib/offline-state', () => ({
  clearOfflineEntity: () => Promise.resolve(),
  getResolvedEntityId: (_entityType: string, id: string) => Promise.resolve(id),
  markOfflineTombstone: () => Promise.resolve(),
  resolveOfflineEntity: () => Promise.resolve(),
  setOfflineEntityStatus: () => Promise.resolve(),
  upsertOfflineEntity: () => Promise.resolve(),
}))
vi.mock('@/hooks/use-tags', () => ({
  useTags: () => ({ tags: [] }),
  useCreateTag: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTag: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteTag: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAssignTags: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/hooks/use-profile', () => ({
  useHasProAccess: () => mocks.hasProAccess,
  useProfile: () => ({
    profile: mocks.profileReady ? {
      aiMessagesLimit: 20,
      aiMessagesUsed: 0,
      hasProAccess: mocks.hasProAccess,
      language: mocks.language,
      uses24HourClock: mocks.uses24HourClock,
      weekStartDay: mocks.weekStartDay,
      timeZone: mocks.timeZone,
    } : undefined,
  }),
}))
vi.mock('@/hooks/use-reschedule-suggestion', () => ({
  useRescheduleSuggestion: (options: { enabled: boolean }) => {
    mocks.rescheduleOptions.push(options)
    const settled = mocks.suggestion !== null || mocks.rescheduleError !== null
    const fetching = !settled && !mocks.reschedulePaused
    return { suggestion: mocks.suggestion, error: mocks.rescheduleError, isLoading: fetching, isFetching: mocks.rescheduleRefetching || fetching, isPaused: !settled && mocks.reschedulePaused, refetch: () => {} }
  },
}))
vi.mock('@/lib/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/theme')>()
  return {
    ...actual,
    createTokensV2: (...args: Parameters<typeof actual.createTokensV2>) => mocks.realPressTokens ? actual.createTokensV2(...args) : new Proxy({}, { get: () => '#111111' }),
  }
})
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: mocks.theme, surfaces: { screen: { backgroundColor: '#111111' } } }),
}))
vi.mock('@/components/ui/orbit-mascot', () => ({ useStateMascotSize: () => 96, OrbitMascot: ({ size, color, state, reading }: { size: number; color?: string; state?: string; reading?: boolean }) => React.createElement('OrbitMascot', { size, color, state, reading }) }))
vi.mock('@/components/ui/confirm-sheet', () => ({
  ConfirmSheet: ({ open, title, message, confirmLabel, onConfirm, onCancel }: { open: boolean; title: string; message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) => open
    ? React.createElement('ConfirmSheet', { testID: `confirm-${title.split('|')[0]}`, title, message, confirmLabel, onConfirm, onCancel })
    : null,
}))
vi.mock('@/components/ui/error-state', () => ({
  ErrorState: ({ message, action }: { message: string; action: React.ReactNode }) => React.createElement('ErrorState', { testID: 'load-error', message }, action),
}))
vi.mock('@/components/ui/skeleton', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/skeleton')>()
  return { Skeleton: (props: React.ComponentProps<typeof actual.Skeleton>) => mocks.realHistory ? <actual.Skeleton {...props} /> : React.createElement('Skeleton', { label: props.label, variant: props.variant }) }
})
vi.mock('@/components/ui/switch', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/components/ui/switch')>(),
  Switch: ({ checked, label, onChange }: { checked: boolean; label: string; onChange: (checked: boolean) => void }) => React.createElement('Switch', { testID: label === 'habits.detail.slipAlert' ? 'slip-alert-switch' : label, checked, onChange }),
}))
vi.mock('@/components/ui/time-field', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/time-field')>()
  return ({
  TimeField: ({ label, value, onChange, onClear, commitTypedClearOnBlur }: React.ComponentProps<typeof actual.TimeField>) => mocks.realTimeField ? <actual.TimeField commitTypedClearOnBlur={commitTypedClearOnBlur} label={label} value={value} onChange={onChange} onClear={onClear} /> : React.createElement('TextInput', {
    accessibilityLabel: label,
    value,
    onChangeText: (next: string) => { if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(next)) onChange(next as Time24) },
    onClear,
  }),
})
})
vi.mock('@/components/ui/list-row', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/list-row')>()
  return ({
  ListRow: (props: React.ComponentProps<typeof import('@/components/ui/list-row')['ListRow']>) => {
    if (mocks.realListRows) return <actual.ListRow {...props} />
    const { title, description, value, trailing, chevron, onClick, icon, expanded, controls, toggle } = props
    return title === 'habits.detail.askAstra' ? <actual.ListRow {...props} /> : React.createElement('ListRow', { title, description, value, chevron, onClick, icon: typeof icon === 'string' ? icon : undefined, expanded, controls, toggle },
    toggle ? React.createElement('Switch', { testID: title === 'habits.detail.slipAlert' ? 'slip-alert-switch' : title, label: title, checked: toggle.checked, onChange: toggle.onChange }, React.createElement('Text', {}, title)) : onClick ? React.createElement('Pressable', { accessibilityRole: 'button', accessibilityLabel: title, accessibilityState: { expanded }, onPress: onClick }, React.createElement('Text', {}, title)) : null,
    trailing)
  },
})
})
vi.mock('@/components/ui/pill-button', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/pill-button')>()
  return { PillButton: (props: React.ComponentProps<typeof actual.PillButton>) => (realPillButtons.enabled || props.children === 'habits.reschedule.suggestDate')
    ? <actual.PillButton {...props} /> : React.createElement('PillButton', { disabled: props.disabled, label: props.label, variant: props.variant, size: props.size, loading: props.loading, onClick: props.onClick, onPress: props.onPress, accessibilityRole: props.accessibilityRole }, props.children) }
})
vi.mock('@/components/ui/stat-tile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/stat-tile')>()),
  StatTile: ({ label, value }: { label: string; value: string }) => React.createElement('StatTile', { testID: `stat-${label}`, value }),
}))
vi.mock('@/components/dates/day-cell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/dates/day-cell')>()
  return { DayCell: (props: React.ComponentProps<typeof actual.DayCell>) => {
    if (mocks.realHistory) return <actual.DayCell {...props} />
    const { day, done, scheduled, outsideMonth, label, future } = props
    const outcome = future ? 'open' : scheduled === 0 ? 'not-scheduled' : done !== undefined && scheduled !== undefined && done >= scheduled ? 'full' : 'none'
    return React.createElement('DayCell', { testID: `history-day-${day}-${outsideMonth ? 'outside' : 'inside'}`, outcome, accessibilityLabel: label })
  } }
})
vi.mock('@/components/dates/day-strip', () => ({ DayStrip: ({ size, days }: { size: number; days: string[] }) => React.createElement('DayStrip', { testID: 'detail-strip', size, dayCount: days.length, days }) }))
vi.mock('@/components/dates/month-grid', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/dates/month-grid')>()
  return { MonthGrid: (props: React.ComponentProps<typeof actual.MonthGrid>) => mocks.realHistory ? <actual.MonthGrid {...props} /> : React.createElement('MonthGrid', { label: props.label }, props.children) }
})
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: (props: { goalId: string }) => React.createElement('View', { ...props, testID: 'read-goal' }) }))
vi.mock('@/components/habits/edit-habit-modal', () => ({ EditHabitModal: () => null }))
vi.mock('@/components/habits/create-habit-modal', () => ({ CreateHabitModal: ({ open }: { open: boolean }) => open ? React.createElement('CreateHabitModal', { testID: 'create-sub-habit' }) : null }))
vi.mock('@/components/habits/use-linkable-goals', () => ({
  GoalLinkingField: ({ selectedGoalIds, atGoalLimit, onToggleGoal }: { selectedGoalIds: string[]; atGoalLimit: boolean; onToggleGoal: (goalId: string) => void }) => React.createElement('GoalLinkingField', { testID: 'goal-linking-field', selectedGoalIds, atGoalLimit, onToggleGoal: () => onToggleGoal(atGoalLimit ? selectedGoalIds[0]! : 'goal-2') }),
}))
vi.mock('@/hooks/use-reminder-permission', () => ({
  useReminderPermission: (_enabled: boolean, onToggleReminder: () => void) => ({ toggleReminder: onToggleReminder, showNotice: false, openSettings: vi.fn() }),
}))
vi.mock('@/components/habits/habit-form-fields/reminder-section', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/habits/habit-form-fields/reminder-section')>()
  const mockSection = ({ children, onReminderTimesChange }: { children?: React.ReactNode; onReminderTimesChange: (offsets: number[]) => void }) => React.createElement('ReminderSection', { testID: 'offset-reminders', onReminderTimesChange }, children)
  return {
    ReminderSection: (props: React.ComponentProps<typeof actual.ReminderSection>) => mocks.realReminderSections ? <actual.ReminderSection {...props} /> : mockSection(props),
  }
})
vi.mock('@/components/habits/habit-form-fields/scheduled-reminder-section', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/habits/habit-form-fields/scheduled-reminder-section')>()
  const mockSection = ({ onSetScheduledReminders }: { onSetScheduledReminders: (scheduled: { when: 'same_day'; time: string }[]) => void }) => React.createElement('ScheduledReminderSection', { testID: 'scheduled-reminders', onSetScheduledReminders, onRemoveScheduledReminders: () => onSetScheduledReminders([]) })
  return {
    ScheduledReminderSection: (props: React.ComponentProps<typeof actual.ScheduledReminderSection>) => mocks.realReminderSections ? <actual.ScheduledReminderSection {...props} /> : mockSection(props),
  }
})
vi.mock('@/components/habits/habit-checklist', () => ({
  HabitChecklist: ({ interactive, editable, onToggle, onClear }: { interactive: boolean; editable: boolean; onToggle: (index: number) => void; onClear: () => void }) => React.createElement('HabitChecklist', { testID: 'habit-checklist', interactive, editable, onToggle, onClear }),
}))
vi.mock('@/components/habits/habit-form-fields/habit-emoji-selector', () => ({ HabitEmojiSelector: () => null }))
vi.mock('@/components/habits/habit-form-fields/styles', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/components/habits/habit-form-fields/styles')>()), createStyles: () => ({}) }))
vi.mock('@/components/habits/habit-kid-row', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/habits/habit-kid-row')>()
  return {
  HabitKidRow: (props: React.ComponentProps<typeof actual.HabitKidRow>) => { const { habit, done, disabled, meta, onOpen, onToggle } = props; return mocks.realHabitRows ? <actual.HabitKidRow {...props} /> : React.createElement('HabitKidRow', {
    testID: `child-${habit.id}`,
    habit,
    state: done ? 'done' : 'empty',
    action: done ? 'unlog' : 'log',
    completionReadOnly: disabled,
    meta,
    actions: { onLog: onToggle, onUnlog: onToggle, onDetail: onOpen },
  }) },
  }
})

describe('HabitDetailScreen', () => {
  beforeEach(() => {
    mocks.realHeaderRing = false
    mocks.reducedMotion = false
    mocks.realPressTokens = false
    mocks.realListRows = false
    mocks.realHabitRows = false
    mocks.theme = 'dark'
    mocks.metricsError = false
    mocks.realMetrics = false
    mocks.getStorage.mockReset().mockResolvedValue(null)
    mocks.removeStorage.mockReset().mockResolvedValue(undefined)
    queryClient.clear()
    mocks.realTimeField = false;
    mocks.realReminderSections = false;
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 7, 29, 12))
    clearOfflineQueue()
    offlineMocks.serverLoggedHabits.clear()
    offlineMocks.setOnline(false)
    mocks.detail = makeDetail()
    mocks.detailLoading = false
    mocks.realHistory = false
    mocks.detailError = false
    mocks.detailFailure = null
    mocks.allHabitsFallback = null
    mocks.allHabitsError = false
    mocks.allHabitsLoading = false
    mocks.allHabitsEnabled = undefined
    mocks.logs = [
      { id: 'older-1', date: '2026-08-26', value: 1, createdAtUtc: '2026-08-26T12:00:00Z' },
      { id: 'older-2', date: '2026-08-27', value: 1, createdAtUtc: '2026-08-27T12:00:00Z' },
    ]
    mocks.metrics = {
      currentStreak: 2,
      longestStreak: 4,
      weeklyCompletionRate: 80,
      monthlyCompletionRate: 75,
      totalCompletions: 2,
      lastCompletedDate: '2026-08-27',
    }
    mocks.allHabits = new Map([['habit-1', { ...makeScopedParent(), tags: [], linkedGoals: [], instances: [] }]])
    mocks.scopedHabits = new Map()
    mocks.scopedHabitsByDate = new Map()
    mocks.scopedRequests = []
    mocks.log.mockReset()
    mocks.update.mockReset()
    mocks.updatePending = false
    mocks.screenFocused = true
    mocks.checklist.mockReset()
    mocks.deleteHabit.mockReset()
    mocks.scopedLoading = false
    mocks.scopedError = false
    mocks.routerBack.mockReset()
    mocks.routerPush.mockReset()
    mocks.routerReplace.mockReset()
    mocks.setStorage.mockReset()
    mocks.setStorage.mockResolvedValue(undefined)
    mocks.history = []
    mocks.hasProAccess = true
    mocks.timeZone = 'UTC'
    mocks.profileReady = true
    mocks.weekStartDay = 1
    mocks.scopedCompleteDay = false
    mocks.suggestion = null
    mocks.rescheduleOptions = []
    mocks.rescheduleError = null
    mocks.reschedulePaused = false
    mocks.rescheduleRefetching = false
    mocks.language = 'en'
    mocks.uses24HourClock = undefined
    useChatStore.setState({ draft: '', draftHydrated: true, contextualSuggestion: null })
  })

  afterEach(() => {
    realPillButtons.enabled = false
    __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
    vi.useRealTimers()
  })

  it('renders repeat next time and Taken at in the owning detail screen', () => {
    mocks.detail = { ...makeDetail(), repeatReminder: { intervalMinutes: 30 }, nextReminderAtUtc: '2026-10-29T04:00:00Z' }
    mocks.logs = [{ id: 'dose-1', date: '2026-08-28', value: 1, createdAtUtc: '2026-08-28T02:00:00Z', takenAtUtc: '2026-08-28T02:00:00Z' }]
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    expect(renderedText(tree!.toJSON())).toContain('habits.nextReminder')
    expect(renderedText(tree!.toJSON())).toContain('habits.takenAt')
    TestRenderer.act(() => tree.unmount())
  })

  it('shows no dose of another day', () => {
    mocks.detail = { ...makeDetail(), repeatReminder: { intervalMinutes: 30 }, nextReminderAtUtc: '2026-10-29T04:00:00Z' }
    mocks.logs = [{ id: 'dose-1', date: '2026-08-27', value: 1, createdAtUtc: '2026-08-27T12:00:00Z', takenAtUtc: '2026-08-27T12:00:00Z' }]
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    expect(renderedText(tree!.toJSON())).not.toContain('habits.takenAt')
    TestRenderer.act(() => tree.unmount())
  })

  it.each([320, 412, 1280])('shows the full habit title below the controls without a line limit at %s', (width) => {
    __setWindowDimensions({ width, height: 892, scale: 1, fontScale: 1 })
    const title = 'Read a long chapter and discuss the details with the reading group '.repeat(3)
    mocks.detail = { ...makeDetail(), title }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const visibleTitle = tree.root.findAll((node: TestNode) => node.type === 'Text' && node.props.accessibilityRole === 'header' && node.props.children === title)[0]!
    expect(visibleTitle.props.numberOfLines).toBeUndefined()
    const titleStyle = StyleSheet.flatten(visibleTitle.props.style as { fontSize: number; lineHeight: number })
    expect(titleStyle.lineHeight / titleStyle.fontSize).toBeGreaterThanOrEqual(1.4)
    expect(renderedText(tree.toJSON())).toContain(title)
  })

  it.each(['ready', 'loading', 'error'])('keeps a leaf creation row without an empty inside section when day habits are %s', (state) => {
    mocks.detail = { ...makeDetail(), children: [] }
    mocks.scopedLoading = state === 'loading'
    mocks.scopedError = state === 'error'
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const labels = tree.root.findAllByType('Text').map((node: { props: { children?: string } }) => node.props.children)
    expect(labels).not.toContain('habits.detail.inside')
    expect(labels).not.toContain('habits.detail.dayHabitsLoading')
    expect(labels).not.toContain('habits.detail.dayHabitsLoadError')
    expect(tree.root.findAllByProps({ testID: 'detail-children' })).toHaveLength(0)
    TestRenderer.act(() => { tree.root.findByProps({ title: 'habits.detail.addSubHabit' }).props.onClick() })
    expect(tree.root.findByProps({ testID: 'create-sub-habit' })).toBeDefined()
  })

  it.each([true, false])('shows a present monthly child as unavailable with skipped=%s', (skipped) => {
    const date = '2026-08-28'
    const schedule = makeMonthlyChildDaySchedule(date, '2026-09-28')
    schedule.children[0]!.isSkippedOnDate = skipped
    mocks.detail = { ...makeDetail(), frequencyUnit: 'Month', days: [], children: schedule.children }
    mocks.scopedHabits = normalizeHabitQueryData([schedule]).habitsById
    mocks.logs = []
    mocks.realHabitRows = true
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date={date} />) })
    const rows = tree.root.findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'detail-child-row')
    expect(rows.length).toBeGreaterThan(0)
    expect(renderedText(rows[0])).toContain(skipped ? 'habits.statusDot.skip' : 'calendar.dayCell.notScheduled')
    const toggle = rows[0]!.findAll((node: TestNode) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox')[0]!
    expect(toggle.props.accessibilityState.disabled).toBe(true)
  })

  it('draws a sub-habit as its emoji, its name, its status and one round check that logs it', () => {
    mocks.realHabitRows = true
    mocks.scopedHabits.set('child-1', makeScopedChild('2026-08-29'))
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const row = tree.root.findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'detail-child-row')[0]!
    expect(renderedText(row)).toContain(makeScopedChild('2026-08-29').title)
    const checks = row.findAll((node: TestNode) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox')
    expect(checks).toHaveLength(1)
    TestRenderer.act(() => { checks[0]!.props.onPress() })
    expect(mocks.log).toHaveBeenCalled()
  })

  it.each([true, false])('shows a done child row with its due hint when the child has sub-habits=%s', (hasSubHabits) => {
    vi.setSystemTime(new Date(2026, 7, 28, 12))
    mocks.realHabitRows = true
    mocks.scopedHabits.set('child-1', { ...makeScopedChild('2026-08-28'), hasSubHabits, dueDate: '2026-08-29' })
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const row = tree.root.findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'detail-child-row')[0]!
    expect(renderedText(row)).toContain(hasSubHabits ? 'habits.schedule.nextDueTomorrow' : 'habits.schedule.dueTomorrow')
  })

  it('closes the check of a sub-habit on a past day outside its schedule', () => {
    mocks.realHabitRows = true
    mocks.scopedHabits.set('child-1', { ...makeScopedChild('2026-08-28'), frequencyUnit: 'Week', days: ['Monday'], dueDate: '2026-08-24', scheduledDates: [], isLoggedInRange: false, instances: [] })
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    const row = tree.root.findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'detail-child-row')[0]!
    const check = row.findAll((node: TestNode) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox')[0]!
    expect(check.props.accessibilityState).toMatchObject({ checked: false, disabled: true })
  })

  it('groups the populated children and the creation row without empty status text', () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const section = tree.root.findByProps({ testID: 'detail-children' }).parent
    expect(section.findByProps({ testID: 'child-child-1' })).toBeDefined()
    expect(tree.root.findByProps({ title: 'habits.detail.addSubHabit' })).toBeDefined()
    const labels = section.findAllByType('Text').map((node: { props: { children?: string } }) => node.props.children)
    expect(labels).not.toContain('')
  })

  it('exposes the habit name as the page header instead of the navigation title', () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const pageHeaders = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string; accessibilityLabel?: string; children?: React.ReactNode } }) =>
      typeof node.type === 'string' &&
      node.props.accessibilityRole === 'header' &&
      (node.props.children === mocks.detail!.title || node.props.children === 'habits.detail.screenTitle'))
    expect(pageHeaders).toHaveLength(1)
    expect(pageHeaders[0]!.props.children).toBe(mocks.detail!.title)
    TestRenderer.act(() => { tree.root.findAll((node: TestNode) => node.type === Press && node.props.accessibilityLabel === 'habits.editHabit')[0]!.props.onPress() })
    const editingHeaders = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string; children?: React.ReactNode } }) =>
      typeof node.type === 'string' && node.props.accessibilityRole === 'header' && node.props.children === mocks.detail!.title)
    expect(editingHeaders).toHaveLength(1)
  })
  it.each(['valid', 'malformed'])('shows no data on a metrics error with %s cached values', (cached) => {
    if (cached === 'malformed') mocks.metrics = {} as HabitMetrics
    mocks.metricsError = true
    asLeaf()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(textsOf(tree.root)).toEqual(expect.arrayContaining(['-', '-', '-']))
    expect(tree.root.findAllByType('StatTile')).toHaveLength(0)
    TestRenderer.act(() => tree.update(<></>))
  })

  it.each([
    { label: 'pre-validation version', version: 2, discarded: true },
    { label: 'current version', version: QUERY_CACHE_VERSION, discarded: false },
  ])('never shows restored malformed metrics after a rejected refetch from $label', async ({ version, discarded }) => {
    await setQueryCacheScope('account-a')
    const producer = await vi.importActual<typeof import('@/lib/query-client')>('@/lib/query-client')
    queryClient.setQueryData(habitKeys.metrics('habit-1'), {}, { updatedAt: 1 })
    await producer.persistQueryCache()
    const snapshot = JSON.parse(mocks.setStorage.mock.lastCall![1] as string)
    snapshot.version = version
    queryClient.clear()
    mocks.getStorage.mockResolvedValue(JSON.stringify(snapshot))
    await restoreQueryCache()
    if (discarded) expect(queryClient.getQueryData(habitKeys.metrics('habit-1'))).toBeUndefined()
    else expect(queryClient.getQueryData(habitKeys.metrics('habit-1'))).toEqual({})

    mocks.realMetrics = true
    queryClient.setQueryDefaults(habitKeys.metrics('habit-1'), { retry: false })
    asLeaf()
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<QueryClientProvider client={queryClient}><HabitDetailScreen habitId="habit-1" /></QueryClientProvider>)
      await Promise.resolve()
    })
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(queryClient.getQueryState(habitKeys.metrics('habit-1'))?.status).toBe('error')
    expect(textsOf(tree.root)).toEqual(expect.arrayContaining(['-', '-', '-']))
    expect(tree.root.findAllByType('StatTile')).toHaveLength(0)
    TestRenderer.act(() => tree.update(<></>))
  })

  it('lists the reminders, the goals, the tags and the start as rows that open their editor step', () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    const rows = tree.root.findAllByType('ListRow')
    const titles = rows.map((node: TestNode) => node.props.title)
    expect(titles).toEqual(expect.arrayContaining(['habits.detail.reminders', 'habits.detail.linkedGoals', 'habits.form.tags', 'habits.detail.startedOn']))
    for (const title of ['habits.detail.reminders', 'habits.detail.linkedGoals', 'habits.form.tags']) {
      expect(typeof rows.find((node: TestNode) => node.props.title === title)!.props.onClick).toBe('function')
    }
    expect(rows.find((node: TestNode) => node.props.title === 'habits.detail.startedOn')!.props.onClick).toBeUndefined()
  })

  it.each([
    ['2026-08-20', 'August 20'],
    ['2026-08-28', 'August 28'],
    [undefined, 'August 29'],
  ])('shows the API start date %s in the detail row with legacy timestamp compatibility', (startDate, expected) => {
    mocks.detail = { ...makeDetail(), startDate, createdAtUtc: '2026-08-29T00:30:00Z' }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    expect(tree.root.findAllByType('ListRow').find((node: TestNode) => node.props.title === 'habits.detail.startedOn')!.props.value).toBe(expected)
    TestRenderer.act(() => tree.unmount())
  })

  it('waits for the account day before querying an unpinned detail', () => {
    mocks.profileReady = false
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(mocks.scopedCompleteDay).toBe(false)
    mocks.profileReady = true
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(mocks.scopedCompleteDay).toBe(true)
  })

  it('does not offer a rescue for a habit created today', () => {
    mocks.detail = { ...makeDetail(), createdAtUtc: '2026-08-29T12:00:00Z' }
    mocks.logs = []
    mocks.metrics = { currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null }
    mocks.scopedHabits = new Map([['habit-1', { ...makeScopedParent(), isOverdue: false }]])
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(rescueCards(tree.root)).toHaveLength(0)
    expect(textsOf(tree.root).some((text) => text.startsWith('habits.detail.orbit.slippingLine'))).toBe(false)
    expect(mocks.rescheduleOptions.every((options) => !options.enabled)).toBe(true)
    mocks.hasProAccess = false
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(tree.root.findAllByProps({ testID: 'rescue-free-card' })).toHaveLength(0)
  })

  it('gives the offline reason and no skeleton while the rescue request waits offline', () => {
    openRescueGate()
    mocks.reschedulePaused = true
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const status = rescueCards(tree.root)[0]!.findByProps({ accessibilityLiveRegion: 'polite' })
    expect(status.findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'rescue-loading-skeleton')).toHaveLength(0)
    expect(textsOf(status)).toContain('shell.composer.offline.reason')
    TestRenderer.act(() => tree.unmount())
  })

  it('gives the offline reason with no PillButton while the rescue request waits offline', () => {
    enableTestFlags('orbit_guided_flows')
    openRescueGate()
    mocks.reschedulePaused = true
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const status = rescueCards(tree.root)[0]!.findByProps({ accessibilityLiveRegion: 'polite' })
    expect(textsOf(status)).toContain('shell.composer.offline.reason')
    TestRenderer.act(() => tree.unmount())
  })

  it('shows the two loading rows while the reschedule suggestion loads', () => {
    enableTestFlags('orbit_guided_flows')
    openRescueGate()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const wait = rescueCards(tree.root)[0]!.findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'rescue-loading-skeleton')[0]!
    expect(wait.findAllByType('Skeleton').map((block: TestNode) => [block.props.variant, block.props.label])).toEqual([['habit-row', 'habits.reschedule.loading'], ['habit-row', undefined]])
    TestRenderer.act(() => tree.unmount())
  })

  it('moves the Orbit of the suggest date button while a retry with a kept error runs, with no skeleton light', () => {
    openRescueGate()
    mocks.rescheduleError = createApiClientError(500, { error: 'Unavailable' }, 'Failed')
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const retry = () => findPillButton(tree.root, 'habits.reschedule.suggestDate')!
    const face = () => retry().findAllByType('OrbitMascot').map((mascot: TestNode) => [mascot.props.size, mascot.props.reading])
    expect(face()).toEqual([[16, false]])
    expect((retry().props.accessibilityState as { busy?: boolean }).busy).toBe(false)
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.reschedule.suggestDate') })
    mocks.rescheduleRefetching = true
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect((retry().props.accessibilityState as { busy?: boolean }).busy).toBe(true)
    expect(face()).toEqual([[16, true]])
    expect(retry().findAll((node: TestNode) => node.props.testID === 'skeleton-face')).toHaveLength(0)
    mocks.rescheduleRefetching = false
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect((retry().props.accessibilityState as { busy?: boolean }).busy).toBe(false)
    expect(face()).toEqual([[16, false]])
    TestRenderer.act(() => tree.unmount())
  })

  it('shows a rescue only for an older overdue habit and handles request states', () => {
    openRescueGate()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const wait = rescueCards(tree.root)[0]!.findByProps({ accessibilityLiveRegion: 'polite' }).findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'rescue-loading-skeleton')[0]!
    expect(wait.findAllByType('Skeleton').map((block: TestNode) => [block.props.variant, block.props.label])).toEqual([['habit-row', 'habits.reschedule.loading'], ['habit-row', undefined]])
    expect(textsOf(tree.root)).not.toContain('habits.detail.rescheduleLoading')
    expect(mocks.rescheduleOptions.some((options) => options.enabled)).toBe(true)
    expect(findPillButton(tree.root, 'habits.detail.rescheduleAccept')).toBeUndefined()

    mocks.rescheduleError = createApiClientError(400, { error: 'Not overdue', errorCode: 'HABIT_NOT_OVERDUE' }, 'Failed')
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(rescueCards(tree.root)).toHaveLength(0)
    expect(textsOf(tree.root)).not.toContain('habits.detail.orbit.slippingLine')

    mocks.rescheduleError = createApiClientError(500, { error: 'Unavailable' }, 'Failed')
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(textsOf(rescueCards(tree.root)[0]!.findByProps({ accessibilityLiveRegion: 'polite' }))).toContain('habits.detail.rescheduleError')
    expect(findPillButton(tree.root, 'habits.detail.rescheduleAccept')).toBeUndefined()
    expect(textsOf(findPillButton(tree.root, 'habits.reschedule.suggestDate')!)).toContain('habits.reschedule.suggestDate')
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.reschedule.suggestDate') })
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.reschedule.dismiss') })
    expect(tree.root.findAllByProps({ children: 'habits.detail.rescheduleError' })).toHaveLength(0)
    expect(textsOf(tree.root)).toContain('habits.detail.orbit.slippingLine')
  })

  it.each([
    { isOverdue: false, hasProAccess: true },
    { isOverdue: false, hasProAccess: false },
    { isOverdue: true, hasProAccess: true },
    { isOverdue: true, hasProAccess: false },
  ])('excludes a bad habit logged today from rescue ($isOverdue overdue, $hasProAccess Pro)', ({ isOverdue, hasProAccess }) => {
    openRescueGate()
    mocks.detail = { ...mocks.detail!, isBadHabit: true }
    mocks.logs = [{ id: 'today-slip', date: '2026-08-29', value: 1, createdAtUtc: '2026-08-29T12:00:00Z' }]
    mocks.metrics = { ...mocks.metrics, totalCompletions: 1, lastCompletedDate: '2026-08-29' }
    mocks.scopedHabits = normalizeHabitQueryData([makeHabitScheduleItem({ isBadHabit: true, isOverdue })]).habitsById
    mocks.hasProAccess = hasProAccess
    expect(isHabitSlipping(mocks.detail, mocks.metrics, mocks.logs, new Date(2026, 7, 29), 'UTC', 1)).toBe(true)
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(textsOf(tree.root).some((text) => text.startsWith('habits.detail.orbit.slippingLine'))).toBe(false)
    expect(rescueCards(tree.root)).toHaveLength(0)
    expect(tree.root.findAllByProps({ testID: 'rescue-free-card' })).toHaveLength(0)
    expect(mocks.rescheduleOptions.length).toBeGreaterThan(0)
    expect(mocks.rescheduleOptions.every((options) => !options.enabled)).toBe(true)
  })

  it.each(['initial request', 'retry'])('dismisses a pending proposal during %s for this visit', (requestState) => {
    openRescueGate()
    if (requestState === 'retry') mocks.rescheduleError = createApiClientError(500, { error: 'Unavailable' }, 'Failed')
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    if (requestState === 'retry') {
      TestRenderer.act(() => { pressPillButton(tree.root, 'habits.reschedule.suggestDate') })
      mocks.rescheduleError = null
      TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    }
    expect(tree.root.findAll((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'rescue-loading-skeleton')).toHaveLength(1)
    const notNow = findPillButton(tree.root, 'habits.reschedule.dismiss')
    expect(notNow).toBeDefined()
    expect(notNow!.props.disabled).toBe(false)
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.reschedule.dismiss') })
    expect(rescueCards(tree.root)).toHaveLength(0)
    expect(textsOf(tree.root)).toContain('habits.detail.orbit.slippingLine')
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(rescueCards(tree.root)).toHaveLength(0)
  })

  it('keeps the proposal announcement mounted when loading finishes', () => {
    openRescueGate()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const proposal = rescueCards(tree.root)[0]!
    const status = proposal.findByProps({ accessibilityLiveRegion: 'polite' })
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(proposal.findByProps({ accessibilityLiveRegion: 'polite' })).toBe(status)
    expect(textsOf(status)).toContain('Sun, Aug 30')
    expect(textsOf(status)).toContain('Try tomorrow')
    expect(status.findAllByType('PillButton')).toHaveLength(0)
  })

  it('writes the slipping line in the first person while the guided flows are on', () => {
    enableTestFlags('orbit_guided_flows')
    openRescueGate()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(textsOf(tree.root)).toContain('habits.detail.orbit.slippingLine')
  })

  it('uses the account today overdue schedule on a historical detail', () => {
    openRescueGate()
    mocks.scopedHabitsByDate.set('2026-08-20', new Map([['habit-1', { ...makeScopedParent(), isOverdue: false }]]))
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-20" />) })
    expect(mocks.scopedRequests).toContainEqual({ dateFrom: '2026-08-29', includeOverdue: true })
    expect(textsOf(tree.root)).toContain('habits.detail.orbit.slippingLine')
    expect(mocks.rescheduleOptions.some((options) => options.enabled)).toBe(true)

    mocks.scopedHabits = new Map([['habit-1', { ...makeScopedParent(), isOverdue: false }]])
    mocks.scopedHabitsByDate.set('2026-08-20', new Map([['habit-1', { ...makeScopedParent(), isOverdue: true }]]))
    mocks.rescheduleOptions = []
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" date="2026-08-20" />) })
    expect(textsOf(tree.root).some((text) => text.startsWith('habits.detail.orbit.slippingLine'))).toBe(false)
    expect(mocks.rescheduleOptions.every((options) => !options.enabled)).toBe(true)
  })

  it('shows the drawn proposal and puts it away for this visit only', () => {
    openRescueGate()
    mocks.uses24HourClock = true
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-20', dueTime: '07:30:00', days: ['Tuesday', 'Thursday'], rationale: 'Walk before work.' }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const proposal = rescueCards(tree.root)[0]!
    expect(textsOf(proposal)).toEqual([
      'habits.form.proposedByAstra',
      'Thu, Aug 20 · 07:30',
      'dates.daysShort.tuesday, dates.daysShort.thursday',
      'Walk before work.',
      'habits.detail.rescheduleFinePrint',
      'habits.detail.rescheduleAccept',
      'habits.reschedule.dismiss',
    ])
    expect(proposal.findAllByType('PillButton').map((button: TestNode) => [button.props.variant, button.props.size])).toEqual([['primary', 'sm'], ['ghost', 'sm']])
    expect(textsOf(tree.root)).not.toContain('habits.detail.slipping')
    expect(textsOf(tree.root)).toContain('habits.detail.orbit.slippingLine')

    const focus = vi.spyOn(AccessibilityInfo, 'setAccessibilityFocus')
    TestRenderer.act(() => { pressPillButton(proposal, 'habits.reschedule.dismiss') })
    expect(rescueCards(tree.root)).toHaveLength(0)
    expect(textsOf(tree.root)).toContain('habits.detail.orbit.slippingLine')
    expect(focus).toHaveBeenCalledOnce()
    focus.mockRestore()

    mocks.detail = { ...makeDetail(), id: 'habit-2' }
    mocks.scopedHabits = new Map([['habit-2', { ...makeScopedParent(), id: 'habit-2', isOverdue: true }]])
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-2" />) })
    expect(rescueCards(tree.root)).toHaveLength(1)

    mocks.detail = makeDetail()
    mocks.scopedHabits = new Map([['habit-1', { ...makeScopedParent(), isOverdue: true }]])
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(rescueCards(tree.root)).toHaveLength(1)
  })

  it('closes the proposal once the plan is used', async () => {
    openRescueGate()
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }
    mocks.update.mockResolvedValueOnce(undefined)
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(tree.root.findByProps({ testID: 'rescue-proposed-schedule' }).props.children).toEqual(['Sun, Aug 30', ''])
    const accept = findPillButton(tree.root, 'habits.detail.rescheduleAccept')!
    expect(accept.props.variant).toBe('primary')
    expect(accept.props.disabled).toBeUndefined()

    await TestRenderer.act(async () => {
      pressPillButton(tree.root, 'habits.detail.rescheduleAccept')
      await Promise.resolve()
    })

    expect(rescueCards(tree.root)).toHaveLength(0)
  })

  it('leaves accessibility focus on the new habit when an old plan finishes', async () => {
    openRescueGate()
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }
    let resolveUpdate!: () => void
    mocks.update.mockReturnValueOnce(new Promise<void>((resolve) => { resolveUpdate = resolve }))
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.detail.rescheduleAccept') })
    mocks.detail = { ...makeDetail(), id: 'habit-2' }
    mocks.scopedHabits = new Map([['habit-2', { ...makeScopedParent(), id: 'habit-2', isOverdue: true }]])
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-2" />) })
    const focus = vi.spyOn(AccessibilityInfo, 'setAccessibilityFocus')
    await TestRenderer.act(async () => { resolveUpdate(); await Promise.resolve() })
    expect(focus).not.toHaveBeenCalled()
    expect(rescueCards(tree.root)).toHaveLength(1)
    focus.mockRestore()
  })

  it('shows the rescue again when the account changes', () => {
    openRescueGate()
    mocks.hasProAccess = false
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.reschedule.dismiss') })
    expect(tree.root.findAllByProps({ testID: 'rescue-free-card' })).toHaveLength(0)
    TestRenderer.act(() => { advanceAccountGeneration() })
    expect(tree.root.findAllByProps({ testID: 'rescue-free-card' }).length).toBeGreaterThan(0)
  })

  it('does not show an old plan failure on the new habit', async () => {
    openRescueGate()
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }
    let rejectUpdate!: (error: Error) => void
    mocks.update.mockReturnValueOnce(new Promise<void>((_, reject) => { rejectUpdate = reject }))
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.detail.rescheduleAccept') })
    mocks.detail = { ...makeDetail(), id: 'habit-2' }
    mocks.scopedHabits = new Map([['habit-2', { ...makeScopedParent(), id: 'habit-2', isOverdue: true }]])
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-2" />) })
    await TestRenderer.act(async () => { rejectUpdate(new Error('Write failed')); await Promise.resolve() })
    expect(rescueCards(tree.root)).toHaveLength(1)
  })

  it('shows a dismissed rescue again when a retained detail is revisited', () => {
    openRescueGate()
    mocks.hasProAccess = false
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.reschedule.dismiss') })
    mocks.screenFocused = false
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    mocks.screenFocused = true
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    expect(tree.root.findAllByProps({ testID: 'rescue-free-card' }).length).toBeGreaterThan(0)
  })

  it('ignores an old accept after leaving and revisiting the retained detail', async () => {
    openRescueGate()
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }
    let resolveUpdate!: () => void
    mocks.update.mockReturnValueOnce(new Promise<void>((resolve) => { resolveUpdate = resolve }))
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    TestRenderer.act(() => { pressPillButton(tree.root, 'habits.detail.rescheduleAccept') })
    mocks.screenFocused = false
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    mocks.screenFocused = true
    TestRenderer.act(() => { tree.update(<HabitDetailScreen habitId="habit-1" />) })
    const focus = vi.spyOn(AccessibilityInfo, 'setAccessibilityFocus')
    await TestRenderer.act(async () => { resolveUpdate(); await Promise.resolve() })
    expect(focus).not.toHaveBeenCalled()
    expect(rescueCards(tree.root)).toHaveLength(1)
    focus.mockRestore()
  })

  it('capitalizes only the first letter of the visible month', () => {
    vi.setSystemTime(new Date(2026, 8, 28, 12))
    mocks.language = 'pt-BR'
    asLeaf()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    openHistory(tree)
    expect(tree.root.findAllByProps({ children: 'Setembro de 2026' }).length).toBeGreaterThan(0)
    expect(tree.root.findByType('MonthGrid').props.label).toBe('Atividade do hábito em setembro de 2026')
  })

  it('keeps the drawn action row endings and opens sub-habit creation on free', () => {
    mocks.hasProAccess = false
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const add = tree.root.findByProps({ title: 'habits.detail.addSubHabit' })
    expect(add.props.chevron).toBe(false)
    expect(add.props.trailing).toBeUndefined()
    TestRenderer.act(() => { add.props.onClick() })
    expect(mocks.routerPush).not.toHaveBeenCalled()
    expect(tree.root.findAllByProps({ testID: 'create-sub-habit' }).length).toBeGreaterThan(0)
    expect(typeof tree.root.findByProps({ title: 'habits.deleteHabit' }).props.onClick).toBe('function')
  })

  it('returns a direct detail link to Today while the profile loads', () => {
    mocks.profileReady = false
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    expect(tree.root.findAllByProps({ accessibilityRole: 'progressbar', accessibilityLabel: 'profile.loading' }).length).toBeGreaterThan(0)
    TestRenderer.act(() => { tree.root.findByProps({ accessibilityLabel: 'common.backToToday' }).props.onPress() })
    expect(mocks.routerReplace).toHaveBeenCalledWith({ pathname: '/(tabs)', params: { date: '2026-08-28' } })
    expect(mocks.routerBack).not.toHaveBeenCalled()
  })

  it('announces the habit heading once and names one full-editor pencil', () => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const headings = tree!.root.findAll((node: TestNode) => node.type === 'Text' && node.props.accessibilityRole === 'header' && node.props.children === mocks.detail!.title)
    expect(headings).toHaveLength(1)
    const pencils = tree!.root.findAll((node: TestNode) => node.type === Press && node.props.accessibilityLabel === 'habits.editHabit')
    expect(pencils).toHaveLength(1)
    expect(tree!.root.findAll((node: TestNode) => node.type === 'TextInput')).toHaveLength(0)
  })

  it('shows loading feedback and a retry action after a load failure', () => {
    mocks.detailLoading = true
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />)
    })

    expect(tree!.root.findAll((node: TestNode) => typeof node.type === 'string' && node.props.accessibilityRole === 'progressbar').map((node: TestNode) => node.props.accessibilityLabel)).toEqual(['habits.detail.loading'])

    mocks.detailLoading = false
    mocks.detailError = true
    TestRenderer.act(() => {
      tree!.update(<HabitDetailScreen habitId="habit-1" />)
    })
    expect(textsOf(tree!.root)).not.toContain('habits.detail.loadError')

    mocks.detail = null
    TestRenderer.act(() => {
      tree!.update(<HabitDetailScreen habitId="habit-1" />)
    })

    expect(textsOf(tree!.root)).toContain('habits.detail.loadError')
    TestRenderer.act(() => {
      pressPillButton(tree!.root, 'habits.detail.retry')
    })
  })

  it('leaves the saved habit when the server no longer has it', () => {
    mocks.detailError = true
    mocks.detailFailure = { status: 404 }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />)
    })
    expect(textsOf(tree!.root)).not.toContain(mocks.detail!.title)
  })

  it('distinguishes an absent child from unavailable day habits and restores completion after retry', () => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    expect(mocks.scopedCompleteDay).toBe(true)
    const child = () => tree!.root.findByProps({ testID: 'child-child-1' })
    expect(child().props.completionReadOnly).toBe(true)
    expect(tree!.root.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === 'calendar.dayCell.notScheduled')).toBe(true)

    mocks.scopedHabits.set('child-1', makeScopedChild('2026-08-28'))
    mocks.scopedLoading = true
    TestRenderer.act(() => tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />))
    expect(child().props.completionReadOnly).toBe(true)
    expect(tree!.root.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === 'habits.detail.dayHabitsLoading')).toBe(false)
    const daySkeleton = tree!.root.findAll((node: { type: unknown; props: { testID?: string } }) => typeof node.type === 'string' && node.props.testID === 'day-habits-skeleton')
    expect(daySkeleton).toHaveLength(1)
    expect(daySkeleton[0]!.findAll((node: { type: unknown; props: { label?: string } }) => node.type === 'Skeleton').map((node: { props: { label?: string } }) => node.props.label)).toEqual(['habits.detail.dayHabitsLoading'])
    expect(tree!.root.findByProps({ testID: 'detail-children' }).props.accessibilityState).toEqual({ busy: true })

    mocks.scopedLoading = false
    mocks.scopedError = true
    TestRenderer.act(() => tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />))
    expect(child().props.completionReadOnly).toBe(true)
    expect(tree!.root.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === 'habits.detail.dayHabitsLoadError')).toBe(true)
    expect(findPillButton(tree!.root, 'habits.detail.retry')!.props.variant).toBe('ghost')
    expect(tree!.root.findAllByType('ListRow').some((node: { props: { title?: string } }) => node.props.title === 'habits.detail.addSubHabit')).toBe(true)
    TestRenderer.act(() => child().props.actions.onDetail())
    expect(mocks.routerPush).toHaveBeenCalledOnce()
    const retry = tree!.root.findAllByType('PillButton').find((node: { props: { children?: string; label?: string } }) => (node.props.label ?? node.props.children) === 'habits.detail.retry')
    TestRenderer.act(() => retry!.props.onClick())

    mocks.scopedError = false
    TestRenderer.act(() => tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />))
    expect(child().props.completionReadOnly).toBe(false)
    expect(tree!.root.findByProps({ testID: 'detail-children' }).props.accessibilityState).toEqual({ busy: false })
  })

  it.each([false, true])('renders detail while the unrelated list is pending and then rejected, legacy=%s', (legacy) => {
    mocks.detail = legacy ? makeDetail() : { ...makeEnrichedHabitDetail(), isBadHabit: false }
    mocks.allHabits.clear()
    mocks.allHabitsLoading = true
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(textsOf(tree!.root)).toContain(mocks.detail.title)
    mocks.allHabitsLoading = false
    mocks.allHabitsError = true
    TestRenderer.act(() => tree!.update(<HabitDetailScreen habitId="habit-1" />))
    expect(textsOf(tree!.root)).toContain(mocks.detail.title)
    expect(textsOf(tree!.root)).not.toContain('habits.detail.loadError')
    expect(mocks.allHabitsEnabled).toBe(legacy)
  })

  it('shows the tags and the linked goal as rows, and opens the selected goal', () => {
    mocks.allHabits.set('habit-1', makeScopedParent())
    mocks.scopedHabits.set('habit-1', makeScopedParent())
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    expect(tree!.root.findAllByType('ListRow').find((node: TestNode) => node.props.title === 'habits.form.tags')!.props.value).toContain('Focus')
    TestRenderer.act(() => {
      tree!.root.findAllByType('ListRow').find((node: TestNode) => node.props.value === 'Read more books')!.props.onClick()
    })
    expect(tree!.root.findByProps({ testID: 'read-goal' }).props.goalId).toBe('goal-1')
    expect(mocks.routerPush).not.toHaveBeenCalled()
  })

  it('shows a long tag name in full on the tags row', () => {
    const name = 'A tag name with many words describing the people and activities I enjoy'
    mocks.allHabits.set('habit-1', { ...makeScopedParent(), tags: [{ id: 'long-tag', name, color: '#000000' }] })
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(tree.root.findAllByType('ListRow').find((node: TestNode) => node.props.title === 'habits.form.tags')!.props.value).toBe(name)
    TestRenderer.act(() => tree.unmount())
  })

  it('moves to an older history month without the removed history note', () => {
    mocks.detail = { ...makeDetail(), createdAtUtc: '2025-01-01T12:00:00Z' }
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })

    openHistory(tree)
    const previousMonth = tree!.root.findAllByType('PillButton')
      .find((node: { props: { label?: string } }) => node.props.label === 'habits.detail.previousMonth')
    TestRenderer.act(() => {
      for (let index = 0; index < 13; index += 1) previousMonth!.props.onClick()
    })

    expect(tree!.root.findAll((node: { props: { children?: unknown } }) => node.props.children === 'July 2025').length).toBeGreaterThan(0)
    expect(tree!.root.findAll((node: { props: { children?: unknown } }) => node.props.children === 'habits.detail.olderHistoryUnavailable')).toHaveLength(0)
  })

  it('pops child then parent history back to Today without duplicating the parent', () => {
    mocks.history = [
      { path: '/?date=2026-08-28', selectedDate: '2026-08-28' },
      { path: '/habits/parent-1?date=2026-08-28&from=today', selectedDate: '2026-08-28' },
      { path: '/habits/child-1?date=2026-08-28&parent=parent-1&from=today', selectedDate: '2026-08-28' },
    ]
    mocks.routerBack.mockImplementation(() => { mocks.history.pop() })
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(
        <HabitDetailScreen habitId="child-1" date="2026-08-28" parentId="parent-1" fromToday />,
      )
    })

    TestRenderer.act(() => tree!.root.findByProps({ accessibilityLabel: 'common.backToParentHabit' }).props.onPress())
    expect(mocks.history.map((entry) => entry.path)).toEqual([
      '/?date=2026-08-28',
      '/habits/parent-1?date=2026-08-28&from=today',
    ])

    TestRenderer.act(() => {
      tree!.update(<HabitDetailScreen habitId="parent-1" date="2026-08-28" fromToday />)
    })
    TestRenderer.act(() => tree!.root.findByProps({ accessibilityLabel: 'common.backToToday' }).props.onPress())

    expect(mocks.history).toEqual([
      { path: '/?date=2026-08-28', selectedDate: '2026-08-28' },
    ])
    expect(mocks.routerPush).not.toHaveBeenCalled()
  })

  it.each([
    { unit: 'Month', origin: '2026-01-31', advanced: '2026-02-28', originalDay: 31, rejectedDay: 28 },
    { unit: 'Year', origin: '2024-02-29', advanced: '2025-02-28', originalDay: 29, rejectedDay: 28 },
  ])('keeps $unit strip and month history anchored after due date advancement', (example) => {
    vi.setSystemTime(new Date(`${example.origin}T12:00:00Z`))
    mocks.logs = []
    mocks.detail = habitDetailSchema.parse({ ...makeDetail(), children: [], days: [],
      createdAtUtc: `${example.origin.slice(0, 7)}-01T12:00:00Z`,
      frequencyUnit: example.unit, frequencyQuantity: 1, dueDate: example.origin,
      scheduledStartDate: example.origin })
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date={example.origin} />) })
    openHistory(tree)
    expect(tree!.root.findByProps({ testID: `history-day-${example.originalDay}-inside` }).props.outcome).toBe('open')
    expect(tree!.root.findByProps({ testID: `history-day-${example.rejectedDay}-inside` }).props.outcome).toBe('not-scheduled')
    expect(ringDays(tree).at(-1)).toBe('open')
    mocks.detail = { ...mocks.detail, dueDate: example.advanced }
    TestRenderer.act(() => { tree!.update(<HabitDetailScreen habitId="habit-1" date={example.origin} />) })
    expect(tree!.root.findByProps({ testID: `history-day-${example.originalDay}-inside` }).props.outcome).toBe('open')
    expect(tree!.root.findByProps({ testID: `history-day-${example.rejectedDay}-inside` }).props.outcome).toBe('not-scheduled')
    expect(ringDays(tree).at(-1)).toBe('open')
  })

  it.each([0, 1] as const)('maps interval weeks into history and strip with week start %i', (weekStartDay) => {
    mocks.weekStartDay = weekStartDay
    mocks.logs = []
    for (const example of [
      { unit: 'Month', date: '2026-02-28', dueDate: '2026-06-30', scheduled: true },
      { unit: 'Month', date: '2026-03-31', dueDate: '2026-06-30', scheduled: false },
      { unit: 'Month', date: '2026-05-31', dueDate: '2026-06-30', scheduled: weekStartDay === 0 },
      { unit: 'Week', date: '2026-02-14', dueDate: '2026-03-14', scheduled: true },
      { unit: 'Week', date: '2026-02-21', dueDate: '2026-03-14', scheduled: false },
    ]) {
      vi.setSystemTime(new Date(`${example.date}T12:00:00Z`))
      mocks.detail = habitDetailSchema.parse({ ...makeDetail(), children: [], days: [],
        createdAtUtc: '2026-01-01T12:00:00Z', frequencyUnit: example.unit, frequencyQuantity: 1,
        intervalWeeks: 2, scheduledStartDate: '2026-01-31', dueDate: example.dueDate })
      let tree!: ReturnType<typeof TestRenderer.create>
      TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date={example.date} />) })
    openHistory(tree)
      const day = Number(example.date.slice(-2))
      expect(tree.root.findByProps({ testID: `history-day-${day}-inside` }).props.outcome)
        .toBe(example.scheduled ? 'open' : 'not-scheduled')
      expect(ringDays(tree).at(-1)).toBe('open')
      TestRenderer.act(() => tree.unmount())
    }
  })

  it.each([0, 1] as const)('agrees on Sunday bad-habit completion with week start %i', (weekStartDay) => {
    vi.setSystemTime(new Date('2026-03-01T12:00:00Z'))
    mocks.weekStartDay = weekStartDay
    mocks.realHeaderRing = true
    mocks.logs = []
    mocks.scopedHabits = new Map()
    mocks.detail = habitDetailSchema.parse({ ...makeDetail(), children: [], days: [],
      createdAtUtc: '2026-01-01T12:00:00Z', isBadHabit: true,
      frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 2,
      scheduledStartDate: '2026-01-31', dueDate: '2026-03-09' })
    asLeaf()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-03-01" />) })
    openHistory(tree)
    const scheduled = weekStartDay === 1

    expect(tree.root.findByProps({ testID: 'history-day-1-inside' }).props.outcome)
      .toBe(scheduled ? 'full' : 'not-scheduled')
    expect(ringDays(tree).at(-1)).toBe('done')
  })

  it('reconciles an explicit-date log and unlog across the mounted detail', async () => {
    mocks.log.mockImplementation(({ date }: { habitId: string; date: string }) => {
      const existing = mocks.logs.some((entry) => entry.date === date)
      mocks.logs = existing
        ? mocks.logs.filter((entry) => entry.date !== date)
        : [...mocks.logs, { id: 'selected', date, value: 1, createdAtUtc: `${date}T12:00:00Z` }]
      mocks.metrics = { ...mocks.metrics, totalCompletions: existing ? 2 : 3 }
    })
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    openHistory(tree)

    expect(headerLog(tree!.root).props.logged).toBe(false)
    expect(tree!.root.findByProps({ testID: 'history-day-28-inside' }).props.outcome).toBe('none')
    expect(tree!.root.findAllByProps({ testID: 'stat-habits.detail.totalCompletions' })).toHaveLength(0)

    await TestRenderer.act(async () => {
      headerLog(tree!.root).props.onPress()
      await Promise.resolve()
      tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    expect(headerLog(tree!.root).props.logged).toBe(true)
    expect(tree!.root.findByProps({ testID: 'history-day-28-inside' }).props.outcome).toBe('full')

    await TestRenderer.act(async () => {
      headerLog(tree!.root).props.onPress()
      await Promise.resolve()
      tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    expect(headerLog(tree!.root).props.logged).toBe(false)
    expect(tree!.root.findByProps({ testID: 'history-day-28-inside' }).props.outcome).toBe('none')
  })

  it('keeps a remounted offline detail aligned with the retained first intent', async () => {
    mocks.log.mockImplementation(async ({ habitId, date, intent }: {
      habitId: string
      date: string
      intent: 'log' | 'unlog'
    }) => {
      const response = await performQueuedApiMutation({
        type: 'logHabit',
        scope: 'habits',
        endpoint: `/api/habits/${habitId}/log`,
        method: 'POST',
        payload: { date },
        entityType: 'habit',
        targetEntityId: habitId,
        dedupeKey: `habit-toggle:${habitId}:${date}`,
      })
      mocks.logs = intent === 'log'
        ? [...mocks.logs, { id: 'optimistic', date, value: 1, createdAtUtc: `${date}T12:00:00Z` }]
        : mocks.logs.filter((entry) => entry.date !== date)
      return response
    })

    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })

    TestRenderer.act(() => headerLog(tree!.root).props.onPress())
    await vi.waitFor(() => expect(mocks.logs.some((entry) => entry.date === '2026-08-28')).toBe(true))
    TestRenderer.act(() => {
      tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    expect(headerLog(tree!.root).props.logged).toBe(true)

    TestRenderer.act(() => tree!.unmount())
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    TestRenderer.act(() => headerLog(tree!.root).props.onPress())
    await Promise.resolve()
    TestRenderer.act(() => {
      tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })

    expect(headerLog(tree!.root).props.logged).toBe(true)
    expect(getQueuedMutations()).toHaveLength(1)

    const retained = await performQueuedApiMutation({
      type: 'logHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-1/log',
      method: 'POST',
      payload: { date: '2026-08-28' },
      entityType: 'habit',
      targetEntityId: 'habit-1',
      dedupeKey: 'habit-toggle:habit-1:2026-08-28',
    })
    expect(retained).toMatchObject({ retained: true })
    expect(getQueuedMutations()).toHaveLength(1)

    offlineMocks.setOnline(true)
    await flushQueuedMutations()

    expect(offlineMocks.serverLoggedHabits).toEqual(new Set(['habit-1']))
    expect(getQueuedMutations()).toEqual([])
    expect(headerLog(tree!.root).props.logged).toBe(true)
  })

  it('uses the selected date for recurring child completion and mutations', () => {
    mocks.scopedHabits.set('child-1', makeScopedChild('2026-08-29'))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-29" />)
    })
    expect(tree!.root.findByProps({ testID: 'child-child-1' }).props.state).toBe('done')

    mocks.scopedHabits.set('child-1', makeScopedChild('2026-08-28'))
    TestRenderer.act(() => {
      tree!.update(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    const historicalChild = tree!.root.findByProps({ testID: 'child-child-1' })
    expect(historicalChild.props.state).toBe('done')
    TestRenderer.act(() => historicalChild.props.actions.onUnlog())
    TestRenderer.act(() => tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateUnlogQuestion' }).props.onConfirm())
  })

  it('announces full dates for logged and unlogged history cells and keeps the log time', () => {
    mocks.language = 'en'
    mocks.uses24HourClock = true
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    openHistory(tree)

    const loggedLabel = tree!.root.findByProps({ testID: 'history-day-26-inside' }).props.accessibilityLabel
    const unloggedLabel = tree!.root.findByProps({ testID: 'history-day-28-inside' }).props.accessibilityLabel
    const loggedTime = formatLocaleDateTime('2026-08-26T12:00:00Z', 'en', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
    expect(loggedLabel).toContain('Wednesday, August 26, 2026')
    expect(loggedLabel).toContain(loggedTime)
    expect(unloggedLabel).toBe('Friday, August 28, 2026')
  })

  it('announces logged time in 12-hour format under a 24-hour locale', () => {
    mocks.language = 'pt-BR'
    mocks.uses24HourClock = false
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    openHistory(tree)
    const loggedTime = formatLocaleDateTime('2026-08-26T12:00:00Z', 'pt-BR', { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' })
    expect(tree!.root.findByProps({ testID: 'history-day-26-inside' }).props.accessibilityLabel).toContain(loggedTime)
  })

  it.each(['2026-08-29', '2026-08-28'])(
    'renders a logged general child done and unlogs it on %s',
    (date) => {
      mocks.scopedHabits.set('child-1', makeLoggedGeneralChild())
      let tree: ReturnType<typeof TestRenderer.create>
      TestRenderer.act(() => {
        tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date={date} />)
      })

      const child = tree!.root.findByProps({ testID: 'child-child-1' })
      expect(child.props.state).toBe('done')
      expect(child.props.action).toBe('unlog')
      expect(child.props.completionReadOnly).toBe(false)

      TestRenderer.act(() => child.props.actions.onUnlog())
      if (date < '2026-08-29') {
        TestRenderer.act(() => tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateUnlogQuestion' }).props.onConfirm())
      }
    },
  )
  it('composes one 24px gap between the blocks of the page with no empty status slot', () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const content = tree.root.findByProps({ testID: 'habit-detail-content' })
    expect(StyleSheet.flatten(content.props.style)).toMatchObject({ gap: 24 })
    const region = content.findAll((node: TestNode) => node.type === 'View' && node.props.accessibilityLiveRegion === 'polite')[0]!
    expect(region.children).toHaveLength(0)
  })

  it('keeps manual description selection outside the disclosure press target after copy fails', async () => {
    const description = 'A note worth selecting\nWith the complete second line'
    mocks.detail = { ...makeDetail(), description }
    clipboard.getStringAsync.mockRejectedValue(new Error('denied'))
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const copy = tree.root.findAllByType('Pressable').find((node: TestNode) => node.props.accessibilityLabel === 'habits.detail.copyDescription')!
    await TestRenderer.act(async () => { copy.props.onPress(); await Promise.resolve() })
    expect(textsOf(tree.root)).toContain('habits.detail.copyFailed')
    const selectedText = tree.root.findAllByType('Text').find((node: TestNode) => node.props.children === description && node.props.selectable)!
    expect(selectedText).toBeDefined()
    for (let ancestor = selectedText.parent; ancestor; ancestor = ancestor.parent) {
      expect(ancestor.type, 'Selection release must not activate a disclosure ancestor').not.toBe('Pressable')
    }
    expect(tree.root.findAllByType('Text').find((node: TestNode) => node.props.children === description && node.props.selectable)).toBeDefined()
  })

  it('copies the full description from habit details', async () => {
    const description = '**A full note**\n\n' + 'Long description. '.repeat(100)
    mocks.detail = { ...makeDetail(), description }
    clipboard.getStringAsync.mockResolvedValue(description)
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const copy = tree.root.findAllByType('Pressable').find((node: TestNode) => node.props.accessibilityLabel === 'habits.detail.copyDescription')
    expect(copy).toBeDefined()
    await TestRenderer.act(async () => { await copy!.props.onPress() })
    expect(clipboard.setStringAsync).toHaveBeenCalledWith(description)
    expect(clipboard.getStringAsync).toHaveBeenCalled()
    expect(tree.root.findAllByType('Text').find((node: TestNode) => node.props.children === description && node.props.selectable)).toBeDefined()
  })

  it('keeps the complete plain description visible with independent safe absolute links', () => {
    const description = '  **Read** <b>this</b>\n\nhttps://example.com/notes?q=one&next=two\nhttps://example.com/a%20b?q=%23value\nhttp://example.org/' + 'long'.repeat(100) + '\nDone.'
    mocks.detail = { ...makeDetail(), description }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const section = tree.root.findByProps({ testID: 'habit-detail-description' })
    const prose = section.findByProps({ testID: 'habit-description' })
    const textContent = (node: { children: (string | { children: unknown[] })[] }): string => node.children.map((child) => typeof child === 'string' ? child : textContent(child as typeof node)).join('')
    expect(textContent(prose)).toBe(description)
    expect(prose.props.selectable).toBe(true)
    expect(prose.props.numberOfLines).toBeUndefined()
    expect(section.findAllByType('Text').filter((node: TestNode) => typeof node.props.accessibilityState === 'object' && node.props.accessibilityState !== null && 'expanded' in node.props.accessibilityState)).toHaveLength(0)
    const links = section.findAllByType('Text').filter((node: TestNode) => node.props.accessibilityRole === 'link')
    expect(links.map((link: TestNode) => link.props.children)).toEqual(description.match(/https?:\/\/\S+/g))
    expect(links.every((link: TestNode) => link.props.selectable && typeof link.props.onPress === 'function')).toBe(true)
  })

  it('keeps unsafe and malformed description destinations inert', () => {
    const description = 'javascript:alert(1) data:text/html,hello mailto:person@example.com orbit://habit //example.com https:///example.com https://bad%20host https://example.com:wrong javascript:https://example.com https://example.com\\path https://example.com/%zz' + " javascript:alert('https://example.com') data:text/plain,(https://example.com) orbit:open(https://example.com)"
    mocks.detail = { ...makeDetail(), description }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const prose = tree.root.findByProps({ testID: 'habit-description' })
    expect(prose.props.children).toBe(description)
    expect(prose.findAllByType('Text').filter((node: TestNode) => node.props.accessibilityRole === 'link')).toHaveLength(0)
  })

  it('opens only the selected description destination and recovers from native rejection', async () => {
    externalLinks.openURL.mockReset().mockRejectedValueOnce(new Error('No activity')).mockResolvedValue(undefined)
    mocks.detail = { ...makeDetail(), description: 'https://example.com/first\nhttp://example.org/second' }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const section = tree.root.findByProps({ testID: 'habit-detail-description' })
    const link = section.findAllByType('Text').find((node: TestNode) => node.props.accessibilityLabel === 'http://example.org/second')!
    await TestRenderer.act(async () => { await link.props.onPress() })
    expect(externalLinks.openURL).toHaveBeenCalledExactlyOnceWith('http://example.org/second')
    expect(textsOf(section)).toContain('common.error')
    await TestRenderer.act(async () => { pressPillButton(section, 'common.retry'); await Promise.resolve() })
    expect(externalLinks.openURL).toHaveBeenLastCalledWith('http://example.org/second')
    expect(externalLinks.openURL).toHaveBeenCalledTimes(2)
    expect(textsOf(section)).not.toContain('common.error')
    expect(textsOf(section)).toContain('http://example.org/second')
  })

  it.each([320, 412, 1280])('starts the description link retry glyph on the failure text column and centres it in its paint at %s px', async (width) => {
    externalLinks.openURL.mockReset().mockRejectedValueOnce(new Error('No activity')).mockResolvedValue(undefined)
    mocks.detail = { ...makeDetail(), description: 'https://example.com/first' }
    realPillButtons.enabled = true
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const link = tree.root.findByProps({ testID: 'habit-detail-description' }).findAllByType('Text').find((node: TestNode) => node.props.accessibilityLabel === 'https://example.com/first')!
    await TestRenderer.act(async () => { await link.props.onPress() })
    const geometry = measureStartEdgeIconAction(tree, width, 'common.retry', 'common.error')
    const detail = JSON.stringify(geometry)
    expect(geometry.texts, detail).toHaveLength(1)
    expect(geometry.paint.width, detail).toBe(44)
    expect(Math.abs((geometry.glyph.left + geometry.glyph.right) / 2 - (geometry.paint.left + geometry.paint.right) / 2), detail).toBeLessThanOrEqual(0.5)
    expect(Math.abs((geometry.glyph.top + geometry.glyph.bottom) / 2 - (geometry.paint.top + geometry.paint.bottom) / 2), detail).toBeLessThanOrEqual(0.5)
    expect(Math.abs(geometry.glyph.left - geometry.texts[0]!.left), detail).toBeLessThanOrEqual(0.5)
  })

  it.each([false, true])('places the optional description (%s) inside the header block, selectable and in full', (hasDescription) => {
    mocks.detail = { ...makeDetail(), description: hasDescription ? 'A note about this routine' : null }
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const header = tree.root.findAllByType('View').find((node: TestNode) => node.props.testID === 'habit-detail-header-row')!
    const description = header.findAll((node: TestNode) => node.type === 'View' && node.props.testID === 'habit-detail-description')
    expect(description).toHaveLength(hasDescription ? 1 : 0)
    if (hasDescription) {
      const prose = tree.root.findAllByType('Text').find((node: TestNode) => node.props.children === 'A note about this routine' && node.props.selectable)
      expect(prose).toBeDefined()
      expect(prose.props.numberOfLines).toBeUndefined()
    }
  })

  it('keeps a populated completion boundary inside the header block', () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-30" />) })
    const headerBlock = tree.root.findByType('ScrollView').findAllByType('View')[0]!
    expect(textsOf(headerBlock)).toContain('habits.todayBoundary.future')
    const region = headerBlock.findAll((node: { type: unknown; props: { accessibilityLiveRegion?: string } }) =>
      node.type === 'View' && node.props.accessibilityLiveRegion === 'polite')[0]!
    expect(region.children).toHaveLength(0)
  })

  it.each([[320, 190], [412, 225], [1024, 225]])('draws the last 30 days as one ring of the size of the width %i', (width, size) => {
    __setWindowDimensions({ width, height: 892, scale: 1, fontScale: 1 })
    asLeaf()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const ring = tree.root.findAll((node: TestNode) => node.type === DayCircle)[0]!
    expect(ring.props.days).toHaveLength(30)
    expect(ring.props.size).toBe(size)
    expect(tree.root.findAll((node: TestNode) => node.type === 'ScrollView' && node.props.horizontal)).toHaveLength(0)
    TestRenderer.act(() => tree.unmount())
  })

  it.each([
    ['pt-BR', false, '7:30 PM', '19:30'],
    ['en', true, '19:30', '7:30 PM'],
  ])('uses %s and the saved clock in the header and time row', (language, uses24HourClock, expected, excluded) => {
    mocks.language = language
    mocks.uses24HourClock = uses24HourClock
    mocks.detail = { ...makeDetail(), dueTime: '19:30' }
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const header = JSON.stringify(tree!.root.findByProps({ testID: 'habit-detail-header-row' }).findAllByType('Text').map((node: { props: { children?: string } }) => node.props.children))
    expect(header).toContain(expected)
    expect(header).not.toContain(excluded)
  })

  it('shows only the due time for a habit without a frequency', () => {
    mocks.detail = { ...makeDetail(), frequencyUnit: null, frequencyQuantity: null, dueTime: '08:00' }
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const header = tree!.root.findByProps({ testID: 'habit-detail-header-row' }).parent
    expect(header.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === '8:00 AM')).toBe(true)
    expect(JSON.stringify(header.findAllByType('Text').map((node: { props: { children?: string } }) => node.props.children))).not.toContain(' · ')
  })

  it('omits the summary element when there is no frequency or due time', () => {
    mocks.detail = { ...makeDetail(), frequencyUnit: null, frequencyQuantity: null, dueTime: null }
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const header = tree!.root.findByProps({ testID: 'habit-detail-header-row' }).parent
    expect(header.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === '')).toBe(false)
  })

  it('omits the empty read-only schedule row for a habit without a frequency', () => {
    mocks.detail = { ...makeDetail(), frequencyUnit: null, frequencyQuantity: null }
    asLeaf()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    expect(tree!.root.findAllByProps({ title: 'habits.detail.schedule' })).toHaveLength(0)
  })

  it.each([320, 412, 840])('keeps each day circle of the history in its column at %ipx', (width) => {
    mocks.realHistory = true
    vi.setSystemTime(new Date(2026, 7, 12, 12))
    mocks.detail = { ...makeDetail(), createdAtUtc: '2025-01-01T12:00:00Z' }
    asLeaf()
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    openHistory(tree)
    const boxes = measureDaySurface(tree.toJSON(), width)
    const firstRow = boxes.find(box => box.testID === 'month-grid-row-0')!
    const marks = boxes.filter(box => ['day-circle', 'day-history-numeral'].includes(box.testID ?? ''))
    expect(marks.length).toBeGreaterThanOrEqual(28)
    expect(tree.root.findAllByProps({ testID: 'day-history-numeral' }).length).toBeGreaterThan(0)
    expect(tree.root.findAllByProps({ testID: 'day-disc' }).length).toBeGreaterThan(0)
    for (const mark of marks) {
      const column = Math.round((mark.column.left - firstRow.left) / (mark.column.width + 4))
      const allocation = Math.min(44, mark.column.width)
      const expected = mark.column.left + (mark.column.width - allocation) / 2 + 17 + (allocation - 34) * column / 6
      expect(mark.width).toBe(34); expect(mark.height).toBe(34)
      expect(Math.abs(mark.centerX - expected), mark.testID).toBeLessThanOrEqual(0.5)
    }
    const previous = tree.root.findAllByType('PillButton').find((node: TestNode) => node.props.label === 'habits.detail.previousMonth')!
    TestRenderer.act(() => { for (let month = 0; month < 13; month++) previous.props.onClick!() })
    const older = measureDaySurface(tree.toJSON(), width)
    const row = older.find(box => box.testID === 'month-grid-row-0')!
    const unavailable = older.filter(box => box.testID === 'day-history-numeral')
    expect(unavailable).toHaveLength(35)
    for (const mark of unavailable) {
      const column = Math.round((mark.column.left - row.left) / (mark.column.width + 4))
      const allocation = Math.min(44, mark.column.width)
      expect(mark.width).toBe(34); expect(mark.height).toBe(34)
      expect(Math.abs(mark.centerX - mark.column.centerX - (allocation - 34) * (column / 6 - 0.5))).toBeLessThanOrEqual(0.5)
    }
    TestRenderer.act(() => tree.unmount())
  })

  it.each(['', 'My draft'])('opens Astra about the habit from the menu, preserving draft %s', (draft) => {
    useChatStore.getState().setDraft(draft)
    useChatStore.getState().setContextualSuggestion(null)
    useUIStore.getState().setAstraConversationOpen(false)
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const menu = tree.root.findAll((node: TestNode) => typeof node.props.onSelect === 'function' && Array.isArray(node.props.items))[0]!
    TestRenderer.act(() => menu.props.onSelect('review'))
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    const prompt = 'habits.detail.askAstraSeedDefault:{"title":"Read"}'
    if (draft) {
      expect(useChatStore.getState().draft).toBe(draft)
      expect(useChatStore.getState().contextualSuggestion).toMatchObject({ id: 'habit-detail:review:habit-1', prompt })
    } else expect(useChatStore.getState().draft).toBe(prompt)
  })

  it('offers to reschedule a late task on the page of its past day', () => {
    const late = (isOverdue: boolean) => new Map([['habit-1', { ...makeScopedParent(), frequencyUnit: null, frequencyQuantity: null, dueDate: '2026-08-28', isOverdue, isLoggedInRange: false, instances: [] }]])
    mocks.scopedHabitsByDate = new Map([['2026-08-28', late(false)], ['2026-08-29', late(true)]])
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    const menu = tree.root.findAll((node: TestNode) => typeof node.props.onSelect === 'function' && Array.isArray(node.props.items))[0]!
    expect(menu.props.items.map((item: { id: string }) => item.id)).toContain('reschedule')
  })

  it('reports a contained log failure only through the log hook', async () => {
    useAppToastStore.setState({ currentToast: null, queue: [] })
    mocks.log.mockRejectedValueOnce(new Error('log failed'))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    await TestRenderer.act(async () => {
      headerLog(tree!.root).props.onPress()
      await Promise.resolve()
    })
    expect(useAppToastStore.getState().currentToast).toBeNull()
  })

  it.each(['2020-01-01', '2030-01-01'])('rejects an outside date before offline queueing: %s', async (date) => {
    mocks.log.mockImplementation(({ habitId }: { habitId: string }) => performQueuedApiMutation({
      type: 'logHabit', scope: 'habits', endpoint: `/api/habits/${habitId}/log`,
      method: 'POST', payload: { date }, entityType: 'habit', targetEntityId: habitId,
      dedupeKey: `habit-toggle:${habitId}:${date}`,
    }))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date={date} />) })
    await TestRenderer.act(async () => {
      headerLog(tree!.root).props.onPress()
      await Promise.resolve()
    })
    expect(tree!.root.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === 'habits.detail.logDateUnavailable')).toBe(true)
    expect(getQueuedMutations()).toEqual([])
  })

  it('asks before logging a date before the habit existed', async () => {
    expect(en.habits.detail.logDateConfirmMessage).toBe('This logs {name} on {date}.')
    mocks.detail = { ...makeDetail(), createdAtUtc: '2026-08-28T12:00:00Z' }
    mocks.logs = []
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-27" />) })
    TestRenderer.act(() => headerLog(tree!.root).props.onPress())
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateQuestion' }).props.title).toContain('August 27, 2026')
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateQuestion' }).props.title).toContain('Read')
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateQuestion' }).props.confirmLabel).toBe('habits.detail.logDateConfirmLog')
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateQuestion' }).props.onConfirm()
      await Promise.resolve()
    })
  })

  it('names the undo action when confirming an unusual unlog date', () => {
    expect(en.habits.detail.logDateConfirmUnlogMessage).toBe('This undoes the log for {name} on {date}.')
    mocks.detail = { ...makeDetail(), createdAtUtc: '2026-08-28T12:00:00Z' }
    mocks.logs = [{ id: 'selected', date: '2026-08-27', value: 1, createdAtUtc: '2026-08-27T12:00:00Z' }]
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-27" />) })
    TestRenderer.act(() => headerLog(tree!.root).props.onPress())
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateUnlogQuestion' }).props.title).toBe('habits.detail.logDateUnlogQuestion|Read|August 27, 2026')
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateUnlogQuestion' }).props.confirmLabel).toBe('habits.detail.logDateConfirmUnlog')
  })

  it('confirms a child date when its creation time is unavailable from the schedule', async () => {
    const schedule = makeHabitScheduleItem({ createdAtUtc: '2026-08-01T12:00:00Z' })
    mocks.scopedHabits = normalizeHabitQueryData([schedule]).habitsById
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    TestRenderer.act(() => tree!.root.findByProps({ testID: 'child-child-1' }).props.actions.onLog())
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateQuestion' }).props.title).toContain('August 28, 2026')
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateQuestion' }).props.onConfirm()
      await Promise.resolve()
    })
  })

  it('blocks a child date before its own creation despite an earlier parent and due date', () => {
    const schedule = makeHabitScheduleItem({
      createdAtUtc: '2026-08-01T12:00:00Z',
      children: [{ ...makeHabitScheduleItem().children[0]!, createdAtUtc: '2026-08-29T08:00:00Z' }],
    })
    mocks.scopedHabits = normalizeHabitQueryData([schedule]).habitsById
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    TestRenderer.act(() => tree!.root.findByProps({ testID: 'child-child-1' }).props.actions.onLog())
    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.detail.logDateQuestion' })).toHaveLength(0)
    expect(tree!.root.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === 'habits.detail.logDateUnavailable')).toBe(true)
    expect(tree!.root.findByProps({ testID: 'child-child-1' }).parent.parent.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === 'habits.detail.logDateUnavailable')).toBe(true)
  })

  it('unlogs a previously saved child date before its own creation', async () => {
    mocks.scopedHabits.set('child-1', {
      ...makeScopedChild('2026-08-28'),
      createdAtUtc: '2026-08-29T08:00:00Z',
      createdAtUtcIsInherited: false,
      isCompleted: true,
    })
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })

    TestRenderer.act(() => tree!.root.findByProps({ testID: 'child-child-1' }).props.actions.onUnlog())
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateConfirmTitle' }).props.confirmLabel).toBe('habits.detail.logDateConfirmUnlog')
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateConfirmTitle' }).props.message).toBe('habits.detail.logDateConfirmPermanentUnlogMessage')
    expect(en.habits.detail.logDateConfirmPermanentUnlogMessage).toBe('This removes the log for {name} on {date}. It cannot be undone.')
    expect(ptBR.habits.detail.logDateConfirmPermanentUnlogMessage).toBe('Isso remove o registro de {name} em {date}. Não dá para desfazer.')
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateConfirmTitle' }).props.onConfirm()
      await Promise.resolve()
    })
    expect(tree!.root.findAllByType('Text').some((node: { props: { children?: string } }) => node.props.children === 'habits.detail.logDateUnavailable')).toBe(false)
  })

  it('keeps a precreation child log when permanent removal is canceled', () => {
    mocks.scopedHabits.set('child-1', {
      ...makeScopedChild('2026-08-28'),
      createdAtUtc: '2026-08-29T08:00:00Z',
      createdAtUtcIsInherited: false,
      isCompleted: true,
    })
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })

    TestRenderer.act(() => tree!.root.findByProps({ testID: 'child-child-1' }).props.actions.onUnlog())
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateConfirmTitle' }).props.message).toBe('habits.detail.logDateConfirmPermanentUnlogMessage')
    TestRenderer.act(() => tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateConfirmTitle' }).props.onCancel())

    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.detail.logDateQuestion' })).toHaveLength(0)
    TestRenderer.act(() => tree!.root.findByProps({ testID: 'child-child-1' }).props.actions.onUnlog())
    expect(tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateConfirmTitle' }).props.message).toBe('habits.detail.logDateConfirmPermanentUnlogMessage')
  })

  it.each([
    ['child-1', 'habit-1'],
    ['grandchild-1', 'child-1'],
  ])('blocks a direct %s detail log before its own creation', (targetId, parentId) => {
    const schedule = makeHabitScheduleItem()
    const child = schedule.children[0]!
    schedule.children = [{ ...child, createdAtUtc: '2026-08-29T08:00:00Z', children: [{ ...child, id: 'grandchild-1', createdAtUtc: '2026-08-29T08:00:00Z', children: [] }] }]
    mocks.allHabits = normalizeHabitQueryData([schedule]).habitsById
    mocks.detail = { ...makeDetail(), id: targetId, createdAtUtc: '2026-08-29T08:00:00Z', children: [] }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId={targetId} parentId={parentId} date="2026-08-28" />) })
    const region = tree!.root.findAll((node: { type: unknown; props: { accessibilityLiveRegion?: string } }) =>
      node.type === 'View' && node.props.accessibilityLiveRegion === 'polite')[0]!
    expect(region.children).toHaveLength(0)
    TestRenderer.act(() => headerLog(tree!.root).props.onPress())
    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.detail.logDateQuestion' })).toHaveLength(0)
    expect(tree!.root.findAll((node: { type: unknown; props: { accessibilityLiveRegion?: string } }) =>
      node.type === 'View' && node.props.accessibilityLiveRegion === 'polite')[0]).toBe(region)
    expect(textsOf(region)).toContain('habits.detail.logDateUnavailable')
  })

  it('logs a child date after its own creation without confirmation', async () => {
    const schedule = makeHabitScheduleItem({
      createdAtUtc: '2026-08-01T12:00:00Z',
      children: [{ ...makeHabitScheduleItem().children[0]!, createdAtUtc: '2026-08-27T08:00:00Z' }],
    })
    mocks.scopedHabits = normalizeHabitQueryData([schedule]).habitsById
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />) })
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'child-child-1' }).props.actions.onLog()
      await Promise.resolve()
    })
    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.detail.logDateQuestion' })).toHaveLength(0)
  })

  it('replaces checklist confirmation with the unusual-date confirmation', async () => {
    mocks.logs = []
    mocks.detail = { ...makeDetail(), createdAtUtc: '2026-08-28T12:00:00Z', checklistItems: [{ text: 'First', isChecked: false }] }
    mocks.checklist.mockResolvedValue(undefined)
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-27" />) })
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'habit-checklist' }).props.onToggle(0)
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.checklistCompleteTitle' }).props.onConfirm()
      await Promise.resolve()
    })
    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.checklistCompleteTitle' })).toHaveLength(0)
    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.detail.logDateQuestion' })).toHaveLength(1)
  })

  it('contains and reports a checklist failure', async () => {
    mocks.detail = { ...makeDetail(), checklistItems: [{ text: 'First', isChecked: false }] }
    mocks.checklist.mockRejectedValueOnce(new Error('checklist failed'))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })

    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'habit-checklist' }).props.onToggle(0)
      await Promise.resolve()
    })

    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.checklistCompleteTitle' })).toHaveLength(0)
  })

  it('offers to log the habit after its last checklist item is completed', async () => {
    mocks.detail = { ...makeDetail(), checklistItems: [{ text: 'First', isChecked: false }] }
    mocks.checklist.mockResolvedValueOnce(undefined)
    mocks.log.mockResolvedValueOnce(undefined)
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })

    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'habit-checklist' }).props.onToggle(0)
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.checklistCompleteTitle' }).props.onConfirm()
      await Promise.resolve()
    })

    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.checklistCompleteTitle' })).toHaveLength(0)
  })

  it('closes the checklist log confirmation before the log settles', async () => {
    mocks.detail = { ...makeDetail(), checklistItems: [{ text: 'First', isChecked: false }] }
    mocks.checklist.mockResolvedValueOnce(undefined)
    mocks.log.mockReturnValueOnce(new Promise(() => {}))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'habit-checklist' }).props.onToggle(0)
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.checklistCompleteTitle' }).props.onConfirm()
      await Promise.resolve()
    })

    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.checklistCompleteTitle' })).toHaveLength(0)
  })

  it('keeps checklist edits without offering old-day completion', async () => {
    mocks.detail = { ...makeDetail(), checklistItems: [{ text: 'First', isChecked: false }] }
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-19" />)
    })
    expect(tree!.root.findAllByType('Text').filter((node: { props: { children?: string } }) => node.props.children === 'habits.todayBoundary.readOnly')).toHaveLength(1)

    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'habit-checklist' }).props.onToggle(0)
      await Promise.resolve()
    })

    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.checklistCompleteTitle' })).toHaveLength(0)
  })

  it('uses the account day and disables completion after rollover while mounted', () => {
    mocks.timeZone = 'Pacific/Kiritimati'
    vi.setSystemTime(new Date('2026-08-30T09:59:59Z'))
    mocks.scopedHabits.set('child-1', makeScopedChild('2026-08-23'))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-23" />)
    })
    expect(headerLog(tree!.root).props.disabled).toBe(false)
    TestRenderer.act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(headerLog(tree!.root).props.disabled).toBe(true)
    expect(tree!.root.findByProps({ testID: 'child-child-1' }).props.completionReadOnly).toBe(true)
    expect(textsOf(tree!.root)).toContain('habits.todayBoundary.readOnly')
  })

  it('deletes the habit and returns to the selected day', async () => {
    mocks.deleteHabit.mockResolvedValueOnce(undefined)
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })

    TestRenderer.act(() => {
      tree!.root.findByProps({ title: 'habits.deleteHabit' }).props.onClick()
    })
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.deleteConfirmTitle' }).props.onConfirm()
      await Promise.resolve()
    })

    expect(mocks.routerReplace).toHaveBeenCalledWith({
      pathname: '/(tabs)',
      params: { date: '2026-08-28' },
    })
  })

  it('shows no load error while it leaves, when the delete has already removed the detail query', async () => {
    mocks.deleteHabit.mockImplementationOnce(() => { mocks.detail = null; return Promise.resolve() })
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    TestRenderer.act(() => {
      tree.root.findByProps({ title: 'habits.deleteHabit' }).props.onClick()
    })
    await TestRenderer.act(async () => {
      tree.root.findByProps({ testID: 'confirm-habits.deleteConfirmTitle' }).props.onConfirm()
      await Promise.resolve()
    })

    expect(textsOf(tree.root)).not.toContain('habits.detail.loadError')
    expect(tree.root.findAll((node: TestNode) => node.props.testID === 'result-dialog')).toHaveLength(0)
    expect(mocks.routerReplace).toHaveBeenCalledWith({ pathname: '/(tabs)', params: { date: '2026-08-28' } })
    TestRenderer.act(() => tree.unmount())
  })

  it('leaves habit detail suggestions to the shell composer', () => {
    TestRenderer.act(() => {
      TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })
    expect(useChatStore.getState().contextualSuggestion).toBeNull()
    expect(mocks.routerPush).not.toHaveBeenCalled()
  })

  it('keeps normalized nested tags visible without a slip alert on a sub-habit that avoids nothing', () => {
    mocks.detail = { ...makeDetail(), id: 'child-1', isBadHabit: false, children: [] }
    const normalized = normalizeHabitQueryData([makeTaggedNestedHabitScheduleItem()])
    mocks.allHabits = normalized.habitsById
    mocks.scopedHabits = normalized.habitsById
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="child-1" date="2026-08-28" parentId="habit-1" />)
    })
    expect(tree!.root.findAllByType('ListRow').find((node: TestNode) => node.props.title === 'habits.form.tags')!.props.value).toContain('Nested focus')
    expect(tree!.root.findAllByProps({ title: 'habits.detail.slipAlert' })).toHaveLength(0)
  })

  it('keeps the plan label busy and holds Not now while the plan saves', () => {
    openRescueGate()
    mocks.suggestion = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }
    mocks.updatePending = true
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const proposal = rescueCards(tree.root)[0]!
    expect(findPillButton(proposal, 'habits.detail.rescheduleAccept')?.props.loading).toBe(true)
    expect(findPillButton(proposal, 'habits.reschedule.dismiss')?.props.disabled).toBe(true)
  })

  it('offers Pro and Not now on the free rescue card without asking Astra', () => {
    openRescueGate()
    mocks.hasProAccess = false
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const card = tree.root.findByProps({ testID: 'rescue-free-card' })
    expect(rescueCards(tree.root)).toHaveLength(0)
    expect(textsOf(card)).toEqual(['habits.detail.proGate', 'habits.reschedule.freePrompt', 'habits.reschedule.upgrade', 'habits.reschedule.dismiss'])
    expect(card.findAllByType('PillButton').map((button: TestNode) => [button.props.variant, button.props.size])).toEqual([['primary', 'sm'], ['ghost', 'sm']])
    expect(mocks.rescheduleOptions.length).toBeGreaterThan(0)
    expect(mocks.rescheduleOptions.every((options) => !options.enabled)).toBe(true)

    expect(findPillButton(tree.root, 'habits.reschedule.upgrade')!.props.accessibilityRole).toBe('link')
    TestRenderer.act(() => { pressPillButton(card, 'habits.reschedule.upgrade') })
    expect(mocks.routerPush).toHaveBeenCalledWith('/upgrade')

    TestRenderer.act(() => { pressPillButton(card, 'habits.reschedule.dismiss') })
    expect(tree.root.findAllByProps({ testID: 'rescue-free-card' })).toHaveLength(0)
    expect(textsOf(tree.root)).toContain('habits.detail.orbit.slippingLine')
  })

  it('draws the free rescue block with no card, so the copy starts at the edge of its frame as on the web', () => {
    openRescueGate()
    mocks.hasProAccess = false
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
    const card = tree.root.find((node: TestNode) => typeof node.type === 'string' && node.props.testID === 'rescue-free-card')
    const frameStyle = StyleSheet.flatten(card.props.style) ?? {}
    expect(Object.keys(frameStyle).filter((key) => /^(border|outline|padding|backgroundColor)/.test(key)), 'no card: no ring, no padding and no fill').toEqual([])
    const measured = measureProfileRow(tree.toJSON(), 412, 1)
    const frame = measured.boxes.find((box) => box.testID === 'rescue-free-card')!
    const prompt = measured.texts.find((text) => text.label === 'habits.reschedule.freePrompt')!
    expect(prompt.left, 'the prompt starts at the left edge of the block').toBe(frame.left)
  })

  it('asks again on the next press after a delete fails', async () => {
    mocks.deleteHabit.mockRejectedValueOnce(new Error('delete failed'))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-28" />)
    })

    TestRenderer.act(() => {
      tree!.root.findByProps({ title: 'habits.deleteHabit' }).props.onClick()
    })
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.deleteConfirmTitle' }).props.onConfirm()
      await Promise.resolve()
    })

    expect(tree!.root.findAllByProps({ testID: 'confirm-habits.deleteConfirmTitle' })).toHaveLength(0)
    TestRenderer.act(() => { tree!.root.findByProps({ title: 'habits.deleteHabit' }).props.onClick() })
    expect(tree!.root.findByProps({ testID: 'confirm-habits.deleteConfirmTitle' })).toBeDefined()
  })

  it('keeps the hour that the person picked through the question of an unusual date', async () => {
    mocks.detail = { ...makeDetail(), children: [], dueTime: '08:00:00', createdAtUtc: '2026-08-28T12:00:00Z' }
    mocks.logs = []
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" date="2026-08-27" />) })
    const sheet = () => tree!.root.findByType(LogTimeSheet).props as React.ComponentProps<typeof LogTimeSheet>
    let answer: unknown
    await TestRenderer.act(async () => { answer = await sheet().onSave('07:30') })
    expect(answer).not.toBe(false)
    expect(mocks.log).not.toHaveBeenCalled()
    await TestRenderer.act(async () => {
      tree!.root.findByProps({ testID: 'confirm-habits.detail.logDateQuestion' }).props.onConfirm()
      await Promise.resolve()
    })
    expect(mocks.log).toHaveBeenCalledWith({ habitId: 'habit-1', date: '2026-08-27', intent: 'log', takenAtUtc: expect.any(String) })
  })

  it('contains and reports a reschedule failure', async () => {
    openRescueGate()
    mocks.suggestion = {
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      dueDate: '2026-08-30',
      dueTime: null,
      days: [],
      rationale: 'Try tomorrow',
    }
    mocks.update.mockRejectedValueOnce(new Error('reschedule failed'))
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />)
    })

    await TestRenderer.act(async () => {
      pressPillButton(tree!.root, 'habits.detail.rescheduleAccept')
      await Promise.resolve()
    })

    expect(rescueCards(tree!.root)).toHaveLength(1)
    expect(findPillButton(tree!.root, 'habits.detail.rescheduleAccept')).toBeDefined()
  })

})
