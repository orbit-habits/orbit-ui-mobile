import React from 'react'
import { RootScrollProvider } from '@/components/shell/root-scroll-context'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { __setScrollToImpl } from '../../test-mocks/react-native'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import * as ReactNative from 'react-native'
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { createMockAchievement, createMockGoal } from '@orbit/shared/__tests__/factories'

import ProgressScreen from '@/app/(tabs)/progress'
import StreakPage from '@/app/progress/streak'
import GoalsPage from '@/app/progress/goals'
import AchievementsPage from '@/app/progress/achievements'
import { ListRow } from '@/components/ui/list-row'
import type { ProgressSubmenuId } from '@orbit/shared/utils/progress-navigation'
import { PillButton } from '@/components/ui/pill-button'
import { answerLabel, findAnswers } from '@/__tests__/support/kit-answers'
import { i18n } from '@/lib/i18n'
import { createTokensV2 } from '@/lib/theme'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

const habitsById = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({ data: { habitsById }, isLoading: false, isError: false, refetch: vi.fn() }) }))

const TestRenderer = require('react-test-renderer')
const theme = vi.hoisted((): { mode: 'dark' | 'light' } => ({ mode: 'dark' }))
const accessibilityMocks = vi.hoisted(() => ({ sendAccessibilityEvent: vi.fn(), announceForAccessibility: vi.fn(), focusEffects: [] as (() => void)[] }))

vi.mock('react-native', async () => {
  const native = await vi.importActual<typeof import('react-native')>('react-native')
  return {
    ...native,
    AccessibilityInfo: {
      ...native.AccessibilityInfo,
      sendAccessibilityEvent: accessibilityMocks.sendAccessibilityEvent,
      announceForAccessibility: accessibilityMocks.announceForAccessibility,
    },
  }
})

type TestNode = {
  type: unknown
  instance: unknown
  props: Record<string, unknown>
  parent: TestNode | null
  children: (TestNode | string | number)[]
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

type HabitRowHost = Parameters<typeof measureProfileRow>[0]

type TestTree = {
  toJSON: () => HabitRowHost | HabitRowHost[] | null
  root: TestNode
  update: (element: React.ReactElement) => void
}

const mocks = vi.hoisted(() => ({
  create: { mutateAsync: vi.fn().mockResolvedValue({ id: 'goal-created' }), isPending: false },
  router: { dismissTo: vi.fn(), navigate: vi.fn(), push: vi.fn() },
  retrospectiveHook: vi.fn(),
  gamificationEnabled: vi.fn(),
  useRealRepair: false,
  repairRequest: vi.fn(),
  repair: { mutate: vi.fn(), isPending: false, isError: false, error: null as { status: number } | null },
  reorder: { mutate: vi.fn(), isPending: false, isError: false },
  drag: vi.fn(),
  dragActive: false,
  usePortugueseCatalog: false,
  updateStatus: { mutate: vi.fn(), isPending: false },
  account: {
    profile: { timeZone: 'America/Sao_Paulo', canViewGamification: true, hasProAccess: true, currentStreak: 4, longestStreak: 9, totalXp: 150 },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  goals: {
    data: { allGoals: [] as Record<string, unknown>[] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  gamification: {
    profile: {
      totalXp: 150,
      level: 2,
      levelTitle: 'Explorer',
      xpForCurrentLevel: 100,
      xpForNextLevel: 200,
      xpToNextLevel: 50,
      achievementsEarned: 0,
      achievementsTotal: 0,
      achievements: [] as Record<string, unknown>[],
      userAchievements: [],
      currentStreak: 4,
      longestStreak: 9,
      lastActiveDate: null,
      isPro: true,
      achievementsLocked: false,
      nextReward: { nextLevel: 3, nextLevelTitle: 'Navigator', xpToNextLevel: 50, proTeaser: null },
    },
    xpProgress: 50,
    isLoading: false,
    isError: false,
    error: { status: 500, data: { error: 'Server error', errorCode: 'INTERNAL_SERVER_ERROR' } },
    refetch: vi.fn(),
  },
  retrospective: {
    data: {
      period: 'month',
      metrics: {
        completionRate: 75,
        totalCompletions: 18,
        totalScheduled: 24,
        activeDays: 12,
        periodDays: 30,
        currentStreak: 4,
        bestStreak: 9,
        badHabitSlips: 0,
        weeklyConsistency: [10, 20, 30, 80, 50, 60, 70],
        topHabits: [{ name: 'Read', emoji: null as string | null, completionRate: 90, completedCount: 9, scheduledCount: 10, isOneTime: false, habitId: undefined as string | null | undefined }],
        needsAttention: [],
      },
      narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
      fromCache: false,
    },
    isLoading: false,
    isError: false,
    error: null as { status?: number; data: { errorCode: string } } | null,
    refetch: vi.fn(),
  },
  freeze: {
    streakInfo: {
      currentStreak: 4,
      longestStreak: 9,
      lastActiveDate: null as string | null,
      firstEligibleDate: undefined as string | null | undefined,
      freezesUsedThisMonth: 1,
      freezesAvailable: 2,
      maxFreezesPerMonth: 3,
      isFrozenToday: false,
      recentFreezeDates: [] as string[],
      streakFreezesAccumulated: 2,
      maxStreakFreezesAccumulated: 3,
      daysUntilNextFreeze: 3,
      freezesAvailableToUse: 2,
      canEarnMore: true,
      isRepairAvailable: false,
      repairDate: null as string | null,
      repairableGapDates: undefined as string[] | undefined,
      lastFreezeCoveredDate: null as string | null,
      freezeBankRemaining: null as number | null,
    },
    streakQuery: { isError: false, data: null as object | null, refetch: vi.fn() },
    isFrozenToday: false,
    freezesAvailable: 2,
    streakFreezesAccumulated: 2,
    maxStreakFreezesAccumulated: 3,
    freezesUsedThisMonth: 1,
    maxFreezesPerMonth: 3,
    daysUntilNextFreeze: 3,
  },
  streakSnapshotZones: null as Set<string> | null,
}))

vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next')

  return {
    ...actual,
    useTranslation: () => ({
      t: mocks.usePortugueseCatalog
        ? i18n.t.bind(i18n)
        : (key: string, values?: Record<string, unknown>) =>
          values ? `${key}:${JSON.stringify(values)}` : key,
      i18n: { language: mocks.usePortugueseCatalog ? i18n.language : 'en' },
    }),
  }
})
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))

vi.mock('expo-router', () => ({
  usePathname: () => '/progress', useRouter: () => mocks.router, useFocusEffect: (effect: () => void) => { accessibilityMocks.focusEffects.push(effect) }, useIsFocused: () => true }))
vi.mock('react-native-draggable-flatlist', () => {
  const List = ({ data, renderItem, ...props }: {
    data: ReturnType<typeof createMockGoal>[]
    renderItem: (params: { item: ReturnType<typeof createMockGoal>; getIndex: () => number; drag: () => void; isActive: boolean }) => React.ReactNode
  }) => React.createElement('DraggableFlatList', props, data.map((item, index) => <React.Fragment key={item.id}>{renderItem({ item, getIndex: () => index, drag: mocks.drag, isActive: mocks.dragActive })}</React.Fragment>))
  return { default: List, NestableDraggableFlatList: List, NestableScrollContainer: React.forwardRef((props: React.ComponentProps<typeof ReactNative.ScrollView>, ref: React.ForwardedRef<ReactNative.ScrollView>) => <ReactNative.ScrollView ref={ref} {...props} />) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => mocks.account }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-goals', () => ({
  useCreateGoal: () => mocks.create,
  useGoals: () => mocks.goals,
  useReorderGoals: () => mocks.reorder,
  useUpdateGoalStatus: () => mocks.updateStatus,
}))
vi.mock('@/lib/api-client', () => ({ apiClient: (...args: unknown[]) => mocks.repairRequest(...args) }))
vi.mock('@/hooks/use-gamification', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-gamification')>()
  return {
    useGamificationProfile: (enabled?: boolean) => {
      mocks.gamificationEnabled(enabled)
      return mocks.gamification
    },
    useRepairStreak: (timeZone: string | null) => mocks.useRealRepair ? actual.useRepairStreak(timeZone) : mocks.repair,
    useStreakFreeze: (profile: { streakFreezesAvailable?: number }, timeZone: unknown, enabled = true) => {
      if (!enabled) return { ...mocks.freeze, streakInfo: null, streakFreezesAccumulated: profile.streakFreezesAvailable ?? 0 }
      if (!mocks.streakSnapshotZones || typeof timeZone !== 'string') return mocks.freeze
      if (mocks.streakSnapshotZones.has(timeZone)) return mocks.freeze
      return {
        ...mocks.freeze,
        streakInfo: null,
        isFrozenToday: false,
        streakQuery: { ...mocks.freeze.streakQuery, isError: false },
      }
    },
  }
})
vi.mock('@/hooks/use-retrospective', () => ({
  useProgressRetrospective: () => {
    mocks.retrospectiveHook()
    return mocks.retrospective
  },
}))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: theme.mode }),
}))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: (props: { goalId: string; inline?: boolean; onClose: () => void }) => React.createElement('GoalDetail', props) }))
vi.mock('@/components/ui/pro-badge', () => ({
  ProBadge: () => React.createElement('ProBadge'),
}))
vi.mock('@/components/ui/stat-tile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/stat-tile')>()),
  StatTile: (props: Record<string, unknown>) => React.createElement('StatTile', props),
}))
vi.mock('@/components/ui/confirm-sheet', () => ({
  ConfirmSheet: ({ open, title, confirmLabel, onConfirm }: { open: boolean; title: string; confirmLabel: string; onConfirm: () => void }) => open
    ? React.createElement('ConfirmSheet', { title, confirmLabel, onConfirm })
    : null,
}))

async function renderProgress(createNodeMock?: (element: { props: Record<string, unknown> }) => unknown, screen?: ProgressSubmenuId, openDetails = true): Promise<TestTree> {
  let tree: TestTree | undefined
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(screen === 'streak' ? <StreakPage /> : screen === 'goals' ? <GoalsPage /> : screen === 'achievements' ? <AchievementsPage /> : <ProgressScreen />, { createNodeMock })
    await Promise.resolve()
  })
  if (screen === 'streak' && openDetails) {
    const entry = tree!.root.findAll((node) => node.type === 'Pressable' && String(node.props.accessibilityLabel).startsWith('progressScreen.streak.freezes'))[0]
    if (entry && !entry.props.disabled) await TestRenderer.act(() => (entry.props.onPress as () => void)())
  }
  return tree!
}

function captureGoalCardRendering(card: TestNode) {
  const structure = (node: TestNode | string | number): unknown[] => {
    if (typeof node !== 'object') return [node]
    if (typeof node.type !== 'string') return node.children.flatMap(structure)
    return [{
      type: node.type,
      props: Object.fromEntries(Object.entries(node.props).filter(([key, value]) =>
        key !== 'children' && key !== 'style' && typeof value !== 'function')),
      children: node.children.flatMap(structure),
    }]
  }
  const styles = card.findAll((node) => typeof node.type === 'string').map((node) => {
    const rawStyle = node.props.style
    if (!rawStyle) return undefined
    const resolve = (pressed: boolean) => StyleSheet.flatten(typeof rawStyle === 'function'
      ? (rawStyle as (state: { pressed: boolean }) => ViewStyle)({ pressed })
      : rawStyle)
    return { resting: resolve(false), pressed: resolve(true) }
  })
  return { structure: structure(card)[0], styles }
}

function findProgressHabitHost(host: HabitRowHost): HabitRowHost | undefined {
  if ('testID' in host.props && host.props.testID === 'progress-top-habit') return host
  return (host.children ?? []).filter((child): child is HabitRowHost => typeof child !== 'string').map(findProgressHabitHost).find(Boolean)
}

function findPill(root: TestNode, label: string): TestNode {
  return pillButtons(root).find((button) => button.props.accessibilityLabel === label || button.findAll((node) => node.type === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === label).length > 0)!
}

function pillButtons(root: TestNode): TestNode[] {
  return root.findAll((node) => node.type === 'Pressable'
    && typeof node.props.testID === 'string'
    && node.props.testID.startsWith('button-'))
}

function isAccessibilityHidden(node: TestNode): boolean {
  for (let ancestor: TestNode | null = node; ancestor; ancestor = ancestor.parent) {
    if (ancestor.props.importantForAccessibility === 'no-hide-descendants') return true
    const style = ancestor.props.style as ViewStyle | undefined
    if (style && StyleSheet.flatten(style).display === 'none') return true
  }
  return false
}

function findGoalCard(root: TestNode, title: string): TestNode {
  return root.findAll((node) => node.type === 'Pressable'
    && String(node.props.accessibilityLabel).includes(`\"title\":\"${title}\"`))[0]!
}

function goalSurface(card: TestNode): ViewStyle & { transition?: string } {
  const layers = card.findAll((node) => typeof node.type === 'string' && node.props['data-slot'] === 'press-scale')
  expect(layers, 'one press scale layer paints the card inside its press target').toHaveLength(1)
  return StyleSheet.flatten(layers[0]!.props.style as ViewStyle)
}

function findGoalsSection(root: TestNode) {
  return root.findAll((node) =>
    typeof node.props.onRegisterGoal === 'function',
  )[0]!
}

function setGoalCardFocusTarget(root: TestNode, goalId: string) {
  const goalsSection = findGoalsSection(root)
  const card = { destination: `goal card ${goalId}` }
  const registerGoal = goalsSection.props.onRegisterGoal as (id: string, instance: unknown) => void
  registerGoal(goalId, card)
  return card
}

function findProgressHeadingFocusTarget(root: TestNode) {
  const heading = root.findAll((node) => typeof node.props.focusRef === 'object')[0]
  const target = (heading?.props.focusRef as { current?: unknown } | undefined)?.current
  if (!target) throw new Error('Progress heading focus target missing')
  return target
}

function findGoalEmptyWell(line: TestNode): TestNode {
  let ancestor = line.parent!
  while (ancestor.type !== 'View') ancestor = ancestor.parent!
  return ancestor
}

async function selectGoalFilter(tree: TestTree, view: string) {
  const entry = tree.root.findAll((node) => node.type === 'Pressable' && String(node.props.accessibilityLabel).startsWith('progressScreen.goals.filter:'))[0]!
  await TestRenderer.act(() => { (entry.props.onPress as () => void)() })
  const option = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox'
    && node.findAll((child) => child.type === 'Text' && child.props.children === `progressScreen.goals.${view}`).length > 0)[0]!
  await TestRenderer.act(async () => { (option.props.onPress as () => void)(); await Promise.resolve() })
}

describe('mobile ProgressContent', () => {

  it('offers Share progress from the populated period window', async () => {
    const tree = await renderProgress()
    expect(tree.root.findAll((node) => node.type === PillButton && (node.props.label ?? node.props.children) === 'shareCard.entry')).toHaveLength(1)
  })

  afterEach(() => { vi.useRealTimers() })
  beforeEach(() => {
    accessibilityMocks.focusEffects.length = 0
    useChatStore.setState({ draft: '', contextualSuggestion: null })
    useUIStore.getState().setAstraConversationOpen(false)
    mocks.useRealRepair = false
    theme.mode = 'dark'
    mocks.dragActive = false
    mocks.account.profile.timeZone = 'America/Sao_Paulo'
    vi.clearAllMocks()
    for (const query of [mocks.account, mocks.goals, mocks.gamification]) {
      query.isLoading = false
      query.isError = false
    }
    mocks.gamification.error = {
      status: 500,
      data: { error: 'Server error', errorCode: 'INTERNAL_SERVER_ERROR' },
    }
    Object.assign(mocks.account.profile, { currentStreak: 4, longestStreak: 9, totalXp: 150 })
    Object.assign(mocks.gamification.profile, { currentStreak: 4, longestStreak: 9, totalXp: 150, achievementsEarned: 0 })
    mocks.account.profile.canViewGamification = true
    mocks.account.profile.hasProAccess = true
    mocks.goals.data.allGoals = []
    mocks.gamification.profile.achievements = []
    mocks.freeze.isFrozenToday = false
    Object.assign(mocks.freeze.streakInfo, {
      currentStreak: 4,
      recentFreezeDates: [],
      firstEligibleDate: undefined,
      lastActiveDate: null,
      isRepairAvailable: false,
      repairDate: null,
      repairableGapDates: undefined,
      lastFreezeCoveredDate: null,
      freezeBankRemaining: null,
      streakFreezesAccumulated: 2,
      maxStreakFreezesAccumulated: 3,
      daysUntilNextFreeze: 3,
    })
    delete (mocks.freeze.streakInfo as typeof mocks.freeze.streakInfo & { lastFreezeCoveredOrigin?: string | null }).lastFreezeCoveredOrigin
    mocks.freeze.streakQuery.isError = false
    mocks.freeze.streakQuery.data = null
    mocks.freeze.freezesAvailable = 2
    mocks.freeze.streakFreezesAccumulated = 2
    mocks.freeze.maxStreakFreezesAccumulated = 3
    mocks.freeze.daysUntilNextFreeze = 3
    mocks.repair.isError = false
    mocks.repair.error = null
    mocks.reorder.isPending = false
    mocks.reorder.isError = false
    mocks.streakSnapshotZones = null
    mocks.retrospective.isLoading = false
    mocks.retrospective.isError = false
    mocks.retrospective.error = null
    mocks.retrospective.data.metrics.weeklyConsistency = [10, 20, 30, 80, 50, 60, 70]
    mocks.retrospective.data.metrics.topHabits = [{ name: 'Read', emoji: null as string | null, completionRate: 90, completedCount: 9, scheduledCount: 10, isOneTime: false, habitId: undefined }]
  })

  it('renders a weekly two-occurrence gap without an action after the streak restarts today', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 1
    mocks.freeze.streakInfo.longestStreak = 4
    mocks.freeze.streakInfo.lastActiveDate = '2026-09-10'
    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.gapUnavailable')
    expect(pillButtons(tree.root).filter((button) => button.findAll((node) => typeof node.props.children === 'string' && node.props.children.startsWith('progressScreen.streak.repairFlow.repair')).length > 0)).toHaveLength(0)
    expect(mocks.repair.mutate).not.toHaveBeenCalled()
  })

  it('shows the date and remaining bank after a freeze spend', async () => {
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-15'
    mocks.freeze.streakInfo.freezeBankRemaining = 2

    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.covered:{"date":"Tuesday, Sep 15","count":2}')
  })

  it('makes no automatic claim when a manual repair returns the same lastFreezeCoveredDate', async () => {
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-09'
    mocks.freeze.streakInfo.freezeBankRemaining = 1
    mocks.freeze.streakInfo.isRepairAvailable = false
    Object.assign(mocks.freeze.streakInfo, { lastFreezeCoveredOrigin: 'manual' })

    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.covered:{"date":"Wednesday, Sep 9","count":1}')
    expect(text.some((entry) => String(entry).includes('automaticCovered'))).toBe(false)
  })

  it.each([null, 'unknown'])('keeps %s freeze origin source-neutral', async (origin) => {
    Object.assign(mocks.freeze.streakInfo, {
      lastFreezeCoveredDate: '2026-09-09',
      freezeBankRemaining: 1,
      lastFreezeCoveredOrigin: origin,
    })

    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.covered:{"date":"Wednesday, Sep 9","count":1}')
    expect(text.some((entry) => String(entry).includes('automaticCovered'))).toBe(false)
  })

  it('states coverage without claiming who spent the freeze, in both locales', () => {
    for (const locale of [i18n.getResourceBundle('en', 'translation'), i18n.getResourceBundle('pt-BR', 'translation')]) {
      const covered = locale.progressScreen.streak.covered
      expect(covered).toBeTypeOf('string')
      expect(covered).not.toMatch(/automatic|automátic|automatica|automaticamente/i)
    }
  })

  it('shows the no-freeze gap without an action or blame', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-09-09']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 0
    mocks.freeze.freezesAvailable = 0
    mocks.freeze.streakFreezesAccumulated = 0

    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.gapBody:{"count":1}')
    expect(text).toContain('progressScreen.streak.repairEmpty')
    expect(pillButtons(tree.root).filter((button) => button.findAll((node) => node.props.children === 'progressScreen.streak.repairFlow.repair').length > 0)).toHaveLength(0)
  })

  it('shows a partly funded gap without offering an unaffordable repair', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-09-07', '2026-09-08', '2026-09-09']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 2
    mocks.freeze.freezesAvailable = 2
    mocks.freeze.streakFreezesAccumulated = 2

    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.gapBody:{"count":3}')
    expect(text).toContain('progressScreen.streak.repairPartial:{"needed":3,"banked":2}')
    expect(pillButtons(tree.root).filter((button) => button.findAll((node) => node.props.children === 'progressScreen.streak.repairFlow.repair').length > 0)).toHaveLength(0)
  })

  it.each([
    { locale: 'en', banked: 1, expected: 'The gap is still open. It needs 3 freezes, but only 1 is banked. This repair offer ends today.' },
    { locale: 'en', banked: 2, expected: 'The gap is still open. It needs 3 freezes, but only 2 are banked. This repair offer ends today.' },
    { locale: 'pt-BR', banked: 1, expected: 'A lacuna continua em aberto. Ela precisa de 3 congelamentos, mas só há 1 guardado. Esta oferta de reparo termina hoje.' },
    { locale: 'pt-BR', banked: 2, expected: 'A lacuna continua em aberto. Ela precisa de 3 congelamentos, mas só há 2 guardados. Esta oferta de reparo termina hoje.' },
  ])('renders partly funded repair copy through mobile i18n in $locale with $banked banked', async ({ locale, banked, expected }) => {
    await i18n.changeLanguage(locale)
    try {
      expect(i18n.t('progressScreen.streak.repairPartial', { needed: 3, banked })).toBe(expected)
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it.each([
    { locale: 'en', expected: 'The gap is still open, but no freeze is banked to cover it. This repair offer ends today.' },
    { locale: 'pt-BR', expected: 'A lacuna continua em aberto, mas não há congelamento guardado para cobri-la. Esta oferta de reparo termina hoje.' },
  ])('renders empty-bank repair copy through mobile i18n in $locale', async ({ locale, expected }) => {
    await i18n.changeLanguage(locale)
    try {
      expect(i18n.t('progressScreen.streak.repairEmpty')).toBe(expected)
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('shows an unrepairable capped gap without promising another freeze', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 3
    mocks.freeze.freezesAvailable = 3
    mocks.freeze.streakFreezesAccumulated = 3
    mocks.freeze.maxStreakFreezesAccumulated = 3

    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.repairCapped:{"needed":4,"banked":3}')
    expect(text).not.toContain('progressScreen.streak.repairPartial:{"needed":4,"banked":3}')
    expect(pillButtons(tree.root).filter((button) => button.findAll((node) => node.props.children === 'progressScreen.streak.repairFlow.repair').length > 0)).toHaveLength(0)
  })

  it('shows the neutral bank limit and no next-freeze row', async () => {
    mocks.freeze.streakInfo.streakFreezesAccumulated = 3
    mocks.freeze.streakFreezesAccumulated = 3

    const tree = await renderProgress(undefined, 'streak')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)

    expect(text).toContain('progressScreen.streak.bankFull:{"count":3}')
    expect(text).not.toContain('progressScreen.streak.next')
    const sheet = tree.root.findAll((node) => node.type === 'Sheet')[0]!
    expect(sheet.findAll((node) => node.props.testID === 'capacity-notice-action')).toHaveLength(0)
    expect(sheet.findAll((node) => node.type === ListRow && node.props.href === '/upgrade')).toHaveLength(0)
  })

  it.each([
    [429, 'progressScreen.streak.repairRateLimited'],
    [500, 'progressScreen.streak.repairError'],
  ])('names repair failure status %i honestly', async (status, message) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'
    mocks.repair.isError = true
    mocks.repair.error = { status }

    const tree = await renderProgress(undefined, 'streak')
    const alerts = tree.root.findAll((node) => node.props.accessibilityRole === 'alert')

    expect(alerts.length).toBeGreaterThan(0)
    expect(alerts.some((node) => node.props.children === message)).toBe(true)
  })

  it('keeps the streak on the screen when a later read fails and the saved data stays', async () => {
    mocks.freeze.streakQuery.isError = true
    mocks.freeze.streakQuery.data = mocks.freeze.streakInfo

    const tree = await renderProgress(undefined, 'streak')

    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'header').length).toBeGreaterThan(0)
    expect(tree.root.findAll((node) => node.props.children === 'progressScreen.retry')).toHaveLength(0)
  })

  it.each(['dark', 'light'] as const)('keeps the gap repair error legible on its well in %s', async (mode) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    theme.mode = mode
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'
    mocks.repair.isError = true
    mocks.repair.error = { status: 500 }

    const tree = await renderProgress(undefined, 'streak')
    const alert = tree.root.findAll((node) => node.type === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.accessibilityRole === 'alert')[0]!
    const foreground = StyleSheet.flatten(alert.props.style as TextStyle).color as string
    const tokens = createTokensV2('purple', mode)

    expect(contrastOnSurface(foreground, [tokens.bg, tokens.bgWell])).toBeGreaterThanOrEqual(4.5)
  })

  it('does not render a failure after a repair conflict triggers read-back', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.lastActiveDate = '2026-09-07'
    mocks.repair.isError = true
    mocks.repair.error = { status: 409 }

    const tree = await renderProgress(undefined, 'streak')

    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0)
  })

  it('invites a person who already has habits with no log in the period to log one', async () => {
    const retrospectiveData = mocks.retrospective.data
    mocks.retrospective.data = {
      ...retrospectiveData,
      metrics: { ...retrospectiveData.metrics, completionRate: 0, totalCompletions: 0, activeDays: 0 },
    }
    mocks.retrospective.isError = false
    mocks.retrospective.error = null

    try {
      const tree = await renderProgress()
      const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)
      expect(text).toContain('progressScreen.window.quiet')
      expect(findPill(tree.root, 'progressScreen.window.quietAction').props.testID).toBe('button-primary-sm')
      expect(text).not.toContain('progressScreen.window.emptyAction')
      expect(text).toEqual(expect.arrayContaining(['progressScreen.sections.streak', 'progressScreen.sections.goals', 'progressScreen.sections.achievements']))
      const figures = tree.root.findAll((node) => node.type === 'StatTile').map((node) => node.props.value)
      expect(figures).not.toContain('0%')
    } finally {
      mocks.retrospective.data = retrospectiveData
    }
  })

  it('keeps the freeze legend inside one sheet', async () => {
    const tree = await renderProgress(undefined, 'streak')
    const sheets = tree.root.findAll((node) => node.type === 'Sheet')
    expect(sheets).toHaveLength(1)
    for (const state of ['active', 'frozen', 'missed']) {
      expect(sheets[0]!.findAll((node) => node.type === 'Text' && node.props.children === `progressScreen.streak.${state}`)).toHaveLength(1)
    }
    expect(tree.root.findAll((node) => node.type === PillButton && node.props.label === 'progressScreen.streak.legend')).toHaveLength(0)
  })


  const textsOf = (tree: TestTree) => tree.root.findAll((node) => node.type === 'Text' && typeof node.props.children === 'string').map((node) => node.props.children as string)
  const pressableByLabel = (tree: TestTree, label: string) => tree.root.findAll((node) => node.type === 'Pressable' && String(node.props.accessibilityLabel).startsWith(label))[0]

  it('draws the sun figures and opens the streak, the goals and the achievements from their rows', async () => {
    const tree = await renderProgress()
    expect(textsOf(tree)).toEqual(expect.arrayContaining(['progressScreen.window.completionRate', 'progressScreen.sections.streak', 'progressScreen.sections.goals', 'progressScreen.sections.achievements']))
    for (const name of ['streak', 'goals', 'achievements']) {
      await TestRenderer.act(() => { (pressableByLabel(tree, `progressScreen.sections.${name}`)!.props.onPress as () => void)() })
      expect(mocks.router.push).toHaveBeenLastCalledWith(expect.stringContaining(`/progress/${name}`))
    }
  })

  it('holds the habits to avoid of any account in a list inside the list of the page, and opens each one', async () => {
    for (let index = 0; index < 60; index += 1) habitsById.set(`avoid-${index}`, { id: `avoid-${index}`, title: `Avoid ${index}`, isBadHabit: true, cleanDays: index })
    try {
      const tree = await renderProgress()
      const rows = tree.root.findAll((node) => node.type === 'FlatList' && node.props.testID === 'progress-avoid-rows')
      expect(rows).toHaveLength(1)
      expect(rows[0]!.props.data).toHaveLength(60)
      const page = tree.root.findAll((node) => node.type === 'FlatList' && node.props.scrollEnabled !== false)
      expect(page).toHaveLength(1)
      expect(page[0]!.findAll((node) => node === rows[0])).toHaveLength(1)
      await TestRenderer.act(() => { (pressableByLabel(tree, 'Avoid 7,')!.props.onPress as () => void)() })
      expect(mocks.router.push).toHaveBeenLastCalledWith('/habits/avoid-7')
    } finally {
      habitsById.clear()
    }
  })

  it('keeps the Pro window locked with its upgrade action when the window answers PAY_GATE', async () => {
    mocks.account.profile.hasProAccess = false
    mocks.retrospective.isError = true
    mocks.retrospective.error = { status: 403, data: { errorCode: 'PAY_GATE' } }
    const tree = await renderProgress()
    expect(textsOf(tree)).toContain('progressScreen.window.lockedBody')
    expect(textsOf(tree)).toEqual(expect.arrayContaining(['progressScreen.sections.streak', 'progressScreen.sections.goals', 'progressScreen.sections.achievements']))
    await TestRenderer.act(() => { (pressableByLabel(tree, 'progressScreen.sections.goals')!.props.onPress as () => void)() })
    expect(mocks.router.push).toHaveBeenLastCalledWith(expect.stringContaining('/progress/goals'))
    await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.window.lockedAction').props.onPress as () => void)() })
    expect(mocks.router.push).toHaveBeenLastCalledWith(expect.stringContaining('/upgrade'))
  })

  it('shows a failed window as an error with a retry that reads the window again', async () => {
    mocks.account.profile.hasProAccess = false
    const saved = mocks.retrospective.data
    ;(mocks.retrospective as { data?: unknown }).data = undefined
    mocks.retrospective.isError = true
    mocks.retrospective.error = { status: 500, data: { errorCode: 'INTERNAL_SERVER_ERROR' } }
    try {
      const tree = await renderProgress()
      expect(textsOf(tree)).not.toContain('progressScreen.window.lockedBody')
      expect(textsOf(tree)).toEqual(expect.arrayContaining(['progressScreen.sections.streak', 'progressScreen.sections.goals', 'progressScreen.sections.achievements']))
      await TestRenderer.act(() => { (pressableByLabel(tree, 'progressScreen.sections.achievements')!.props.onPress as () => void)() })
      expect(mocks.router.push).toHaveBeenLastCalledWith(expect.stringContaining('/progress/achievements'))
      await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.retry').props.onPress as () => void)() })
      expect(mocks.retrospective.refetch).toHaveBeenCalledTimes(1)
    } finally {
      mocks.retrospective.data = saved
    }
  })

  it('offers the first goal from the empty goals page without opening the conversation', async () => {
    mocks.goals.data.allGoals = []
    const tree = await renderProgress(undefined, 'goals')
    const action = findPill(tree.root, 'progressScreen.goals.createAction')
    expect(action).toBeDefined()
    await TestRenderer.act(() => { (action.props.onPress as () => void)() })
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })

  it('lists each goal as a line that opens its own page', async () => {
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-a', title: 'Run 100 km' }), createMockGoal({ id: 'goal-b', title: 'Read 12 books' })]
    const tree = await renderProgress(undefined, 'goals')
    const cards = tree.root.findAll((node) => node.type === 'Pressable' && typeof node.props.testID === 'string' && node.props.testID.startsWith('goal-card-'))
    expect(cards.map((card) => card.props.testID)).toEqual(['goal-card-goal-a', 'goal-card-goal-b'])
    await TestRenderer.act(() => { (cards[1]!.props.onPress as () => void)() })
    expect(mocks.router.push).toHaveBeenLastCalledWith(expect.stringContaining('/progress/goals/goal-b'))
  })

  it('says when a goal is due, in the UTC day, for an account with no time zone', async () => {
    Object.assign(mocks.account.profile, { timeZone: null })
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-a', title: 'Run 100 km', deadline: new Date().toISOString().slice(0, 10) })]
    const tree = await renderProgress(undefined, 'goals')
    const text = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)
    expect(text.join(' ')).toContain('progressScreen.goals.dueToday')
  })

  it('names the longest streak, the freezes, the protected days and the legend on the streak page', async () => {
    const tree = await renderProgress(undefined, 'streak', false)
    expect(textsOf(tree)).toEqual(expect.arrayContaining(['progressScreen.streak.longest', 'progressScreen.streak.freezes', 'progressScreen.streak.used', 'progressScreen.streak.protectedDays', 'progressScreen.streak.legendTitle']))
  })

  it('draws the level, its XP line and the earned medals on the achievements page', async () => {
    mocks.gamification.profile.achievements = [createMockAchievement({ id: 'first_orbit' })]
    const tree = await renderProgress(undefined, 'achievements')
    const bar = tree.root.findAll((node) => node.props.accessibilityRole === 'progressbar')[0]
    expect(bar?.props.accessibilityLabel).toBe('progressScreen.achievements.xpProgress')
  })

  it('switches to the Today tab from the achievements page of a person with no medal', async () => {
    mocks.gamification.profile.achievements = [createMockAchievement({ id: 'first_orbit', isEarned: false })]
    const tree = await renderProgress(undefined, 'achievements')
    await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.achievements.emptyAction').props.onPress as () => void)() })
    expect(mocks.router.navigate).toHaveBeenCalledExactlyOnceWith('/(tabs)')
    expect(mocks.router.push).not.toHaveBeenCalled()
  })

  it('switches to the Today tab from the Progress page of a person with no habits', async () => {
    mocks.retrospective.isError = true
    mocks.retrospective.error = { data: { errorCode: 'NO_HABITS_FOR_PERIOD' } }
    const retrospectiveData = mocks.retrospective.data
    mocks.retrospective.data = null as unknown as typeof mocks.retrospective.data
    try {
      const tree = await renderProgress()
      await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.window.emptyAction').props.onPress as () => void)() })
      expect(mocks.router.navigate).toHaveBeenCalledExactlyOnceWith('/(tabs)')
      expect(mocks.router.push).not.toHaveBeenCalled()
    } finally {
      mocks.retrospective.data = retrospectiveData
    }
  })

  it('holds the page as one skeleton, named for a screen reader, while the window loads', async () => {
    mocks.retrospective.isLoading = true
    const tree = await renderProgress()
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'progressScreen.loading').length).toBeGreaterThan(0)
    expect(textsOf(tree)).not.toContain('progressScreen.sections.streak')
  })

  const goalCards = (tree: TestTree) => tree.root.findAll((node) => node.type === 'Pressable' && typeof node.props.testID === 'string' && node.props.testID.startsWith('goal-card-'))
  const cardIds = (tree: TestTree) => goalCards(tree).map((card) => String(card.props.testID).replace('goal-card-', ''))
  const mixedGoals = () => [
    createMockGoal({ id: 'goal-a', title: 'Run', status: 'Active', position: 0 }),
    createMockGoal({ id: 'goal-b', title: 'Read', status: 'Active', position: 1 }),
    createMockGoal({ id: 'goal-c', title: 'Swim', status: 'Active', position: 2 }),
    createMockGoal({ id: 'goal-d', title: 'Cook', status: 'Completed', progressPercentage: 100, position: 3 }),
    createMockGoal({ id: 'goal-e', title: 'Paint', status: 'Abandoned', position: 4 }),
  ]
  const chooseView = async (tree: TestTree, view: string) => {
    const answer = findAnswers(tree.root as never).find((node) => answerLabel(node) === `progressScreen.goals.${view}`)!
    await TestRenderer.act(async () => { (answer.props.onPress as () => void)(); await Promise.resolve() })
  }
  const move = (card: TestNode, actionName: string) => TestRenderer.act(() => { (card.props.onAccessibilityAction as (event: unknown) => void)({ nativeEvent: { actionName } }) })

  it('moves a goal down and up from the move actions of a screen reader', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    const tree = await renderProgress(undefined, 'goals')
    expect(cardIds(tree)).toEqual(['goal-a', 'goal-b', 'goal-c'])
    const [first] = goalCards(tree)
    expect((first!.props.accessibilityActions as { name: string }[]).map((action) => action.name)).toEqual(['decrement', 'increment'])
    await move(first!, 'increment')
    expect(mocks.reorder.mutate).toHaveBeenCalledTimes(1)
    const positions = mocks.reorder.mutate.mock.calls[0]![0] as { id: string; position: number }[]
    expect([...positions].sort((left, right) => left.position - right.position).map((item) => item.id).slice(0, 3)).toEqual(['goal-b', 'goal-a', 'goal-c'])
  })

  it('says that a goal is at the first place, and writes nothing, when it cannot move up', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    const tree = await renderProgress(undefined, 'goals')
    await move(goalCards(tree)[0]!, 'decrement')
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    expect(accessibilityMocks.announceForAccessibility).toHaveBeenCalledWith(expect.stringContaining('progressScreen.goals.reorderBoundary'))
  })

  it('writes the order of a drag, and nothing when the goal drops where it was', async () => {
    const goals = mixedGoals()
    mocks.goals.data.allGoals = goals
    const tree = await renderProgress(undefined, 'goals')
    const list = tree.root.findAll((node) => node.type === 'DraggableFlatList')[0]!
    const onDragEnd = list.props.onDragEnd as (event: { data: unknown[]; from: number; to: number }) => void
    await TestRenderer.act(() => { onDragEnd({ data: goals.slice(0, 3), from: 1, to: 1 }) })
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    await TestRenderer.act(() => { onDragEnd({ data: [goals[1], goals[0], goals[2]], from: 0, to: 1 }) })
    const positions = mocks.reorder.mutate.mock.calls[0]![0] as { id: string; position: number }[]
    expect(positions.slice(0, 3)).toEqual([{ id: 'goal-b', position: 0 }, { id: 'goal-a', position: 1 }, { id: 'goal-c', position: 2 }])
  })

  it('lists the active goals first and filters the same list through the three other views', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    const tree = await renderProgress(undefined, 'goals')
    for (const [view, ids] of [['completed', ['goal-d']], ['abandoned', ['goal-e']], ['all', ['goal-a', 'goal-b', 'goal-c', 'goal-d', 'goal-e']], ['active', ['goal-a', 'goal-b', 'goal-c']]] as const) {
      await chooseView(tree, view)
      expect(cardIds(tree)).toEqual(ids)
    }
  })

  it('puts Orbit at the progress of the first goal that the filter shows', async () => {
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-d', status: 'Completed', progressPercentage: 100 }), createMockGoal({ id: 'goal-a', status: 'Active', progressPercentage: 10 })]
    const tree = await renderProgress(undefined, 'goals')
    const place = () => (tree.root.findAll((node) => (node.props.scene as { act?: string } | undefined)?.act === 'perch')[0]!.props.scene as { options: { x: number } }).options.x
    await chooseView(tree, 'active')
    expect(place()).toBeCloseTo(0.1)
    await chooseView(tree, 'completed')
    expect(place()).toBe(1)
  })

  it('keeps a reached goal and an abandoned goal out of the manual order', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    const tree = await renderProgress(undefined, 'goals')
    await chooseView(tree, 'completed')
    expect(goalCards(tree)[0]!.props.accessibilityActions).toBeUndefined()
    await chooseView(tree, 'abandoned')
    expect(goalCards(tree)[0]!.props.accessibilityActions).toBeUndefined()
    expect(tree.root.findAll((node) => typeof node.props.testID === 'string' && node.props.testID === 'goal-lane-goal-e')).toHaveLength(0)
  })

  it('says that a view is empty and brings back every goal from its clear action', async () => {
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-a', title: 'Run', status: 'Active' })]
    const tree = await renderProgress(undefined, 'goals')
    await chooseView(tree, 'completed')
    expect(textsOf(tree)).toContain('progressScreen.goals.filterEmpty')
    expect(cardIds(tree)).toEqual([])
    await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.goals.clearFilter').props.onPress as () => void)() })
    expect(cardIds(tree)).toEqual(['goal-a'])
  })

  it('gives the screen reader focus back to the goal that was open when the list returns', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    const tree = await renderProgress(undefined, 'goals')
    const card = setGoalCardFocusTarget(tree.root, 'goal-b')
    await TestRenderer.act(() => { (goalCards(tree)[1]!.props.onPress as () => void)() })
    expect(mocks.router.push).toHaveBeenLastCalledWith(expect.stringContaining('/progress/goals/goal-b'))
    await TestRenderer.act(() => { accessibilityMocks.focusEffects.at(-1)!() })
    expect(accessibilityMocks.sendAccessibilityEvent).toHaveBeenCalledWith(card, 'focus')
  })

  it('shows a failed goal read with no saved goals as an error with a retry, not as an empty list', async () => {
    const saved = mocks.goals.data
    ;(mocks.goals as { data?: unknown }).data = undefined
    mocks.goals.isError = true
    try {
      const tree = await renderProgress(undefined, 'goals')
      expect(textsOf(tree)).not.toContain('progressScreen.goals.empty')
      await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.retry').props.onPress as () => void)() })
      expect(mocks.goals.refetch).toHaveBeenCalledTimes(1)
      const scene = tree.root.findAll((node) => typeof node.props.scene === 'object')[0]!.props.scene as { act: string; options: { state?: string } }
      expect(scene).toMatchObject({ act: 'chain', options: { state: 'cut' } })
    } finally {
      mocks.goals.data = saved
    }
  })

  it('keeps the saved goals on the page when a later read of them fails', async () => {
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-a', title: 'Run 100 km' })]
    mocks.goals.isError = true
    const tree = await renderProgress(undefined, 'goals')
    expect(textsOf(tree)).not.toContain('progressSun.goalsErrorTitle')
    expect(goalCards(tree)).toHaveLength(1)
  })

  it('holds the goals page as one skeleton while the goals load', async () => {
    mocks.goals.isLoading = true
    const tree = await renderProgress(undefined, 'goals')
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'progressScreen.loading').length).toBeGreaterThan(0)
    expect(cardIds(tree)).toEqual([])
  })

  it('scrolls the overview to the top on root reselect', async () => {
    const scrollTo = vi.fn()
    __setScrollToImpl(scrollTo)
    let tree!: TestTree
    await TestRenderer.act(() => { tree = TestRenderer.create(<RootScrollProvider><ProgressScreen /><DestinationTabBar pathname="/progress" /></RootScrollProvider>) })
    const activeTab = tree.root.findAll((node: TestNode) => node.type === 'Pressable' && node.props.accessibilityRole === 'tab' && (node.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true)[0]!
    await TestRenderer.act(() => { (activeTab.props.onPress as () => void)() })
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 0, animated: false })
    await TestRenderer.act(() => tree.update(<></>))
    __setScrollToImpl(() => {})
  })

  it.each(['Ler os livros que escolhi para aprender uma nova habilidade', 'AprenderUmaNovaHabilidade'.repeat(5)])('keeps a long goal title whole in the name of its line and one tap from its page: %s', async (title) => {
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-long', title })]
    const tree = await renderProgress(undefined, 'goals')
    const card = goalCards(tree)[0]!
    expect(card.props.accessibilityLabel).toContain(title)
    expect(card.findAll((node) => node.type === 'Text' && node.props.children === title)).not.toHaveLength(0)
    await TestRenderer.act(() => { (card.props.onPress as () => void)() })
    expect(mocks.router.push).toHaveBeenLastCalledWith(expect.stringContaining('/progress/goals/goal-long'))
  })

  it('draws fourteen account days on the streak page and names the frozen day', async () => {
    mocks.freeze.isFrozenToday = true
    mocks.freeze.streakInfo.isFrozenToday = true
    const tree = await renderProgress(undefined, 'streak', false)
    const days = tree.root.findAll((node) => node.type === 'View' && node.props.accessibilityRole === 'image' && /,/.test(String(node.props.accessibilityLabel)))
    expect(days).toHaveLength(14)
    expect(String(days.at(-1)!.props.accessibilityLabel)).toContain('progressScreen.streak.frozen')
  })

  it('names the frozen day, the bank and the covered day in the freeze detail', async () => {
    mocks.freeze.isFrozenToday = true
    mocks.freeze.streakInfo.isFrozenToday = true
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-15'
    mocks.freeze.streakInfo.freezeBankRemaining = 2
    const tree = await renderProgress(undefined, 'streak')
    expect(textsOf(tree)).toEqual(expect.arrayContaining(['progressScreen.streak.frozenToday', 'progressScreen.streak.covered:{"date":"Tuesday, Sep 15","count":2}']))
    expect(textsOf(tree).some((text) => text.startsWith('progressScreen.streak.freezeSummary'))).toBe(true)
  })

  it('names the streak tier, and opens the repair again after "Not now"', async () => {
    Object.assign(mocks.freeze.streakInfo, { isRepairAvailable: true, repairDate: '2026-09-09', repairableGapDates: ['2026-09-09'], freezesAvailableToUse: 1 })
    mocks.freeze.freezesAvailable = 1
    const tree = await renderProgress(undefined, 'streak', false)
    const press = (label: string) => TestRenderer.act(() => { (findPill(tree.root, label).props.onPress as () => void)() })
    await press('progressScreen.streak.repairFlow.notNow')
    expect(textsOf(tree)).toContain('progressScreen.streak.tier')
    await press('progressScreen.streak.repairFlow.repair')
    expect(textsOf(tree).some((text) => text.startsWith('progressScreen.streak.repairFlow.question'))).toBe(true)
  })

  it('opens the full page of a streak that starts again today', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    Object.assign(mocks.freeze.streakInfo, { currentStreak: 1, longestStreak: 4, lastActiveDate: '2026-09-10' })
    const tree = await renderProgress(undefined, 'streak', false)
    const titled = () => textsOf(tree).join(' ').includes('progressSun.newTitle')
    expect(titled()).toBe(true)
    await TestRenderer.act(() => { (findPill(tree.root, 'progressSun.seeStreak').props.onPress as () => void)() })
    expect(titled()).toBe(false)
    expect(textsOf(tree).some((text) => text.startsWith('progressScreen.streak.currentLabel'))).toBe(true)
  })

  it('shows the error of the streak with its retry when the first read of it fails', async () => {
    const saved = mocks.freeze.streakInfo
    Object.assign(mocks.freeze, { streakInfo: null })
    Object.assign(mocks.freeze.streakQuery, { isError: true, data: null })
    try {
      const tree = await renderProgress(undefined, 'streak', false)
      expect(textsOf(tree)).toEqual(expect.arrayContaining(['progressSun.errorTitle', 'progressScreen.retry']))
    } finally { Object.assign(mocks.freeze, { streakInfo: saved }) }
  })

  it('forgets a failed repair after "Not now"', async () => {
    Object.assign(mocks.freeze.streakInfo, { isRepairAvailable: true, repairDate: '2026-09-09', repairableGapDates: ['2026-09-09'], freezesAvailableToUse: 1 })
    mocks.freeze.freezesAvailable = 1
    const reset = vi.fn()
    Object.assign(mocks.repair, { isError: true, error: { status: 500 }, reset })
    const tree = await renderProgress(undefined, 'streak', false)
    await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.streak.repairFlow.notNow').props.onPress as () => void)() })
    Object.assign(mocks.repair, { isError: false, error: null })
    expect(reset).toHaveBeenCalledOnce()
  })

  it('writes on a medal what it was for, and counts only the medals of the page', async () => {
    mocks.gamification.profile.achievements = [createMockAchievement({ id: 'first_orbit', isEarned: true }), createMockAchievement({ id: 'early_bird', isEarned: false })]
    Object.assign(mocks.gamification.profile, { achievementsEarned: 7, achievementsTotal: 40 })
    const tree = await renderProgress(undefined, 'achievements')
    expect(textsOf(tree)).toContain('gamification.achievements.first_orbit.description')
    expect(textsOf(tree).join(' ')).not.toMatch(/7|40/)
    const open = tree.root.findAll((node) => String(node.props.accessibilityLabel).includes('achievements.unearnedState'))[0]
    expect(open?.props.accessibilityLabel).toContain('gamification.achievements.early_bird.description')
  })

  it('opens the repair question with Orbit thawing, and says that it is back after the repair', async () => {
    Object.assign(mocks.freeze.streakInfo, { isRepairAvailable: true, repairDate: '2026-09-09', repairableGapDates: ['2026-09-09'], freezesAvailableToUse: 1 })
    mocks.freeze.freezesAvailable = 1
    mocks.repair.mutate.mockImplementation((_dates: string[], options: { onSuccess: (info: { currentStreak: number }) => void }) => options.onSuccess({ currentStreak: 5 }))
    const tree = await renderProgress(undefined, 'streak', false)
    const scenes = () => tree.root.findAll((node) => typeof node.props.scene === 'object').map((node) => node.props.scene as { act: string; options: Record<string, unknown> })
    expect(scenes()[0]).toMatchObject({ act: 'frost', options: { thaw: true } })
    await TestRenderer.act(() => { (findPill(tree.root, 'progressScreen.streak.repairFlow.repair').props.onPress as () => void)() })
    expect(textsOf(tree)).toContain('progressSun.backTitle')
    expect(scenes()[0]).toMatchObject({ act: 'frost', options: { thaw: true } })
  })
})
