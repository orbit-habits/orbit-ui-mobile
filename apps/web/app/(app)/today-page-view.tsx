'use client'

import { useEffect, useId } from 'react'
import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import dynamic from 'next/dynamic'
import { getTodayBoundary } from '@orbit/shared/utils'
import { plural } from '@/lib/plural'
import { HabitList } from '@/components/habits/habit-list'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { Input } from '@/components/ui/input'
import { HabitViewSwitch } from '@/components/today/habit-view-switch'
import { TodayDateControl } from './today-shell'
import { useShellComposerSlot } from '@/components/shell/destination-shell'
import { useOffline } from '@/hooks/use-offline'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import type { TodayView } from './use-today-page'

const SelectionTray = dynamic(
  () => import('@/components/habits/selection-tray').then((module) => module.SelectionTray),
  { loading: () => null },
)
const ConfirmSheet = dynamic(
  () => import('@/components/ui/confirm-sheet').then((module) => module.ConfirmSheet),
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

function boundaryKey(boundary: ReturnType<typeof getTodayBoundary>): string | null {
  if (boundary === 'last-loggable') return 'habits.todayBoundary.lastLoggable'
  if (boundary === 'read-only') return 'habits.todayBoundary.readOnly'
  if (boundary === 'future') return 'habits.todayBoundary.future'
  return null
}

export function TodayHeaderRegion({ view, children }: Readonly<{ view: TodayView; children?: React.ReactNode }>) {
  'use memo'
  const t = useTranslations()
  const searchId = useId()
  const key = view.activeView === 'today' ? boundaryKey(getTodayBoundary(view.nav.dateStr, view.nav.today)) : null

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <h1 className="sr-only" tabIndex={-1}>{t('nav.today')}</h1>
      <TodayDateControl
        beforeDate={<div className="flex min-w-0 flex-col gap-6"><div id={searchId} hidden={!view.search.open} className="px-4">{view.search.open ? <Input label={t('habits.search.question')} hideLabel placeholder={t('habits.moveParent.searchPlaceholder')} value={view.search.text} onChange={view.search.changeText} focusRequest={1} /> : null}</div><HabitViewSwitch value={view.activeView} onChange={view.changeView} />{view.activeView === 'today' ? children : null}</div>}
        showDate={view.activeView === 'today'}
        {...view.nav.dateNav}
        moreLabel={t('habits.listOptions')}
        menuHeading={t('common.options')}
        searchLabel={t(view.search.open ? 'habits.closeSearch' : 'habits.search.title')}
        searchOpen={view.search.open}
        searchControlsId={searchId}
        onSearch={view.search.toggle}
        selectLabel={view.isSelectMode ? t('common.cancel') : t('common.select')}
        collapseLabel={view.habitListAllCollapsed ? t('habits.expandAll') : t('habits.collapseAll')}
        allCollapsed={view.habitListAllCollapsed}
        refreshLabel={t('habits.refresh')}
        completedLabel={view.showCompleted ? t('habits.hideCompletedMenu') : t('habits.showCompletedMenu')}
        showCompleted={view.showCompleted}
        isFetching={view.data.isFetching}
        onToggleSelect={view.toggleSelectMode}
        onToggleCollapse={() => {
          if (view.habitListAllCollapsed) view.habitListRef.current?.expandAll()
          else view.habitListRef.current?.collapseAll()
        }}
        onRefresh={() => void view.data.refetch()}
        onToggleCompleted={() => view.setShowCompleted(!view.showCompleted)}
      />
      {key ? (
        <div className="px-4">
          <CapacityNotice message={t(key)} />
        </div>
      ) : null}
    </div>
  )
}

export function TodayHabitsPanel({ view }: Readonly<{ view: TodayView }>) {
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

  return (
    <HabitList
      ref={habitListRef}
      view={view.activeView}
      searchQuery={view.search.query}
      onClearSearch={view.search.close}
      selectedDate={view.activeView === 'today' ? nav.selectedDate : undefined}
      showCompleted={showCompleted}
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
      onCreate={() => {
        if (!isOnline) { setShowCreateRefusal(true); return }
        setShowCreateModal(true)
      }}
      createRefusal={showCreateRefusal && !isOnline}
      onSeeUpcoming={view.activeView === 'today' && !nav.dateNav.nextDisabled ? nav.goToNextDay : undefined}
      onAllLoadedIdsChange={view.setAllLoadedIds}
      onAllCollapsedChange={setHabitListAllCollapsed}
      onSurfaceOpenChange={view.setListSurfaceOpen}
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
        allSelected={view.selection.allSelected}
        onSelectAll={view.selection.selectAll}
        onDeselectAll={view.selection.deselectAll}
        onBulkLog={() => void view.selection.confirmBulkLog()}
        onBulkSkip={() => void view.selection.confirmBulkSkip()}
        onBulkMove={() => view.habitListRef.current?.openBulkMove()}
        onBulkDelete={() => view.selection.setShowBulkDeleteConfirm(true)}
        onCancel={view.toggleSelectMode}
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
    </>
  )
}
