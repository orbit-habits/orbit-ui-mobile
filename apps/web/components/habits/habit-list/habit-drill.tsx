'use client'

import { IconButton } from '@/components/ui/icon-button'

import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { LateRows } from '@/components/ui/late-rows'
import { habitRowHeight } from '@/lib/row-heights'
import { Suspense, useMemo, useState, type ReactNode } from 'react'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { useDrillNavigation } from '@/hooks/use-drill-navigation'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { ArrowLeft, RefreshCw } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { HabitListSkeleton } from './empty-state'

interface HabitDrillProps {
  t: (key: string, values?: Record<string, string | number>) => string
  drill: ReturnType<typeof useDrillNavigation>
  renderHabitCard: (
    habit: NormalizedHabit,
    depth: number,
    hasChildren: boolean,
    hasSubHabits: boolean,
    options?: { isDrillCard?: boolean },
  ) => ReactNode
  onAddSubHabit: (parent: NormalizedHabit) => void
  subHabitRefusal?: boolean
  onShowCompleted?: () => void
}

function DrillEmptyMessage({
  drill,
  t,
  onShowCompleted,
}: Readonly<Pick<HabitDrillProps, 'drill' | 't' | 'onShowCompleted'>>) {
  return (
    <div className="flex flex-col items-start gap-2 py-2">
      <p style={{ margin: SPACING.s0, color: 'var(--fg-2)', fontSize: 14, lineHeight: 1.5 }}>
        {t(drill.hasUnfilteredChildren ? 'habits.filterEmptySubHabits' : 'habits.noSubHabits')}
      </p>
      {drill.canRevealCompletedChildren && onShowCompleted ? (
        <PillButton variant="ghost" onClick={onShowCompleted}>
          {t('habits.showCompleted')}
        </PillButton>
      ) : null}
    </div>
  )
}

/** The focused, stack-based view of one parent's direct sub habits. */
export function HabitDrill({
  t,
  drill,
  renderHabitCard,
  onAddSubHabit,
  subHabitRefusal,
  onShowCompleted,
}: Readonly<HabitDrillProps>) {
  const [clamped, setClamped] = useState(false)
  const rows = useMemo(() => drill.drillChildren.map((habit, index) => ({ key: habit.id, habit, gap: index === 0 ? SPACING.s0 : SPACING.s12 })), [drill.drillChildren])
  const addRow = drill.currentParent ? (
    <ListRow
      compact={false}
      icon="plus"
      title={t('habits.form.addSubHabit')}
      chevron={false}
      onClick={() => onAddSubHabit(drill.currentParent!)}
    />
  ) : null

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex min-w-0 flex-col gap-2">
        <div data-habit-drill-header="" className="flex min-w-0 items-center gap-3" style={{ padding: "var(--orbit-space-8) var(--orbit-space-16) var(--orbit-space-0)" }}>
          <button
            type="button"
            aria-label={t('common.back')}
            className="press-hit-layer flex shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--fg-1)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] motion-safe:active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)] transition-[background-color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)]"
            style={{
              width: TOUCH_TARGET_MIN,
              height: TOUCH_TARGET_MIN,
              boxShadow: 'inset 0 0 0 1.5px var(--hairline-strong)',
            }}
            onClick={drill.drillBack}
          >
            <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
          </button>
          <div className="flex min-w-0 flex-1 flex-col">
            <h2
              className="min-w-0"
              style={{
                margin: SPACING.s0,
                color: 'var(--fg-1)',
                fontFamily: 'var(--font-display)',
                fontSize: 20,
                fontWeight: 500,
                letterSpacing: '-0.01em',
              }}
            >
              <PersonalText onClampedChange={setClamped}>{drill.currentParent?.title ?? ''}</PersonalText>
            </h2>
            <div className="flex items-center justify-between gap-2">
              <p
                style={{
                  margin: SPACING.s0,
                  color: 'var(--fg-3)',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 12,
                  fontVariantNumeric: 'tabular-nums',
                                }}
              >
                {t('habits.drillProgress', { done: drill.completedCount, total: drill.drillChildren.length })}
              </p>
              <PersonalTextDetails iconOnly clamped={clamped}>{drill.currentParent?.title ?? ''}</PersonalTextDetails>
            </div>
          </div>
        </div>

        {drill.drillStack.length > 1 ? (
          <ListRow
            compact={false}
            icon="home"
            title={t('habits.backToHabits')}
            chevron={false}
            onClick={drill.drillReset}
          />
        ) : null}
      </div>

      {drill.drillLoading ? <HabitListSkeleton /> : null}

      {!drill.drillLoading && drill.drillError ? (
        <div className="flex flex-col items-start" style={{ gap: 16, padding: "var(--orbit-space-32) var(--orbit-space-16)" }}>
          <p role="alert" style={{ margin: SPACING.s0, color: 'var(--fg-2)', fontSize: 14, lineHeight: 1.5 }}>
            {drill.drillError}
          </p>
          <IconButton label={t('common.retry')} onClick={() => void drill.refreshCurrent()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
        </div>
      ) : null}

      {!drill.drillLoading && !drill.drillError ? (
        <div>
          {drill.drillChildren.length === 0 ? (
            <>
              <DrillEmptyMessage drill={drill} t={t} onShowCompleted={onShowCompleted} />
              {addRow}
            </>
          ) : (
            <div className="flex min-w-0 flex-col gap-3">
              <Suspense fallback={<HabitListSkeleton />}>
                <LateRows rows={rows} estimate={({ habit, gap }, room) => habitRowHeight({ gap, item: { habit, depth: 0, hasChildren: drill.getDrillChildren(habit.id).length > 0 } }, room)} renderRow={({ habit, gap }) => {
                  const nestedChildren = drill.getDrillChildren(habit.id)
                  return <div style={{ paddingTop: gap }}>{renderHabitCard(habit, 0, nestedChildren.length > 0, habit.hasSubHabits || nestedChildren.length > 0, { isDrillCard: true })}</div>
                }} edgeControl="[data-habit-row-body]" />
              </Suspense>
              {addRow}
            </div>
          )}
          <div aria-live="polite" aria-atomic="true">
            {subHabitRefusal ? <OfflineRefusal icon="create" embedded title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
