'use client'

import { useEffect } from 'react'
import { buildUpgradeHref, canMoveTurnFrom, getTodayBoundary, showsCompletedHabits } from '@orbit/shared/utils'
import { useTranslations } from 'next-intl'
import { usePathname, useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { plural } from '@orbit/shared/utils/plural'
import { useOptionalShellChat } from '@/components/chat/chat-composer-context'
import { ToolPill } from '@/components/kit/tool-pill'
import { FirstSteps } from '@/components/today/first-steps'
import { HabitList } from '@/components/habits/habit-list'
import { useShellComposerSlot } from '@/components/shell/destination-shell'
import { ListTree } from '@/components/ui/icons'
import { ProBadge } from '@/components/ui/pro-badge'
import { useConfig } from '@/hooks/use-config'
import { useOffline } from '@/hooks/use-offline'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { useUIStore } from '@/stores/ui-store'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import type { TodayLayout } from '@orbit/shared/stores'
import type { TodayView } from './use-today-page'

const SelectionTray = dynamic(
  () => import('@/components/habits/selection-tray').then((module) => module.SelectionTray),
  { loading: () => null },
)
const ConfirmSheet = dynamic(
  () => import('@/components/ui/confirm-sheet').then((module) => module.ConfirmSheet),
  { loading: () => null },
)
const SkipToDaySheet = dynamic(
  () => import('@/components/habits/skip-to-day-sheet').then((module) => module.SkipToDaySheet),
  { loading: () => null },
)

export function buildSelectionRefreshKey(
  selectedHabitIds: ReadonlySet<string>,
  allSelected: boolean,
  completionReadOnly: boolean,
): string {
  const selectedKey = Array.from(selectedHabitIds)
    .sort((left, right) => {
      if (left < right) return -1
      if (left > right) return 1
      return 0
    })
    .join(',')
  return `${selectedKey}:${allSelected ? 'all' : 'some'}:${completionReadOnly ? 'read-only' : 'loggable'}`
}

export function boundaryKey(boundary: ReturnType<typeof getTodayBoundary>): string | null {
  if (boundary === 'last-loggable') return 'habits.todayBoundary.lastLoggable'
  if (boundary === 'read-only') return 'habits.todayBoundary.readOnly'
  if (boundary === 'future') return 'habits.todayBoundary.future'
  return null
}

export function TodayOrganizeTasks({ view, hasProAccess }: Readonly<{ view: TodayView; hasProAccess: boolean }>) {
  'use memo'
  const t = useTranslations()
  const router = useRouter()
  const chat = useOptionalShellChat()
  if (!view.canOrganizeTasks) return null
  const action = t('today.organizeTasks.action')
  const proLabel = t('common.proBadge')
  const handlePress = () => {
    if (!hasProAccess) {
      router.push(buildUpgradeHref('/'))
      return
    }
    useUIStore.getState().openAiConversationToRead()
    void chat?.sendMessage(t('today.organizeTasks.prompt'))
  }
  return (
    <div className="k-daytop pb-2" data-today-organize="">
      <ToolPill
        icon={ListTree}
        trailing={hasProAccess ? undefined : <ProBadge />}
        name={hasProAccess ? undefined : `${action}, ${proLabel}`}
        onPress={handlePress}
      >
        {action}
      </ToolPill>
    </div>
  )
}

export function TodayHabitsPanel({ view, steps = true, layout = 'orbit', onDialScene }: Readonly<{ view: TodayView; steps?: boolean; layout?: TodayLayout; onDialScene: (scene: SceneSpec | null) => void }>) {
  'use memo'
  const { isOnline } = useOffline()
  const [showCreateRefusal, setShowCreateRefusal] = useAccountScopedState(false)
  useEffect(() => { if (isOnline) setShowCreateRefusal(false) }, [isOnline, setShowCreateRefusal])
  useResetOnTodayReset(() => setShowCreateRefusal(false))
  const {
    data,
    habitListRef,
    isSelectMode,
    nav,
    selectedHabitIds,
    selection,
    setHabitListAllCollapsed,
    setShowCreateModal,
    setShowCompleted,
    showCompleted,
    toggleSelectMode,
  } = view

  const create = () => {
    if (!isOnline) { setShowCreateRefusal(true); return }
    setShowCreateModal(true)
  }
  const onToday = view.activeView === 'today'
  const showsSteps = steps && !isSelectMode && !view.search.filtering && (!onToday || nav.dateStr === nav.today)

  return (
    <HabitList
      ref={habitListRef}
      view={view.activeView}
      todayLayout={layout}
      searchQuery={view.search.query}
      onClearSearch={view.search.clear}
      onClearFrequency={view.search.clearFrequency}
      selectedDate={view.activeView === 'today' ? nav.selectedDate : undefined}
      showCompleted={showsCompletedHabits(view.activeView, showCompleted, isSelectMode)}
      onShowCompleted={() => setShowCompleted(true)}
      isSelectMode={isSelectMode}
      selectedHabitIds={selectedHabitIds}
      onBulkMove={selection.confirmBulkMove}
      filters={data.filters}
      onToggleSelection={selection.handleToggleSelection}
      onEnterSelectMode={(habitId) => {
        if (!isSelectMode) toggleSelectMode()
        selection.handleToggleSelection(habitId)
      }}
      onCreate={create}
      footer={showsSteps ? <FirstSteps onCreate={create} onLog={onToday ? create : () => view.changeView('today')} /> : null}
      createRefusal={showCreateRefusal && !isOnline}
      onAllLoadedIdsChange={view.setAllLoadedIds}
      onAllCollapsedChange={setHabitListAllCollapsed}
      onSurfaceOpenChange={view.setListSurfaceOpen}
      onDialScene={onDialScene}
    />
  )
}

export function TodayOverlays({ view }: Readonly<{ view: TodayView }>) {
  'use memo'
  const t = useTranslations()
  const pathname = usePathname()
  const count = view.selectedHabitIds.size

  useShellComposerSlot(
    pathname === '/' && view.isSelectMode,
    () => (
      <SelectionTray
        selectedCount={count}
        skippableCount={view.selection.skippableCount}
        onBulkLog={() => void view.selection.confirmBulkLog()}
        onBulkSkip={() => view.selection.setShowBulkSkipSheet(true)}
        onBulkMove={() => view.habitListRef.current?.openBulkMove()}
        onBulkDelete={() => view.selection.setShowBulkDeleteConfirm(true)}
        completionReadOnly={view.selection.completionReadOnly}
      />
    ),
    `${buildSelectionRefreshKey(view.selectedHabitIds, view.selection.allSelected, view.selection.completionReadOnly)}:${view.selection.skippableCount}`,
  )

  return (
    <>
      {view.selection.showBulkDeleteConfirm ? (
        <ConfirmSheet
          open
          title={t('habits.bulkDeleteTitle')}
          message={plural(t('habits.bulkDeleteMessage', { count }), count)}
          confirmLabel={t('habits.bulkDeleteConfirm')}
          destructive
          onCancel={() => view.selection.setShowBulkDeleteConfirm(false)}
          onConfirm={() => {
            view.selection.setShowBulkDeleteConfirm(false)
            void view.selection.confirmBulkDelete()
          }}
        />
      ) : null}
      {view.selection.showBulkSkipSheet ? (
        <BulkSkipSheet view={view} />
      ) : null}
    </>
  )
}

function BulkSkipSheet({ view }: Readonly<{ view: TodayView }>) {
  const { config } = useConfig()
  const openDay = view.activeView === 'today' ? view.nav.dateStr : view.nav.today
  return (
    <SkipToDaySheet
      open
      today={view.nav.today}
      picksDay={canMoveTurnFrom(openDay, view.nav.today, config.moveKeepsOtherDays)}
      onClose={() => view.selection.setShowBulkSkipSheet(false)}
      onSkipNextOccurrence={() => void view.selection.confirmBulkSkip()}
      onSkipToDate={(toDate) => void view.selection.confirmBulkSkip(toDate)}
    />
  )
}
