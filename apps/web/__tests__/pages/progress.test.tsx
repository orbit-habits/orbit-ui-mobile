import { progressStreakNow, progressStreakStates } from '@orbit/shared/__tests__/progress-streak-fixtures'
import { deriveStreakFreezeState } from '@orbit/shared/utils/gamification-selectors'
import { personalText } from '@/__tests__/support/personal-text'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { act, fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { createRef, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { habitKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { createApiClientError } from '@orbit/shared'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { contrastOnSurface, controlContrast } from '@orbit/shared/__tests__/contrast'
import { createMockAchievement, createMockGoal } from '@orbit/shared/__tests__/factories'
import { retrospectiveResponseSchema } from '@orbit/shared/types/gamification'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createTranslator, type NamespaceKeys, type NestedKeyOf } from 'next-intl'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { ShellWide } from '@/components/shell/shell-wide'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const mocks = vi.hoisted(() => ({
  create: { mutateAsync: vi.fn().mockResolvedValue({ id: 'goal-created' }), isPending: false },
  router: { push: vi.fn(), replace: vi.fn() },
  retrospectiveHook: vi.fn(),
  gamificationEnabled: vi.fn(),
  useRealRepair: false,
  repairRequest: vi.fn(),
  repair: { mutate: vi.fn(), isPending: false, isError: false, error: null as unknown },
  reorder: { mutate: vi.fn(), isPending: false, isError: false },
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
      nextReward: {
        nextLevel: 3,
        nextLevelTitle: 'Navigator',
        xpToNextLevel: 50,
        proTeaser: null,
      },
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
    streakQuery: { isError: false, refetch: vi.fn() },
    isFrozenToday: false,
    freezesAvailable: 2,
    streakFreezesAccumulated: 2,
    maxStreakFreezesAccumulated: 3,
    freezesUsedThisMonth: 1,
    maxFreezesPerMonth: 3,
    daysUntilNextFreeze: 3,
  },
  streakSnapshotZones: null as Set<string> | null,
  isDesktop: false,
  usePortugueseCatalog: false,
  useEnglishCatalog: false,
}))

vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
vi.mock('next-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-intl')>()),
  useLocale: () => mocks.usePortugueseCatalog ? 'pt-BR' : 'en',
  useTranslations: (namespace?: NamespaceKeys<typeof en, NestedKeyOf<typeof en>>) => mocks.usePortugueseCatalog
    ? createTranslator({ locale: 'pt-BR', messages: ptBR, namespace })
    : mocks.useEnglishCatalog ? createTranslator({ locale: 'en', messages: en, namespace }) : (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
}))
vi.mock('next/navigation', () => ({ useRouter: () => mocks.router, usePathname: () => '/progress' }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: ({ goalId, inline, onOpenChange }: { goalId: string; inline?: boolean; onOpenChange: (open: boolean) => void }) => <div role={inline ? 'region' : 'dialog'} aria-label="goal-detail">{goalId}<button onClick={() => onOpenChange(false)}>Back to goals</button></div> }))
vi.mock('@/components/ui/pro-badge', () => ({ ProBadge: () => <span>PRO</span> }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => mocks.account }))
vi.mock('@/hooks/use-goals', () => ({
  useCreateGoal: () => mocks.create,
  useGoals: () => mocks.goals,
  useReorderGoals: () => mocks.reorder,
  useUpdateGoalStatus: () => mocks.updateStatus,
}))
vi.mock('@/lib/actions/gamification', () => ({ repairStreakGap: (...args: unknown[]) => mocks.repairRequest(...args) }))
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
vi.mock('@/hooks/use-is-desktop', () => ({
  useIsWideDesktop: () => false, useIsDesktop: () => mocks.isDesktop }))

import ProgressPage from '@/app/(app)/progress/(overview)/page'
import StreakPage from '@/app/(app)/progress/streak/page'
import GoalsPage from '@/app/(app)/progress/goals/page'
import AchievementsPage from '@/app/(app)/progress/achievements/page'
import { ProgressContent } from '@/app/(app)/progress/_components/progress-content'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'

let pageQueries: QueryClient
const withQueries = ({ children }: { children: ReactNode }) => <QueryClientProvider client={pageQueries}>{children}</QueryClientProvider>
const render = (ui: ReactNode) => renderTree(ui, { wrapper: withQueries })

beforeEach(() => {
  pageQueries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => Promise.resolve(new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname === API.habits.list
    ? Response.json({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 0 })
    : Response.json({ error: 'Not stubbed' }, { status: 404 })))
})
afterEach(() => { pageQueries.clear(); vi.unstubAllGlobals() })

function captureGoalCardRendering(card: HTMLElement) {
  const elements = [card, ...card.querySelectorAll<HTMLElement>('*')]
  return {
    structure: card.outerHTML,
    styles: elements.map((element) => {
      const style = getComputedStyle(element)
      return Object.fromEntries(Array.from(style).sort((left, right) => left.localeCompare(right))
        .map((property) => [property, style.getPropertyValue(property)]))
    }),
  }
}

function getGoalCard(title: string): HTMLElement {
  return screen.getByRole('button', { name: (accessibleName) => accessibleName.includes(title) })
}

function getGoalCards(): HTMLElement[] {
  return screen.getAllByRole('button').filter((button) => button.hasAttribute('data-goal-id'))
}

function getStreakStatus(): HTMLElement {
  return screen.getByTestId('streak-frozen-status')
}

function renderStreakDetails() {
  const view = render(<StreakPage />)
  fireEvent.click(screen.getByRole('button', { name: /^progressScreen\.streak\.freezes/ }))
  return view
}

function getStreakDetailsScope(locked: boolean, catalog: typeof en | typeof ptBR) {
  if (locked) return screen.getByRole('region', { name: catalog.progressScreen.sections.streak })
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${catalog.progressScreen.streak.freezes}`) }))
  return screen.getByRole('dialog', { name: catalog.progressScreen.streak.freezes })
}

async function selectGoalFilter(view: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name: /^progressScreen.goals.filter:/ }), { button: 0, ctrlKey: false })
  await waitForLazyContent()
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: `progressScreen.goals.${view}` }))
  if (vi.isFakeTimers()) await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  await waitFor(() => expect(screen.getByRole('button', { name: `progressScreen.goals.filter: progressScreen.goals.${view}` })).toBeInTheDocument())
}

const saved = { goals: mocks.goals.data, retrospective: mocks.retrospective.data }

describe('ProgressContent', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(habitKeys.list({}), [])
  })
  afterEach(() => queryClient.clear())

  it('offers Share progress from the populated period window', () => {
    render(<ProgressContent />)
    expect(screen.getByRole('button', { name: 'shareCard.entry' })).toBeInTheDocument()
  })

  function renderPortugueseGoals() {
    mocks.usePortugueseCatalog = true
    mocks.goals.data.allGoals = [createMockGoal({ title: 'Ler doze livros' })]
    render(<GoalsPage />)
    return getGoalCard('Ler doze livros')
  }

  it('describes the actual goal keyboard shortcut in Portuguese', () => {
    const card = renderPortugueseGoals()
    const instructions = document.getElementById(card.getAttribute('aria-describedby')!)
    expect(instructions).toHaveTextContent('Alt')
    expect(instructions).toHaveTextContent('seta para cima ou para baixo')
    expect(instructions).not.toHaveTextContent('space bar')
  })

  it('localizes the sortable goal role in Portuguese', () => {
    const card = renderPortugueseGoals()
    expect(card).toHaveAttribute('aria-roledescription', 'item reordenável')
  })

  it('names the goal in Portuguese pointer drag start and end announcements', async () => {
    const card = renderPortugueseGoals()
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 80))
    fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
    fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
    const live = document.querySelector('[id^="DndLiveRegion"]')!
    await waitFor(() => expect(live).toHaveTextContent('Ler doze livros selecionado para mover.'))
    fireEvent.mouseUp(document)
    await waitFor(() => expect(live).toHaveTextContent('Ler doze livros solto'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  })

  it.each(['en', 'pt-BR'])('announces a pointer return and unchanged drop in %s after an owner render', async (language) => {
    mocks.usePortugueseCatalog = language === 'pt-BR'
    mocks.useEnglishCatalog = language === 'en'
    const first = createMockGoal({ id: 'first', title: 'Ler doze livros', position: 0 })
    const second = createMockGoal({ id: 'second', title: 'Caminhar', position: 1 })
    mocks.goals.data.allGoals = [first, second]
    const { rerender } = render(<GoalsPage />)
    const card = getGoalCard(first.title)
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 80))
    vi.spyOn(getGoalCard(second.title), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 80))
    const live = document.querySelector('[id^="DndLiveRegion"]')!
    fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
    fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
    await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${first.title} selecionado para mover.` : `${first.title} picked up to move.`))
    fireEvent.mouseMove(document, { clientX: 6, clientY: 100 })
    const previous = language === 'pt-BR' ? `${first.title} movido sobre ${second.title}.` : `${first.title} moved over ${second.title}.`
    await waitFor(() => expect(live).toHaveTextContent(previous))
    mocks.goals.data = { allGoals: [first, second] }
    rerender(<GoalsPage />)
    fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
    await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${first.title} voltou para a posição inicial.` : `${first.title} is back in its starting position.`))
    expect(live).not.toHaveTextContent(previous)
    fireEvent.mouseUp(document)
    await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${first.title} solto na posição inicial.` : `${first.title} dropped in its starting position.`))
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    expect(getGoalCards()).toEqual([card, getGoalCard(second.title)])
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  })

  let textStyles: string
  let stylesheet: string
  let browser: Browser
  let browserLaunch: BrowserLaunch | undefined

  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await launch
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  beforeAll(async () => {
    const source = resolve('app/globals.css')
    const compiled = await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })
    stylesheet = compiled.css
    const rules: string[] = []
    compiled.root.walkRules((rule) => {
      if (rule.selector.startsWith('.text-')) {
        rule.walkDecls('color', (declaration) => { rules.push(`${rule.selector} { color: ${declaration.value}; }`) })
      }
    })
    textStyles = rules.join('\n')
  })

  it('ignores goal colour, icon and emoji adornments from an oversized response', () => {
    const goal = createMockGoal()
    mocks.goals.data.allGoals = [goal]
    const { rerender } = render(<GoalsPage />)
    const unadorned = captureGoalCardRendering(getGoalCard(goal.title))
    mocks.goals.data.allGoals = [{ ...goal, color: 'blue', emoji: '🎯', icon: 'target' }]
    rerender(<GoalsPage />)
    const oversized = captureGoalCardRendering(getGoalCard(goal.title))

    expect.soft(oversized.structure).toBe(unadorned.structure)
    expect.soft(oversized.styles).toEqual(unadorned.styles)
  })

  it.each(['mouse', 'touch'])('activates %s dragging after the threshold and writes only on release', async (pointerType) => {
    vi.useFakeTimers()
    mocks.goals.data.allGoals = [createMockGoal(), createMockGoal({ id: 'goal-2', title: 'Second', position: 1 })]
    render(<GoalsPage />)
    const card = getGoalCard('Read 12 Books')
    const second = getGoalCard('Second')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 80))
    vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 80))
    const touch = (clientX: number, clientY: number) => ({ touches: [{ identifier: 1, clientX, clientY }], changedTouches: [{ identifier: 1, clientX, clientY }] })
    if (pointerType === 'touch') {
      fireEvent.touchStart(card, touch(0, 0))
      await act(() => vi.advanceTimersByTime(299))
      expect(card).not.toHaveAttribute('data-dragging', 'true')
      fireEvent.touchMove(card, touch(5, 0))
      await act(() => vi.advanceTimersByTime(1))
      fireEvent.touchMove(card, touch(0, 100))
    } else {
      fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
      fireEvent.mouseMove(document, { clientX: 5, clientY: 0 })
      expect(card).not.toHaveAttribute('data-dragging', 'true')
      fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
      fireEvent.mouseMove(document, { clientX: 0, clientY: 100 })
    }
    expect(card).toHaveAttribute('data-dragging', 'true')
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    if (pointerType === 'touch') fireEvent.touchEnd(card, touch(0, 100))
    else fireEvent.mouseUp(document)
    expect(mocks.reorder.mutate).toHaveBeenCalledExactlyOnceWith(
      [{ id: 'goal-2', position: 0 }, { id: 'goal-1', position: 1 }],
    )
    fireEvent.click(card, { detail: 1 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTime(50))
  })

  it('replays the same boundary without timing between actions', () => {
    mocks.goals.data.allGoals = [createMockGoal({ title: 'Goal one' }), createMockGoal({ id: 'goal-2', title: 'Goal two', position: 1 })]
    render(<GoalsPage />)
    const statuses = screen.getAllByTestId('goal-reorder-status')
    const firstGoal = screen.getByRole('button', { name: /Goal one/ })

    expect(statuses).toHaveLength(2)
    expect(statuses[0]).toBeEmptyDOMElement()
    expect(statuses[1]).toBeEmptyDOMElement()
    fireEvent.keyDown(firstGoal, { altKey: true, key: 'ArrowUp' })
    expect(statuses[0]).toHaveTextContent('progressScreen.goals.reorderBoundary:{"title":"Goal one","position":1,"total":2}')
    expect(statuses[1]).toBeEmptyDOMElement()
    fireEvent.keyDown(firstGoal, { altKey: true, key: 'ArrowUp' })
    expect(statuses[0]).toBeEmptyDOMElement()
    expect(statuses[1]).toHaveTextContent('progressScreen.goals.reorderBoundary:{"title":"Goal one","position":1,"total":2}')
  })

  afterEach(() => { vi.useRealTimers() })
  beforeEach(() => {
    mocks.useRealRepair = false
    mocks.usePortugueseCatalog = false
    mocks.useEnglishCatalog = false
    mocks.goals.data = saved.goals
    mocks.retrospective.data = saved.retrospective
    useChatStore.setState({ draft: '', contextualSuggestion: null })
    useUIStore.getState().setAstraConversationOpen(false)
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
    mocks.freeze.freezesAvailable = 2
    mocks.freeze.streakFreezesAccumulated = 2
    mocks.freeze.maxStreakFreezesAccumulated = 3
    mocks.freeze.daysUntilNextFreeze = 3
    mocks.repair.isError = false
    mocks.repair.error = null
    mocks.reorder.isPending = false
    mocks.reorder.isError = false
    mocks.isDesktop = false
    mocks.streakSnapshotZones = null
    mocks.retrospective.isLoading = false
    mocks.retrospective.isError = false
    mocks.retrospective.error = null
    mocks.retrospective.data.metrics.activeDays = 12
    mocks.retrospective.data.metrics.totalCompletions = 18
    mocks.retrospective.data.metrics.weeklyConsistency = [10, 20, 30, 80, 50, 60, 70]
    mocks.retrospective.data.metrics.topHabits = [{ name: 'Read', emoji: null as string | null, completionRate: 90, completedCount: 9, scheduledCount: 10, isOneTime: false, habitId: undefined }]
  })

  it.each(['goals', 'streak', 'achievements'] as const)('keeps a visible back control on %s', (destination) => {
    mocks.router = { ...mocks.router, replace: vi.fn() }
    render(<ProgressContent screen={destination} />)
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.back' }))
    expect(mocks.router.replace).toHaveBeenCalledWith('/progress')
  })

  it.each(['streak', 'achievements'] as const)('goes to Progress from the error of %s, also in a new tab', (destination) => {
    mocks.router = { ...mocks.router, replace: vi.fn() }
    const account = mocks.account
    mocks.account = { ...account, profile: undefined, isError: true } as unknown as typeof account
    try {
      render(<ProgressContent screen={destination} />)
      expect(screen.getByText('progressSun.errorTitle')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'progressScreen.back' }))
      expect(mocks.router.replace).toHaveBeenCalledWith('/progress')
    } finally { mocks.account = account }
  })

  it('keeps an unsent conversation draft when starting a goal', () => {
    useChatStore.getState().setDraft('Unsent note')
    const { rerender } = render(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.goals.createAction' }))
    expect(useChatStore.getState().draft).toBe('Unsent note')
    expect(useChatStore.getState().contextualSuggestion).toBeNull()
    expect(screen.getByRole('dialog', { name: 'goals.create' })).toBeInTheDocument()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    mocks.goals.data.allGoals = [createMockGoal()]
    rerender(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)
    expect(useChatStore.getState().contextualSuggestion).toBeNull()
  })

  it('shows the date and remaining bank after a freeze spend', () => {
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-15'
    mocks.freeze.streakInfo.freezeBankRemaining = 2

    renderStreakDetails()

    expect(screen.getByText(personalText('progressScreen.streak.covered:{"date":"Tuesday, Sep 15","count":2}'))).toBeInTheDocument()
  })

  it('makes no automatic claim when a manual repair returns the same lastFreezeCoveredDate', () => {
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-09'
    mocks.freeze.streakInfo.freezeBankRemaining = 1
    mocks.freeze.streakInfo.isRepairAvailable = false
    Object.assign(mocks.freeze.streakInfo, { lastFreezeCoveredOrigin: 'manual' })

    renderStreakDetails()

    expect(screen.getByText(personalText('progressScreen.streak.covered:{"date":"Wednesday, Sep 9","count":1}'))).toBeInTheDocument()
    expect(screen.queryByText(/automaticCovered/)).not.toBeInTheDocument()
  })

  it.each([null, 'unknown'])('keeps %s freeze origin source-neutral', (origin) => {
    Object.assign(mocks.freeze.streakInfo, {
      lastFreezeCoveredDate: '2026-09-09',
      freezeBankRemaining: 1,
      lastFreezeCoveredOrigin: origin,
    })

    renderStreakDetails()

    expect(screen.getByText(personalText('progressScreen.streak.covered:{"date":"Wednesday, Sep 9","count":1}'))).toBeInTheDocument()
    expect(screen.queryByText(/automaticCovered/)).not.toBeInTheDocument()
  })

  it('states coverage without claiming who spent the freeze, in both locales', () => {
    for (const locale of [en, ptBR]) {
      const covered = locale.progressScreen.streak.covered
      expect(covered).toBeTypeOf('string')
      expect(covered).not.toMatch(/automatic|automátic|automatica|automaticamente/i)
    }
    expect(en.progressScreen.streak.covered).toBe(
      'A freeze covered {date}. {count, plural, =0 {None remain.} one {One remains.} other {# remain.}}',
    )
    expect(ptBR.progressScreen.streak.covered).toBe(
      'Um congelamento cobriu {date}. {count, plural, =0 {Não resta nenhum.} one {Resta um.} other {Restam #.}}',
    )
  })

  it('names automatic coverage for the covered date in both locales', () => {
    expect(createTranslator({ locale: 'en', messages: en })('progressScreen.streak.automaticCovered', { date: 'Tuesday, Sep 15', count: 2 }))
      .toBe('Orbit automatically covered Tuesday, Sep 15 with a freeze. 2 remain.')
    expect(createTranslator({ locale: 'pt-BR', messages: ptBR })('progressScreen.streak.automaticCovered', { date: 'terça-feira, 15 de set.', count: 2 }))
      .toBe('O Orbit cobriu terça-feira, 15 de set. automaticamente com um congelamento. Restam 2.')
  })

  it('shows the no-freeze gap without an action or blame', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-09-09']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 0
    mocks.freeze.freezesAvailable = 0
    mocks.freeze.streakFreezesAccumulated = 0

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.gapBody:{"count":1}')).toBeInTheDocument()
    expect(screen.getByText('progressScreen.streak.repairEmpty')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairFlow.repair')).not.toBeInTheDocument()
  })

  it('names the streak tier, and opens the repair again after "Not now"', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    Object.assign(mocks.freeze.streakInfo, { currentStreak: 0, isRepairAvailable: true, repairDate: '2026-09-09', repairableGapDates: ['2026-09-09'], freezesAvailableToUse: 1, streakFreezesAccumulated: 1 })
    mocks.freeze.freezesAvailable = 1
    mocks.freeze.streakFreezesAccumulated = 1

    render(<StreakPage />)

    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.streak.repairFlow.notNow' }))
    expect(screen.getByText('progressScreen.streak.tier')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.streak.repairFlow.repair' }))
    expect(screen.getByRole('button', { name: 'progressScreen.streak.repairFlow.notNow' })).toBeInTheDocument()
    expect(mocks.repair.mutate).not.toHaveBeenCalled()
  })

  it('shows a partly funded gap without offering an unaffordable repair', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-09-07', '2026-09-08', '2026-09-09']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 2
    mocks.freeze.freezesAvailable = 2
    mocks.freeze.streakFreezesAccumulated = 2

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.gapBody:{"count":3}')).toBeInTheDocument()
    expect(screen.getByText('progressScreen.streak.repairPartial:{"needed":3,"banked":2}')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairFlow.repair')).not.toBeInTheDocument()

    expect(createTranslator({ locale: 'en', messages: en })('progressScreen.streak.repairPartial', { needed: 3, banked: 2 }))
      .toBe('The gap is still open. It needs 3 freezes, but only 2 are banked. This repair offer ends today.')
    expect(createTranslator({ locale: 'pt-BR', messages: ptBR })('progressScreen.streak.repairPartial', { needed: 3, banked: 2 }))
      .toBe('A lacuna continua em aberto. Ela precisa de 3 congelamentos, mas só há 2 guardados. Esta oferta de reparo termina hoje.')
  })

  it('shows an unrepairable capped gap without promising another freeze', () => {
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

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.repairCapped:{"needed":4,"banked":3}')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairPartial:{"needed":4,"banked":3}')).not.toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairFlow.repair')).not.toBeInTheDocument()
  })

  it('shows the neutral bank limit and no next-freeze row', () => {
    mocks.freeze.streakInfo.streakFreezesAccumulated = 3
    mocks.freeze.streakFreezesAccumulated = 3

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.bankFull:{"count":3}')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.next')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog').querySelector('a[href="/upgrade"]')).toBeNull()
  })

  it('does not render a failure after a repair conflict triggers read-back', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.lastActiveDate = '2026-09-07'
    mocks.repair.isError = true
    mocks.repair.error = { status: 409 }

    renderStreakDetails()

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  const mixedGoals = () => [
    createMockGoal({ id: 'goal-a', title: 'Run', status: 'Active', position: 0 }),
    createMockGoal({ id: 'goal-b', title: 'Read', status: 'Active', position: 1 }),
    createMockGoal({ id: 'goal-c', title: 'Swim', status: 'Active', position: 2 }),
    createMockGoal({ id: 'goal-d', title: 'Cook', status: 'Completed', progressPercentage: 100, position: 3 }),
    createMockGoal({ id: 'goal-e', title: 'Paint', status: 'Abandoned', position: 4 }),
  ]
  const cardIds = () => getGoalCards().map((card) => card.getAttribute('data-goal-id'))
  const chooseView = async (view: string) => {
    const name = `progressScreen.goals.${view}`
    const radio = screen.queryByRole('radio', { name })
    if (radio) { fireEvent.click(radio); return }
    fireEvent.pointerDown(screen.getByRole('button', { name: /^progressScreen\.goals\.views:/ }), { button: 0, ctrlKey: false })
    await waitForLazyContent()
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name }))
  }

  it('moves a goal down with Alt and the arrow, and says that it is first when it cannot move up', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    render(<GoalsPage />)
    expect(cardIds()).toEqual(['goal-a', 'goal-b', 'goal-c'])
    const first = getGoalCards()[0]!
    expect(first).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown')
    fireEvent.keyDown(first, { key: 'ArrowUp', altKey: true })
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getAllByTestId('goal-reorder-status').map((node) => node.textContent).join('')).toContain('progressScreen.goals.reorderBoundary'))
    fireEvent.keyDown(first, { key: 'ArrowDown', altKey: true })
    expect(mocks.reorder.mutate).toHaveBeenCalledTimes(1)
    const positions = mocks.reorder.mutate.mock.calls[0]![0] as { id: string; position: number }[]
    expect([...positions].sort((left, right) => left.position - right.position).map((item) => item.id).slice(0, 3)).toEqual(['goal-b', 'goal-a', 'goal-c'])
  })

  it('lists the active goals first and filters the same list through the three other views', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    render(<GoalsPage />)
    for (const [view, ids] of [['completed', ['goal-d']], ['abandoned', ['goal-e']], ['all', ['goal-a', 'goal-b', 'goal-c', 'goal-d', 'goal-e']], ['active', ['goal-a', 'goal-b', 'goal-c']]] as const) {
      await chooseView(view)
      await waitFor(() => expect(cardIds()).toEqual(ids))
    }
  })

  it('keeps a reached goal and an abandoned goal out of the manual order, and draws no line for an abandoned goal', async () => {
    mocks.goals.data.allGoals = mixedGoals()
    render(<GoalsPage />)
    await chooseView('completed')
    await waitFor(() => expect(cardIds()).toEqual(['goal-d']))
    expect(getGoalCards()[0]).not.toHaveAttribute('aria-keyshortcuts')
    await chooseView('abandoned')
    await waitFor(() => expect(cardIds()).toEqual(['goal-e']))
    expect(getGoalCards()[0]).not.toHaveAttribute('aria-keyshortcuts')
    expect(getGoalCards()[0]!.querySelector('[data-scene="lane"]')).toBeNull()
  })

  it('says that a view is empty and brings back every goal from its clear action', async () => {
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-a', title: 'Run', status: 'Active' })]
    render(<GoalsPage />)
    await chooseView('completed')
    expect(await screen.findByText('progressScreen.goals.filterEmpty')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.goals.clearFilter' }))
    await waitFor(() => expect(cardIds()).toEqual(['goal-a']))
  })

  it('opens the page of a goal from its line, and gives focus back to that line when the list returns', () => {
    mocks.goals.data.allGoals = mixedGoals()
    const view = render(<GoalsPage />)
    fireEvent.click(getGoalCards()[1]!)
    expect(mocks.router.push).toHaveBeenLastCalledWith('/progress/goals/goal-b')
    view.unmount()
    render(<GoalsPage />)
    expect(getGoalCards()[1]).toHaveFocus()
  })

  it('holds the goals page as one named skeleton while the goals load, and shows a failed read as an error with a retry', async () => {
    mocks.goals.isLoading = true
    const view = render(<GoalsPage />)
    expect(screen.getByRole('progressbar', { name: 'progressScreen.loading' })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-goal-id]')).toHaveLength(0)
    view.unmount()
    mocks.goals.isLoading = false
    mocks.goals.isError = true
    Reflect.deleteProperty(mocks.goals, 'data')
    render(<GoalsPage />)
    await waitForLazyContent()
    expect(screen.queryByText('progressScreen.goals.empty')).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'progressScreen.retry' }))
    expect(mocks.goals.refetch).toHaveBeenCalledTimes(1)
  })

  it('keeps the saved goals on the page when a later read of them fails', async () => {
    mocks.goals.data.allGoals = [createMockGoal({ id: 'goal-a', title: 'Run 100 km' })]
    mocks.goals.isError = true
    render(<GoalsPage />)
    await waitForLazyContent()
    expect(getGoalCards()).toHaveLength(1)
    expect(screen.queryByText('progressSun.goalsErrorTitle')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'progressScreen.retry' })).not.toBeInTheDocument()
  })

  it('offers the first goal from the empty goals page without opening the conversation', () => {
    mocks.goals.data.allGoals = []
    render(<GoalsPage />)
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.goals.createAction' }))
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })

  it('opens the streak, the goals and the achievements from the overview', () => {
    render(<ProgressPage />)
    for (const name of ['streak', 'goals', 'achievements']) {
      expect(screen.getByRole('link', { name: new RegExp(`^progressScreen\\.sections\\.${name}`) })).toHaveAttribute('href', `/progress/${name}`)
    }
    expect(screen.getByText('progressScreen.window.completionRate')).toBeInTheDocument()
  })

  const expectSectionLinks = () => {
    for (const name of ['streak', 'goals', 'achievements']) {
      expect(screen.getByRole('link', { name: new RegExp(`^progressScreen\\.sections\\.${name}`) })).toHaveAttribute('href', `/progress/${name}`)
    }
  }

  it('keeps the ways to the streak, the goals and the achievements when no habit has a log in the window', () => {
    mocks.retrospective.data.metrics.activeDays = 0
    mocks.retrospective.data.metrics.totalCompletions = 0
    render(<ProgressPage />)
    expect(screen.getByRole('link', { name: 'progressScreen.window.quietAction' })).toHaveAttribute('href', '/')
    expectSectionLinks()
  })

  it('keeps the ways to the three pages when the window has no habits', () => {
    mocks.retrospective.isError = true
    mocks.retrospective.error = { status: 400, data: { errorCode: 'NO_HABITS_FOR_PERIOD' } }
    render(<ProgressPage />)
    expect(screen.getByRole('link', { name: 'progressScreen.window.emptyAction' })).toHaveAttribute('href', '/')
    expectSectionLinks()
  })

  it('keeps the Pro window locked with its upgrade action when the window answers PAY_GATE, and retries a failed window', async () => {
    mocks.account.profile.hasProAccess = false
    mocks.retrospective.isError = true
    mocks.retrospective.error = { status: 403, data: { errorCode: 'PAY_GATE' } }
    const view = render(<ProgressPage />)
    expect(screen.getByText('progressScreen.window.lockedBody')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'progressScreen.window.lockedAction' })).toHaveAttribute('href', '/upgrade?from=%2Fprogress')
    expectSectionLinks()
    view.unmount()
    mocks.retrospective.error = { status: 500, data: { errorCode: 'INTERNAL_SERVER_ERROR' } }
    Reflect.deleteProperty(mocks.retrospective, 'data')
    render(<ProgressPage />)
    await waitForLazyContent()
    expect(screen.queryByText('progressScreen.window.lockedBody')).not.toBeInTheDocument()
    expectSectionLinks()
    fireEvent.click(await screen.findByRole('button', { name: 'progressScreen.retry' }))
    expect(mocks.retrospective.refetch).toHaveBeenCalledTimes(1)
  })

  it('keeps the saved window on the page when a later read of it fails', async () => {
    mocks.retrospective.isError = true
    mocks.retrospective.error = { status: 500, data: { errorCode: 'INTERNAL_SERVER_ERROR' } }
    render(<ProgressPage />)
    await waitForLazyContent()
    expect(screen.getByText('progressScreen.window.completionRate')).toBeInTheDocument()
    expect(screen.queryByText('progressSun.errorTitle')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'progressScreen.retry' })).not.toBeInTheDocument()
  })

  it('holds the overview as one named skeleton while the window loads', () => {
    mocks.retrospective.isLoading = true
    render(<ProgressPage />)
    expect(screen.getByRole('progressbar', { name: 'progressScreen.loading' })).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.sections.streak')).not.toBeInTheDocument()
  })

  it('names the top habit of the window and opens it from the response id', () => {
    mocks.retrospective.data.metrics.topHabits[0]!.habitId = 'habit-read'
    render(<ProgressPage />)
    expect(screen.getByRole('link', { name: /Read/ })).toHaveAttribute('href', '/habits/habit-read')
  })

  it('draws fourteen account days on the streak page and names the frozen day', () => {
    mocks.freeze.isFrozenToday = true
    mocks.freeze.streakInfo.isFrozenToday = true
    render(<StreakPage />)
    const days = within(screen.getByRole('group', { name: /stripWindow/ })).getAllByRole('img')
    expect(days).toHaveLength(14)
    expect(days.at(-1)).toHaveAccessibleName(/progressScreen\.streak\.frozen/)
  })

  it('names the frozen day, the bank and the covered day in the freeze detail', () => {
    mocks.freeze.isFrozenToday = true
    mocks.freeze.streakInfo.isFrozenToday = true
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-15'
    mocks.freeze.streakInfo.freezeBankRemaining = 2
    renderStreakDetails()
    const detail = screen.getByRole('dialog')
    expect(within(detail).getByText('progressScreen.streak.frozenToday')).toBeInTheDocument()
    expect(within(detail).getByText(/progressScreen\.streak\.covered/)).toBeInTheDocument()
    expect(within(detail).getByText(/progressScreen\.streak\.freezeSummary/)).toBeInTheDocument()
  })

  it('draws the level, its XP line and the earned medals on the achievements page', () => {
    mocks.gamification.profile.achievements = [createMockAchievement({ id: 'first_orbit' })]
    render(<AchievementsPage />)
    expect(screen.getByRole('progressbar', { name: 'progressScreen.achievements.xpProgress' })).toBeInTheDocument()
  })

})
